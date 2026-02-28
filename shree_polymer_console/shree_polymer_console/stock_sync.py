"""
Stock Synchronization Scheduler for Console App

Implements periodic sync jobs to keep console stock cache up-to-date.
Supports both same-site and cross-site (HTTP) communication with ops app.
"""

import frappe
from frappe.utils import now, add_to_date
import requests
import json


def call_ops_api(method, **kwargs):
    """
    Call ops API method - supports both same-site and cross-site calls.
    
    Args:
        method: Method path (e.g., "shree_polymer_ops.sync_api.get_full_stock_snapshot")
        **kwargs: Method arguments
        
    Returns:
        API response data
    """
    # Check if ops app is installed locally (same-site mode)
    if "shree_polymer_ops" in frappe.get_installed_apps():
        frappe.logger().debug(f"Calling ops API locally: {method}")
        try:
            return frappe.call(method, **kwargs)
        except Exception as e:
            frappe.logger().error(f"Local API call failed: {str(e)}")
            raise
    
    # Cross-site mode - use Console Device Settings
    settings = frappe.get_single("Console Device Settings")
    
    if not settings.is_sync_enabled:
        raise Exception("Stock sync is disabled in Console Device Settings")
    
    ops_site_url = settings.ops_site_url
    # CRITICAL: ops_api_key is a Password field, must use get_password() to get actual value
    ops_api_key = settings.get_password("ops_api_key")
    ops_api_secret = settings.get_password("ops_api_secret")
    
    if not ops_site_url:
        raise Exception(
            "Ops site not configured. Please configure 'Console Device Settings'"
        )
    
    if not ops_api_key or not ops_api_secret:
        raise Exception("Ops site credentials not configured")
    
    frappe.logger().debug(f"Calling ops API via HTTP: {ops_site_url} -> {method}")
    
    try:
        # Make authenticated HTTP request
        response = requests.post(
            f"{ops_site_url}/api/method/{method}",
            headers={
                "Authorization": f"token {ops_api_key}:{ops_api_secret}",
                "Content-Type": "application/json",
                "X-Console-ID": settings.instance_id
            },
            json=kwargs,
            timeout=600
        )
        
        response.raise_for_status()
        result = response.json()
        
        # Extract message from Frappe's response format
        if isinstance(result, dict) and "message" in result:
            return result["message"]
        
        return result
        
    except requests.exceptions.Timeout:
        raise Exception(f"Timeout calling ops site: {ops_site_url}")
    except requests.exceptions.ConnectionError as e:
        raise Exception(f"Connection error to ops site: {str(e)}")
    except requests.exceptions.HTTPError as e:
        raise Exception(f"HTTP error from ops site: {e.response.status_code} - {e.response.text[:200]}")
    except Exception as e:
        raise Exception(f"Error calling ops API: {str(e)}")


def _log_progress(msg, status="info", progress=None, total=None):
    print(msg)
    payload = {"message": msg, "status": status}
    if progress is not None and total is not None:
        payload.update({"progress": progress, "total": total})
    
    # Try to pick up current job ID to scope the log for the UI
    try:
        from rq import get_current_job
        job = get_current_job()
        if job:
            payload["job_id"] = job.id
    except Exception:
        pass
        
    frappe.publish_realtime("stock_sync_progress", payload)

def sync_stock_snapshot(trigger_type="Background", warehouse_filters=None):
    """
    Full snapshot sync job - runs every 30 minutes as safety net.
    Downloads complete stock snapshot and replaces local cache.
    Refactored to be atomic: Deletion/Insertion happens in one transaction.
    """
    import time
    import sys
    import pymysql
    
    settings = frappe.get_single("Console Device Settings")
    if not settings.is_sync_enabled and "shree_polymer_ops" not in frappe.get_installed_apps():
        frappe.logger().info("Stock sync is disabled in Console Device Settings")
        return

    start_time = time.time()
    max_retries = 3
    retry_count = 0
    
    try:
        # 1. Fetch data in CHUNKS to avoid Ops site timeouts (Nginx 120s limit)
        if warehouse_filters:
            warehouses = warehouse_filters
            _log_progress(f"🔄 [SYNC] Step 1: Using {len(warehouses)} provided warehouses...", "info")
        else:
            _log_progress("🔄 [SYNC] Step 1: Getting relevant warehouses from Ops...", "info")
            warehouses = call_ops_api("shree_polymer_ops.sync_api.get_relevant_warehouses")
        
        if not warehouses:
            error_msg = "No relevant warehouses found on ops site."
            _log_progress(f"❌ [SYNC] {error_msg}", "error")
            return

        all_records = []
        chunk_size = 50 # Performance optimization: Fetch 50 warehouses at once
        
        # Split warehouses into chunks of chunk_size
        warehouse_chunks = [warehouses[i:i + chunk_size] for i in range(0, len(warehouses), chunk_size)]
        total_chunks = len(warehouse_chunks)
        
        _log_progress(f"📦 [SYNC] Downloading stock in {total_chunks} bulk chunks...", "info", 0, total_chunks)
        
        sync_timestamp = now() # Use locally consistent timestamp for this sync run
        
        for idx, chunk in enumerate(warehouse_chunks, 1):
            _log_progress(f"⏳ [SYNC] Fetching chunk {idx}/{total_chunks} ({len(chunk)} warehouses)...", "info", idx, total_chunks)
            
            # Fetch these warehouses with zero stock items DISABLED for speed
            snapshot = call_ops_api(
                "shree_polymer_ops.sync_api.get_smart_stock_snapshot",
                warehouse_filters=chunk,
                include_zero_stock=False
            )
            
            if snapshot and snapshot.get("data"):
                count = len(snapshot["data"])
                _log_progress(f"   📥 Received {count} records...", "success", idx, total_chunks)
                all_records.extend(snapshot["data"])

        if not all_records:
            error_msg = "No stock data received from any warehouse chunks."
            _log_progress(f"❌ [SYNC] {error_msg}", "error")
            log_sync(
                sync_type="Full Snapshot", 
                count=0, 
                status="Failed", 
                timestamp=now(), 
                error_msg=error_msg,
                duration_ms=int((time.time() - start_time) * 1000)
            )
            return

        total_records = len(all_records)
        data_size_kb = sys.getsizeof(all_records) / 1024
        
        _log_progress(f"✅ [SYNC] Step 1 Complete: Received {total_records} total records ({round(data_size_kb, 2)} KB)", "success")

        # 2. Start Atomic Transaction with Retry for Deadlocks
        while retry_count < max_retries:
            try:
                # We use a manual transaction block to ensure atomicity
                frappe.db.begin()
                
                _log_progress(f"🗑️  [SYNC] Step 2: Clearing existing cache (Attempt {retry_count + 1})...", "warning")
                if warehouse_filters:
                    # Use a safely escaped list for the IN clause
                    placeholders = ', '.join(['%s'] * len(warehouse_filters))
                    frappe.db.sql(f"DELETE FROM `tabConsole Stock Cache` WHERE warehouse IN ({placeholders})", tuple(warehouse_filters))
                else:
                    frappe.db.sql("DELETE FROM `tabConsole Stock Cache`")
                
                _log_progress(f"💾 [SYNC] Step 3: Inserting {total_records} records in bulk...", "info")
                
                # Prepare bulk insert values
                fields = [
                    "name", "item_code", "item_name", "item_group", "warehouse", "batch_no",
                    "actual_qty", "reserved_qty", "available_qty", "projected_qty",
                    "valuation_rate", "stock_uom", "has_batch_no", "spp_batch_no",
                    "barcode", "batch_expiry", "batch_manufacturing_date", "synced_at",
                    "creation", "modified", "owner", "modified_by", "docstatus"
                ]
                
                bulk_values = []
                current_now = now()
                for i, record in enumerate(all_records):
                    # Robust unique name generation
                    unique_name = frappe.generate_hash(length=16) + str(i)
                    
                    bulk_values.append([
                        unique_name,
                        record.get("item_code"),
                        record.get("item_name"),
                        record.get("item_group"),
                        record.get("warehouse"),
                        record.get("batch_no") or "",
                        record.get("actual_qty", 0),
                        record.get("reserved_qty", 0),
                        record.get("available_qty", 0),
                        record.get("projected_qty", 0),
                        record.get("valuation_rate", 0),
                        record.get("stock_uom"),
                        record.get("has_batch_no", 0),
                        record.get("spp_batch_no"),
                        record.get("barcode") or record.get("batch_no"),
                        record.get("batch_expiry"),
                        record.get("batch_manufacturing_date"),
                        sync_timestamp,
                        current_now, current_now, "Administrator", "Administrator", 0
                    ])
                
                # Perform high-speed bulk insert
                frappe.db.bulk_insert("Console Stock Cache", fields, bulk_values)
                
                # 4. Final Commit - Only happens if bulk insert succeeds
                frappe.db.commit()
                _log_progress("🎉 [SYNC] Step 4: Transaction committed successfully!", "success", total_records, total_records)
                break # Success! Exit retry loop

            except pymysql.err.OperationalError as e:
                # Handle MySQL Deadlocks (Error Code 1213)
                frappe.db.rollback()
                if e.args[0] == 1213:
                    retry_count += 1
                    _log_progress(f"⚠️ [SYNC] Deadlock detected. Retrying ({retry_count}/{max_retries})...", "warning")
                    time.sleep(2) # Small backoff
                    if retry_count >= max_retries:
                        raise
                else:
                    raise
            except Exception:
                frappe.db.rollback()
                raise


        # 5. Success Logging
        duration_ms = int((time.time() - start_time) * 1000)
        log_sync(
            sync_type="Full Snapshot",
            count=total_records,
            status="Success",
            timestamp=snapshot["timestamp"],
            trigger_type=trigger_type,
            duration_ms=duration_ms,
            details=f"Atomic Sync: {total_records} records, Size: {round(data_size_kb, 2)}KB"
        )
        print(f"📈 [SYNC] Final Stats: {total_records} records in {duration_ms}ms")
        
    except Exception as e:
        error_msg = str(e)
        duration_ms = int((time.time() - start_time) * 1000)
        print(f"❌ [SYNC] Fatal Error: {error_msg}")
        frappe.logger().error(f"Atomic stock sync failed: {error_msg}")
        
        log_sync(
            sync_type="Full Snapshot", 
            count=0, 
            status="Failed", 
            timestamp=now(), 
            trigger_type=trigger_type,
            error_msg=error_msg,
            duration_ms=duration_ms
        )
        frappe.log_error("Atomic stock sync failed", error_msg)


def sync_stock_deltas(trigger_type="Background"):
    """
    Delta sync job - runs every 30 seconds.
    Fetches only changed stock records and updates local cache.
    """
    import time
    import sys
    
    settings = frappe.get_single("Console Device Settings")
    if not settings.is_sync_enabled and "shree_polymer_ops" not in frappe.get_installed_apps():
        frappe.logger().info("Stock sync is disabled in Console Device Settings")
        return

    start_time = time.time()
    
    try:
        # Get last successful sync time
        last_sync = frappe.db.get_value(
            "Console Sync Log",
            {"status": "Success", "sync_type": "Stock Deltas"},
            "sync_time",
            order_by="sync_time desc"
        )
        
        # Fallback to 5 minutes ago if no previous sync
        since = str(last_sync or add_to_date(now(), minutes=-5))
        
        _log_progress(f"🔍 [SYNC] Starting delta sync since {since}...", "info")
        
        # Get deltas from ops (works for both same-site and cross-site)
        delta = call_ops_api(
            "shree_polymer_ops.sync_api.get_stock_deltas",
            since_timestamp=since
        )
        
        if not delta.get("has_changes"):
            # Log no-change sync (don't create log entry for efficiency unless error)
            _log_progress("ℹ️ [SYNC] Delta sync: No changes.", "success", 1, 1)
            return
        
        total_records = len(delta.get("changes", []))
        _log_progress(f"📥 [SYNC] Received {total_records} updated stock records...", "info", 0, total_records)
        
        sync_mode = delta.get("sync_mode", "delta")
        data_size_kb = sys.getsizeof(delta.get("changes", [])) / 1024
        
        # UPSERT changed records
        inserted_count = 0
        update_count = 0
        error_count = 0
        
        for idx, record in enumerate(delta["changes"], 1):
            try:
                # Build unique key for lookup
                cache_key = {
                    "item_code": record["item_code"],
                    "warehouse": record["warehouse"],
                    "batch_no": record.get("batch_no") or ""
                }
                
                # Check if exists
                existing = frappe.db.get_value("Console Stock Cache", cache_key, "name")
                if record.get("batch_no") == "26A03X03":
                    print(f"DEBUG: Found 26A03X03 in delta. Existing: {existing}, Qty: {record.get('available_qty')}")
                
                if existing:
                    # Update existing record
                    frappe.db.set_value(
                        "Console Stock Cache",
                        existing,
                        {
                            "item_name": record.get("item_name"),
                            "item_group": record.get("item_group"),
                            "actual_qty": record.get("actual_qty", 0),
                            "reserved_qty": record.get("reserved_qty", 0),
                            "available_qty": record.get("available_qty", 0),
                            "projected_qty": record.get("projected_qty", 0),
                            "valuation_rate": record.get("valuation_rate", 0),
                            "spp_batch_no": record.get("spp_batch_no"),
                            "barcode": record.get("barcode"),
                            "batch_expiry": record.get("batch_expiry"),
                            "batch_manufacturing_date": record.get("batch_manufacturing_date"),
                            "synced_at": delta["timestamp"]
                        }
                    )
                    update_count += 1
                else:
                    # Insert new record
                    frappe.get_doc({
                        "doctype": "Console Stock Cache",
                        "item_code": record.get("item_code"),
                        "item_name": record.get("item_name"),
                        "item_group": record.get("item_group"),
                        "warehouse": record.get("warehouse"),
                        "batch_no": record.get("batch_no"),
                        "actual_qty": record.get("actual_qty", 0),
                        "reserved_qty": record.get("reserved_qty", 0),
                        "available_qty": record.get("available_qty", 0),
                        "projected_qty": record.get("projected_qty", 0),
                        "valuation_rate": record.get("valuation_rate", 0),
                        "stock_uom": record.get("stock_uom"),
                        "has_batch_no": record.get("has_batch_no", 0),
                        "spp_batch_no": record.get("spp_batch_no"),
                        "barcode": record.get("barcode"),
                        "batch_expiry": record.get("batch_expiry"),
                        "batch_manufacturing_date": record.get("batch_manufacturing_date"),
                        "synced_at": delta["timestamp"]
                    }).insert(ignore_permissions=True, ignore_mandatory=True)
                    inserted_count += 1
            
                if idx % 100 == 0:
                    _log_progress(f"⏳ [SYNC] Delta Progress: {idx}/{total_records}...", "info", idx, total_records)
            
            except Exception as e:
                error_count += 1
                frappe.logger().error(f"Error upserting stock record: {str(e)}")
                continue
        
        frappe.db.commit()
        
        # Calculate duration
        duration_ms = int((time.time() - start_time) * 1000)
        
        _log_progress(f"🎉 [SYNC] Delta sync completed: {inserted_count + update_count} records updated in {duration_ms}ms", "success", total_records, total_records)
        
        # Log successful sync
        log_sync(
            sync_type="Delta",
            count=total_records,
            status="Success",
            timestamp=delta["timestamp"],
            trigger_type=trigger_type,
            duration_ms=duration_ms,
            details=f"Upserted: {inserted_count + update_count}, Size: {round(data_size_kb, 2)}KB"
        )

        
    except Exception as e:
        error_msg = str(e)
        duration_ms = int((time.time() - start_time) * 1000)
        frappe.logger().error(f"Delta sync failed: {error_msg}")
        log_sync(
            sync_type="Delta", 
            count=0, 
            status="Failed", 
            timestamp=now(), 
            trigger_type=trigger_type,
            error_msg=error_msg,
            duration_ms=duration_ms
        )
        # Don't log error to Error Log for connectivity issues (too noisy)
        if "Connection" not in error_msg and "timeout" not in error_msg.lower():
            frappe.log_error("Delta sync failed", error_msg)


def log_sync(
    sync_type, 
    count, 
    status, 
    timestamp, 
    error_msg=None, 
    trigger_type="Background",
    duration_ms=None,
    details=None
):
    """
    Helper to log sync operations with detailed metrics using Console Sync Log.
    """
    try:
        # Map sync types to Console Sync Log options
        type_map = {
            "Full Snapshot": "Full Stock Sync",
            "Delta": "Stock Deltas",
            "On-Demand": "Full Stock Sync",
            "Smart Snapshot": "Full Stock Sync",
            "Proactive": "Proactive Sync",
            "Master Data": "Master Data"
        }
        
        mapped_type = type_map.get(sync_type, sync_type)
        
        log_doc = frappe.get_doc({
            "doctype": "Console Sync Log",
            "sync_type": mapped_type,
            "trigger_type": trigger_type,
            "status": status,
            "sync_time": timestamp or now(),
            "items_synced": count or 0,
            "duration": (duration_ms / 1000.0) if duration_ms else 0,
            "error_log": error_msg,
            "details": details
        })
        log_doc.insert(ignore_permissions=True)
        frappe.db.commit()
        
        return log_doc.name
    except Exception as e:
        frappe.logger().error(f"Failed to create sync log: {str(e)}")


# Manual sync trigger (for testing or on-demand sync)
@frappe.whitelist()
def trigger_full_sync():
    """Manually trigger a full snapshot sync (for testing)."""
    # Triggering via scheduler logic but with Manual trigger type
    frappe.enqueue(
        "shree_polymer_console.shree_polymer_console.stock_sync.sync_stock_snapshot",
        trigger_type="Manual",
        now=True
    )
    return {"status": "success", "message": "Full sync triggered"}


@frappe.whitelist()
def trigger_delta_sync():
    """Manually trigger a delta sync (for testing)."""
    frappe.enqueue(
        "shree_polymer_console.shree_polymer_console.stock_sync.sync_stock_deltas",
        trigger_type="Manual",
        now=True
    )
    return {"status": "success", "message": "Delta sync triggered"}


@frappe.whitelist()
def get_sync_status():
    """Get latest sync status and statistics."""
    latest_sync = frappe.db.get_value(
        "Console Sync Log",
        {},
        ["sync_type", "status", "items_synced", "sync_time", "error_log"],
        order_by="sync_time desc",
        as_dict=True
    )
    
    cache_count = frappe.db.count("Console Stock Cache")
    
    return {
        "latest_sync": latest_sync,
        "cached_records": cache_count,
        "cache_status": "healthy" if cache_count > 0 else "empty"
    }


def update_cache_from_balances(balances: list, trigger_type="Background", bundles=None):
    """
    Proactively update Console Stock Cache with balances returned from a transaction.
    This bypasses the sync delay.
    """
    if bundles:
        try:
            _sync_impacted_bundles(bundles)
        except Exception as bundle_e:
            frappe.logger().error(f"Failed to proactively sync bundles: {str(bundle_e)}")
            
    if not balances:
        return
        
    import time
    start_time = time.time()
    sync_time = now()
    updated_count = 0
    errors = []

    for record in balances:
        try:
            cache_key = {
                "item_code": record["item_code"],
                "warehouse": record["warehouse"],
                "batch_no": record.get("batch_no") or ""
            }
            
            existing = frappe.db.get_value("Console Stock Cache", cache_key, "name")
            
            values = {
                "item_name": record.get("item_name"),
                "item_group": record.get("item_group"),
                "actual_qty": record.get("actual_qty", 0),
                "available_qty": record.get("available_qty", 0),
                "projected_qty": record.get("projected_qty", 0),
                "valuation_rate": record.get("valuation_rate", 0),
                "stock_uom": record.get("stock_uom"),
                "has_batch_no": record.get("has_batch_no", 0),
                "barcode": record.get("barcode") or record.get("batch_no"),
                "spp_batch_no": record.get("spp_batch_no"),
                "synced_at": sync_time
            }
            
            if existing:
                frappe.db.set_value("Console Stock Cache", existing, values)
            else:
                frappe.get_doc({
                    "doctype": "Console Stock Cache",
                    **cache_key,
                    **values
                }).insert(ignore_permissions=True, ignore_mandatory=True)
            
            updated_count += 1
                
        except Exception as e:
            err_msg = f"Item {record.get('item_code')}: {str(e)}"
            frappe.logger().error(f"Failed to proactively update stock cache: {err_msg}")
            errors.append(err_msg)
            continue
            
    frappe.db.commit()

    # Log this proactive sync
    duration_ms = int((time.time() - start_time) * 1000)
    log_sync(
        sync_type="Proactive",
        count=updated_count,
        status="Success" if not errors else "Warning",
        timestamp=sync_time,
        trigger_type="Real-time",
        duration_ms=duration_ms,
        details=f"Errors: {', '.join(errors)}" if errors else "Direct cache update from transaction response."
    )


def _sync_impacted_bundles(bundles):
    """Upsert Serial and Batch Bundle data from Ops into Console."""
    if not bundles:
        return
        
    for bundle_data in bundles:
        ops_name = bundle_data.get("name")
        if not ops_name:
            continue
            
        existing = frappe.db.get_value("Console Serial and Batch Bundle", {"ops_name": ops_name}, "name")
        
        bundle_fields = {
            "voucher_type": bundle_data.get("voucher_type"),
            "voucher_no": bundle_data.get("voucher_no"),
            "item_code": bundle_data.get("item_code"),
            "warehouse": bundle_data.get("warehouse"),
            "type": bundle_data.get("type"),
            "total_qty": bundle_data.get("total_qty", 0),
            "is_cancelled": bundle_data.get("is_cancelled", 0),
            "ops_name": ops_name,
            "last_synced": now()
        }
        
        if existing:
            doc = frappe.get_doc("Console Serial and Batch Bundle", existing)
            doc.update(bundle_fields)
            doc.set("entries", []) # Refresh entries
        else:
            doc = frappe.get_doc({
                "doctype": "Console Serial and Batch Bundle",
                **bundle_fields
            })
            
        # Add entries
        for entry in bundle_data.get("entries", []):
            doc.append("entries", {
                "batch_no": entry.get("batch_no"),
                "serial_no": entry.get("serial_no"),
                "qty": entry.get("qty", 0),
                "warehouse": entry.get("warehouse"),
                "incoming_rate": entry.get("incoming_rate", 0)
            })
            
        doc.save(ignore_permissions=True)
    
    frappe.db.commit()
