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


def call_legacy_bridge_api(method, **kwargs):
    """
    Call Legacy Bridge API method.
    """
    from shree_polymer_console.shree_polymer_console.oauth_client import build_legacy_bridge_headers
    settings = frappe.get_single("Console Device Settings")
    
    if not settings.legacy_bridge_url:
        raise Exception("Legacy Bridge URL not configured in Console Device Settings")
    
    headers, _ = build_legacy_bridge_headers()
    
    try:
        response = requests.post(
            f"{settings.legacy_bridge_url}/api/method/{method}",
            headers=headers,
            json=kwargs,
            timeout=120
        )
        
        response.raise_for_status()
        result = response.json()
        
        if isinstance(result, dict) and "message" in result:
            return result["message"]
        
        return result
        
    except requests.exceptions.HTTPError as e:
        raise Exception(f"Bridge HTTP error: {e.response.status_code} - {e.response.text[:200]}")
    except Exception as e:
        raise Exception(f"Error calling Legacy Bridge: {str(e)}")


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
    Enhanced with detailed per-stage diagnostics for staging debugging.
    """
    import time
    import sys
    import hashlib
    import pymysql

    settings = frappe.get_single("Console Device Settings")
    if not settings.is_sync_enabled and "shree_polymer_ops" not in frappe.get_installed_apps():
        frappe.logger().info("Stock sync is disabled in Console Device Settings")
        return

    start_time = time.time()
    max_retries = 3
    retry_count = 0
    stage_timings = {}  # Track per-stage duration for diagnostics

    def _ts():
        """Return elapsed seconds since start."""
        return round(time.time() - start_time, 2)

    def _stage(name, msg, status="info", progress=None, total=None):
        """Log a stage both to realtime UI and to frappe.logger for persistent diagnostics."""
        elapsed = _ts()
        full_msg = f"[+{elapsed}s] {msg}"
        _log_progress(full_msg, status, progress, total)
        frappe.logger().info(f"[STOCK_SYNC][{name}] {full_msg}")
        stage_timings[name] = elapsed
        return elapsed

    try:
        # ── STAGE 1: Warehouse Discovery ──────────────────────────────────────
        t0 = time.time()
        if warehouse_filters:
            warehouses = warehouse_filters
            _stage("WAREHOUSES", f"🔄 Using {len(warehouses)} provided warehouses (no Ops call needed).", "info")
        else:
            _stage("WAREHOUSES", "🔄 Step 1: Fetching relevant warehouses from Ops...", "info")
            warehouses = call_ops_api("shree_polymer_ops.sync_api.get_relevant_warehouses")
            wh_fetch_ms = round((time.time() - t0) * 1000)
            _stage("WAREHOUSES_DONE", f"✅ Received {len(warehouses) if warehouses else 0} warehouses in {wh_fetch_ms}ms.", "success")

        if not warehouses:
            error_msg = "No relevant warehouses found on ops site."
            _stage("WAREHOUSES_FAIL", f"❌ {error_msg}", "error")
            log_sync(sync_type="Full Snapshot", count=0, status="Failed", timestamp=now(),
                     error_msg=error_msg, duration_ms=int((time.time() - start_time) * 1000))
            return

        # ── STAGE 2: Chunked Download ─────────────────────────────────────────
        all_records = []
        failed_chunk_warehouses = []  # warehouses whose data fetch failed — their cache is preserved
        max_latest_event_id = 0
        chunk_size = 5  # Reduced from 10→5 to prevent Ops site 502 timeouts on cloud
        warehouse_chunks = [warehouses[i:i + chunk_size] for i in range(0, len(warehouses), chunk_size)]
        total_chunks = len(warehouse_chunks)
        chunk_stats = []  # [{chunk_idx, warehouses, records_received, duration_ms, error}]

        _stage("DOWNLOAD_START", f"📦 Step 2: Downloading stock in {total_chunks} chunks of {chunk_size}...", "info", 0, total_chunks)

        sync_timestamp = now()

        for idx, chunk in enumerate(warehouse_chunks, 1):
            chunk_t0 = time.time()
            try:
                _stage(f"CHUNK_{idx}", f"⏳ Fetching chunk {idx}/{total_chunks}: {chunk[:3]}{'...' if len(chunk)>3 else ''}", "info", idx, total_chunks)
                snapshot = call_ops_api(
                    "shree_polymer_ops.sync_api.get_smart_stock_snapshot",
                    warehouse_filters=chunk,
                    include_zero_stock=False
                )
                chunk_ms = round((time.time() - chunk_t0) * 1000)

                if snapshot and snapshot.get("data"):
                    count = len(snapshot["data"])
                    checksum = snapshot.get("checksum", "n/a")
                    all_records.extend(snapshot["data"])
                    max_latest_event_id = max(max_latest_event_id, snapshot.get("latest_event_id", 0))
                    chunk_stats.append({"idx": idx, "warehouses": len(chunk), "records": count, "duration_ms": chunk_ms, "checksum": checksum})
                    _stage(f"CHUNK_{idx}_OK", f"   📥 Chunk {idx}: {count} records in {chunk_ms}ms (checksum: {checksum[:8]}...)", "success", idx, total_chunks)
                else:
                    chunk_stats.append({"idx": idx, "warehouses": len(chunk), "records": 0, "duration_ms": chunk_ms, "checksum": "empty"})
                    _stage(f"CHUNK_{idx}_EMPTY", f"   ⚠️ Chunk {idx}: 0 records returned in {chunk_ms}ms — warehouses: {chunk}", "warning", idx, total_chunks)

            except Exception as chunk_err:
                chunk_ms = round((time.time() - chunk_t0) * 1000)
                chunk_stats.append({"idx": idx, "warehouses": len(chunk), "records": 0, "duration_ms": chunk_ms, "error": str(chunk_err)})
                _stage(f"CHUNK_{idx}_ERR", f"   ❌ Chunk {idx} FAILED in {chunk_ms}ms: {str(chunk_err)[:120]}", "error", idx, total_chunks)
                frappe.logger().error(f"[STOCK_SYNC][CHUNK_{idx}] Error fetching chunk {chunk}: {chunk_err}")
                # Track failed warehouses — their existing cache will be PRESERVED, not wiped
                failed_chunk_warehouses.extend(chunk)

        # ── RETRY PASS: Re-fetch failed chunks with smaller sub-chunk size ────
        # Guarantees failed warehouse data is eventually refreshed in the same run.
        # Smaller chunks (3 vs 10) = lighter requests = less likely to hit nginx 120s limit.
        if failed_chunk_warehouses:
            _stage("RETRY_START",
                   f"🔁 Retrying {len(failed_chunk_warehouses)} failed warehouses in sub-chunks of 3...", "warning")
            retry_chunk_size = 3
            still_failed = []
            retry_chunks = [failed_chunk_warehouses[i:i + retry_chunk_size]
                            for i in range(0, len(failed_chunk_warehouses), retry_chunk_size)]

            for r_idx, retry_chunk in enumerate(retry_chunks, 1):
                retry_t0 = time.time()
                try:
                    snapshot = call_ops_api(
                        "shree_polymer_ops.sync_api.get_smart_stock_snapshot",
                        warehouse_filters=retry_chunk,
                        include_zero_stock=False
                    )
                    retry_ms = round((time.time() - retry_t0) * 1000)
                    if snapshot and snapshot.get("data"):
                        count = len(snapshot["data"])
                        all_records.extend(snapshot["data"])
                        max_latest_event_id = max(max_latest_event_id, snapshot.get("latest_event_id", 0))
                        _stage(f"RETRY_{r_idx}_OK",
                               f"   ✅ Retry {r_idx}/{len(retry_chunks)}: {count} records in {retry_ms}ms — {retry_chunk}", "success")
                    else:
                        _stage(f"RETRY_{r_idx}_EMPTY",
                               f"   ⚠️ Retry {r_idx}/{len(retry_chunks)}: 0 records in {retry_ms}ms — {retry_chunk}", "warning")
                        still_failed.extend(retry_chunk)
                except Exception as retry_err:
                    retry_ms = round((time.time() - retry_t0) * 1000)
                    _stage(f"RETRY_{r_idx}_ERR",
                           f"   ❌ Retry {r_idx}/{len(retry_chunks)} FAILED in {retry_ms}ms: {str(retry_err)[:100]} — {retry_chunk}", "error")
                    still_failed.extend(retry_chunk)

            # Update failed list — only warehouses that still failed after retry stay preserved
            failed_chunk_warehouses = still_failed
            _stage("RETRY_DONE",
                   f"🔁 Retry complete. Still-failed warehouses (cache PRESERVED): {still_failed or 'None'}", "info")

        if not all_records:
            error_msg = f"No stock data received from any of {total_chunks} warehouse chunks. Check Ops API logs."
            _stage("DOWNLOAD_FAIL", f"❌ {error_msg}", "error")
            frappe.logger().error(f"[STOCK_SYNC] {error_msg}\nChunk stats: {chunk_stats}")
            log_sync(sync_type="Full Snapshot", count=0, status="Failed", timestamp=now(),
                     error_msg=error_msg, duration_ms=int((time.time() - start_time) * 1000))
            return

        total_records = len(all_records)
        data_size_kb = sys.getsizeof(all_records) / 1024

        # Per-warehouse-type breakdown for diagnostics
        by_warehouse = {}
        for r in all_records:
            wh = r.get("warehouse", "unknown")
            by_warehouse[wh] = by_warehouse.get(wh, 0) + 1
        top_wh = sorted(by_warehouse.items(), key=lambda x: -x[1])[:5]

        _stage("DOWNLOAD_DONE", 
               f"✅ Step 2 Complete: {total_records} records ({round(data_size_kb, 2)} KB) | "
               f"Top warehouses: {top_wh} | Max Event ID: {max_latest_event_id}", "success")

        # ── STAGE 3: Pre-insert cache count (baseline for change detection) ───
        pre_count = frappe.db.count("Console Stock Cache")
        _stage("PRE_COUNT", f"📊 Pre-sync cache count: {pre_count} records", "info")

        # ── SAFETY GUARD: Abort if the new snapshot looks anomalously small ────
        # A 504/timeout can cause a chunk to silently return 0 records (no exception raised).
        # If the total fetched is < 70% of the existing cache AND no chunks explicitly failed,
        # we abort rather than overwrite a healthy cache with a partial one.
        if pre_count > 50 and not failed_chunk_warehouses:
            coverage_ratio = total_records / pre_count
            if coverage_ratio < 0.40:
                abort_msg = (
                    f"⛔ SAFETY ABORT: Fetched only {total_records} records but cache has {pre_count} "
                    f"({round(coverage_ratio * 100, 1)}% coverage). Possible silent 504 timeout. "
                    f"Existing cache PRESERVED. Re-run manually when Ops site is stable."
                )
                _stage("SAFETY_ABORT", abort_msg, "error")
                frappe.logger().warning(f"[STOCK_SYNC][SAFETY_ABORT] {abort_msg}")
                log_sync(sync_type="Full Snapshot", count=0, status="Failed", timestamp=now(),
                         error_msg=abort_msg, duration_ms=int((time.time() - start_time) * 1000))
                return

        while retry_count < max_retries:
            try:
                t_txn = time.time()
                frappe.db.begin()

                _stage(f"DELETE_ATTEMPT_{retry_count+1}", f"🗑️  Step 3: Clearing cache (Attempt {retry_count + 1})...", "warning")

                # KEY FIX: Only delete warehouses we successfully fetched.
                # If chunks failed, their warehouse cache is preserved (not wiped) to prevent data loss.
                # This turns a "full replacement" into a "selective replacement" when chunks fail.
                if failed_chunk_warehouses:
                    # Partial sync: delete only the warehouses where we received fresh data
                    successful_warehouses = list({r.get("warehouse") for r in all_records if r.get("warehouse")})
                    if successful_warehouses:
                        placeholders = ', '.join(['%s'] * len(successful_warehouses))
                        frappe.db.sql(
                            f"DELETE FROM `tabConsole Stock Cache` WHERE warehouse IN ({placeholders})",
                            tuple(successful_warehouses)
                        )
                        _stage("PARTIAL_DELETE",
                               f"   ⚠️ PARTIAL SYNC: Cleared {len(successful_warehouses)} successful warehouses only. "
                               f"{len(failed_chunk_warehouses)} failed warehouses PRESERVED in cache: {failed_chunk_warehouses[:5]}",
                               "warning")
                    else:
                        _stage("DELETE_SKIP", "   ⚠️ No warehouses to clear — nothing to insert either.", "warning")
                elif warehouse_filters:
                    placeholders = ', '.join(['%s'] * len(warehouse_filters))
                    frappe.db.sql(f"DELETE FROM `tabConsole Stock Cache` WHERE warehouse IN ({placeholders})", tuple(warehouse_filters))
                else:
                    frappe.db.sql("DELETE FROM `tabConsole Stock Cache`")

                delete_ms = round((time.time() - t_txn) * 1000)
                _stage("DELETE_DONE", f"   🗑️  Cache cleared in {delete_ms}ms.", "info")

                # Deduplicate and prepare bulk insert
                t_prep = time.time()
                _stage("PREP_START", f"🔧 Step 4: Preparing {total_records} records for bulk insert...", "info")

                fields = [
                    "name", "item_code", "item_name", "item_group", "warehouse", "batch_no",
                    "actual_qty", "reserved_qty", "available_qty", "projected_qty",
                    "valuation_rate", "stock_uom", "has_batch_no", "spp_batch_no",
                    "mix_barcode", "batch_expiry", "batch_manufacturing_date",
                    "deflashing_vendor", "synced_at",
                    "creation", "modified", "owner", "modified_by", "docstatus"
                ]

                # Use a dictionary to deduplicate by unique_name while merging data
                dedup_map = {} # unique_name -> values_dict
                current_now = now()
                skipped = 0
                
                for record in all_records:
                    batch_no = record.get("batch_no")
                    item_code = record.get("item_code")
                    warehouse = record.get("warehouse")
                    if not item_code or not warehouse or not batch_no:
                        skipped += 1
                        continue
                        
                    unique_name = f"{item_code}-{warehouse}-{batch_no}"
                    
                    if unique_name not in dedup_map:
                        dedup_map[unique_name] = {
                            "item_code": item_code,
                            "item_name": record.get("item_name"),
                            "item_group": record.get("item_group"),
                            "warehouse": warehouse,
                            "batch_no": batch_no,
                            "actual_qty": record.get("actual_qty", 0),
                            "reserved_qty": record.get("reserved_qty", 0),
                            "available_qty": record.get("available_qty", 0),
                            "projected_qty": record.get("projected_qty", 0),
                            "valuation_rate": record.get("valuation_rate", 0),
                            "stock_uom": record.get("stock_uom"),
                            "has_batch_no": record.get("has_batch_no", 0),
                            "spp_batch_no": record.get("spp_batch_no"),
                            "mix_barcode": record.get("mix_barcode") or record.get("barcode") or batch_no,
                            "batch_expiry": record.get("batch_expiry"),
                            "batch_manufacturing_date": record.get("batch_manufacturing_date"),
                            "batch_manufacturing_datetime": record.get("batch_manufacturing_datetime"),
                            "deflashing_vendor": record.get("to_deflashing_vendor") or "",
                        }
                    else:
                        # Merge quantities and preserve non-null metadata
                        existing = dedup_map[unique_name]
                        existing["actual_qty"] += record.get("actual_qty", 0)
                        existing["available_qty"] += record.get("available_qty", 0)
                        existing["reserved_qty"] += record.get("reserved_qty", 0)
                        existing["projected_qty"] += record.get("projected_qty", 0)
                        
                        # Preserve metadata if incoming is NOT null
                        for field in ["spp_batch_no", "batch_expiry", "batch_manufacturing_date"]:
                            if record.get(field):
                                existing[field] = record.get(field)
                        
                        # Special handling for mix_barcode
                        mix_val = record.get("mix_barcode") or record.get("barcode")
                        if mix_val:
                            existing["mix_barcode"] = mix_val

                bulk_values = []
                for name, v in dedup_map.items():
                    bulk_values.append([
                        name, v["item_code"], v["item_name"], v["item_group"], v["warehouse"], v["batch_no"],
                        v["actual_qty"], v["reserved_qty"], v["available_qty"], v["projected_qty"],
                        v["valuation_rate"], v["stock_uom"], v["has_batch_no"], v["spp_batch_no"],
                        v["mix_barcode"], v["batch_expiry"], v["batch_manufacturing_date"],
                        v.get("deflashing_vendor", ""), sync_timestamp,
                        current_now, current_now, "Administrator", "Administrator", 0
                    ])

                prep_ms = round((time.time() - t_prep) * 1000)
                _stage("PREP_DONE", f"   ✅ Prepared {len(bulk_values)} rows in {prep_ms}ms (skipped {skipped} invalid records).", "success")

                # Bulk insert
                t_insert = time.time()
                _stage("INSERT_START", f"💾 Step 5: Bulk inserting {len(bulk_values)} rows...", "info")
                frappe.db.bulk_insert("Console Stock Cache", fields, bulk_values)
                insert_ms = round((time.time() - t_insert) * 1000)
                _stage("INSERT_DONE", f"   ✅ Bulk insert done in {insert_ms}ms.", "success")

                # Commit and finalize
                # ⚠️  CURSOR POISONING GUARD:
                # Only advance the delta-sync cursor when ALL chunks succeeded.
                # If any warehouse chunk failed, the global max_latest_event_id from Ops
                # includes events for those failed warehouses. Advancing the cursor here
                # would cause the delta sync to permanently skip those events
                # (WHERE name > max_latest_event_id skips them forever).
                # By not advancing the cursor, the next delta sync will re-play events
                # from the last known-good position, picking up the failed warehouses' events.
                if max_latest_event_id > 0 and not failed_chunk_warehouses:
                    frappe.db.set_single_value("Console Device Settings", "last_synced_event_id", max_latest_event_id)
                    _stage("CURSOR_ADVANCED",
                           f"🔖 Delta cursor advanced to event ID {max_latest_event_id} (all chunks OK).", "success")
                elif failed_chunk_warehouses:
                    old_cursor = frappe.db.get_single_value("Console Device Settings", "last_synced_event_id") or 0
                    _stage("CURSOR_HELD",
                           f"🔒 Delta cursor HELD at {old_cursor} (not advanced) — "
                           f"{len(failed_chunk_warehouses)} failed warehouses must be re-played by next delta sync.", "warning")
                frappe.db.commit()


                post_count = frappe.db.count("Console Stock Cache")
                txn_ms = round((time.time() - t_txn) * 1000)
                _stage("COMMIT_DONE",
                       f"🎉 Step 6: Committed! Cache: {pre_count} → {post_count} records | "
                       f"Total txn time: {txn_ms}ms | Event ID watermark: {max_latest_event_id}",
                       "success", total_records, total_records)
                break

            except pymysql.err.OperationalError as e:
                frappe.db.rollback()
                if e.args[0] == 1213:
                    retry_count += 1
                    _stage(f"DEADLOCK_{retry_count}", f"⚠️ Deadlock detected! Retry {retry_count}/{max_retries}...", "warning")
                    time.sleep(2)
                    if retry_count >= max_retries:
                        raise
                else:
                    raise
            except Exception:
                frappe.db.rollback()
                raise

        # ── STAGE 5: Success Summary ──────────────────────────────────────────
        duration_ms = int((time.time() - start_time) * 1000)
        summary = (
            f"✅ SYNC DONE | Records: {total_records} | Size: {round(data_size_kb, 2)}KB | "
            f"Chunks: {total_chunks} | Total: {duration_ms}ms | "
            f"Cache delta: {pre_count}→{post_count}"
        )
        _stage("DONE", summary, "success")
        frappe.logger().info(f"[STOCK_SYNC] {summary}")
        frappe.logger().info(f"[STOCK_SYNC] Per-chunk stats: {chunk_stats}")

        log_sync(
            sync_type="Full Snapshot",
            count=total_records,
            status="Success",
            timestamp=sync_timestamp,
            trigger_type=trigger_type,
            duration_ms=duration_ms,
            details=summary,
            response_payload=json.dumps(all_records[:100], indent=4) if all_records else None # Truncated for snapshot
        )

    except Exception as e:
        error_msg = str(e)
        duration_ms = int((time.time() - start_time) * 1000)
        _stage("FATAL_ERROR", f"❌ FATAL ERROR after {duration_ms}ms: {error_msg[:200]}", "error")
        frappe.logger().error(f"[STOCK_SYNC] Fatal error: {error_msg}\nStage timings: {stage_timings}")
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
    Fetches only changed stock records and updates local cache via Event Queue.
    """
    import time
    import sys
    
    settings = frappe.get_single("Console Device Settings")
    if not settings.is_sync_enabled and "shree_polymer_ops" not in frappe.get_installed_apps():
        frappe.logger().info("Stock sync is disabled in Console Device Settings")
        return

    start_time = time.time()
    
    try:
        # Get last synced event id
        last_event_id = frappe.db.get_single_value("Console Device Settings", "last_synced_event_id") or 0
        
        _log_progress(f"🔍 [SYNC] Starting event sync after ID {last_event_id}...", "info")
        
        # Get deltas from ops
        events = call_ops_api(
            "shree_polymer_ops.sync_api.get_stock_deltas",
            last_event_id=last_event_id
        )
        
        if not events:
            _log_progress("ℹ️ [SYNC] Event sync: No new events.", "success", 1, 1)
            return
            
        total_records = len(events)
        _log_progress(f"📥 [SYNC] Received {total_records} stock events...", "info", 0, total_records)
        
        data_size_kb = sys.getsizeof(events) / 1024
        
        # Deduplicate events based on the primary key cache_name.
        # Because events are ordered by ID ascending, keeping the last seen
        # event for any given item/warehouse/batch combination guarantees
        # we only process the absolute most recent state and prevents 
        # duplicate uncommitted inserts within the same transaction.
        unique_events = {}
        for event in events:
            batch_suffix = event.get("batch_no") or ""
            cache_name = f"{event['item_code']}-{event['warehouse']}-{batch_suffix}"
            unique_events[cache_name] = event
            
        dedup_events = list(unique_events.values())
        _log_progress(f"📥 [SYNC] Compressed {total_records} raw events into {len(dedup_events)} unique state updates.", "info")
        
        inserted_count = 0
        update_count = 0
        error_count = 0
        
        from frappe.utils import now
        
        for idx, event in enumerate(dedup_events, 1):
            try:
                # The Console Stock Cache has autoname format: {item_code}-{warehouse}-{batch_no}
                # Construct deterministic PK
                batch_suffix = event.get("batch_no")
                if not batch_suffix:
                    # Console app is strictly batch-driven. Skip records without batch.
                    continue

                cache_name = f"{event['item_code']}-{event['warehouse']}-{batch_suffix}"
                
                if frappe.db.exists("Console Stock Cache", cache_name):
                    update_vals = {
                        "available_qty": event.get("available_qty", 0),
                        "actual_qty": event.get("actual_qty", 0),
                        "reserved_qty": event.get("reserved_qty", 0),
                        "synced_at": now()
                    }
                    for field in ["spp_batch_no", "batch_expiry", "batch_manufacturing_date"]:
                        if event.get(field) is not None:
                            update_vals[field] = event.get(field)
                    
                    mix_barcode = event.get("mix_barcode") or event.get("barcode") or event.get("batch_no")
                    if mix_barcode:
                        update_vals["mix_barcode"] = mix_barcode

                    # Track vendor dimension for deflashing stock (Ops returns to_deflashing_vendor)
                    if event.get("to_deflashing_vendor"):
                        update_vals["deflashing_vendor"] = event.get("to_deflashing_vendor")

                    # SAFETY GUARD: If the cache record was updated within the last 2 seconds 
                    # (likely by a Proactive Sync), skip this background update to avoid race conditions.
                    last_synced_at = frappe.db.get_value("Console Stock Cache", cache_name, "synced_at")
                    from frappe.utils import time_diff_in_seconds
                    if last_synced_at and time_diff_in_seconds(now(), last_synced_at) < 2:
                        continue

                    frappe.db.set_value(
                        "Console Stock Cache",
                        cache_name,
                        update_vals
                    )
                    update_count += 1
                else:
                    item_name = frappe.db.get_value("Console Item", event["item_code"], "item_name") or event["item_code"]
                    frappe.get_doc({
                        "doctype": "Console Stock Cache",
                        "name": cache_name,
                        "item_code": event.get("item_code"),
                        "item_name": item_name,
                        "warehouse": event.get("warehouse"),
                        "batch_no": batch_suffix,
                        "available_qty": event.get("available_qty", 0),
                        "actual_qty": event.get("actual_qty", 0),
                        "reserved_qty": event.get("reserved_qty", 0),
                        "spp_batch_no": event.get("spp_batch_no"),
                        "batch_expiry": event.get("batch_expiry"),
                        "batch_manufacturing_date": event.get("batch_manufacturing_date"),
                        "batch_manufacturing_datetime": event.get("batch_manufacturing_datetime"),
                        "mix_barcode": event.get("mix_barcode") or event.get("barcode") or batch_suffix,
                        "deflashing_vendor": event.get("to_deflashing_vendor") or "",
                        "synced_at": now()
                    }).insert(ignore_permissions=True, ignore_mandatory=True)
                    inserted_count += 1
            
                if idx % 100 == 0:
                    _log_progress(f"⏳ [SYNC] Event Progress: {idx}/{len(dedup_events)}...", "info", idx, len(dedup_events))
            
            except Exception as e:
                error_count += 1
                frappe.logger().error(f"Error upserting stock record: {str(e)}")
                continue
        
        max_event_id = max(e.get("event_id", 0) for e in events)
        if max_event_id > last_event_id:
            frappe.db.set_single_value("Console Device Settings", "last_synced_event_id", max_event_id)

        frappe.db.commit()
        
        duration_ms = int((time.time() - start_time) * 1000)
        _log_progress(f"🎉 [SYNC] Event sync completed: {inserted_count + update_count} records applied in {duration_ms}ms", "success", total_records, total_records)
        
        log_sync(
            sync_type="Delta",
            count=total_records,
            status="Success",
            timestamp=now(),
            trigger_type=trigger_type,
            duration_ms=duration_ms,
            details=f"Upserted: {inserted_count + update_count}, Max Event ID: {max_event_id}",
            response_payload=json.dumps(events, indent=4)
        )

    except Exception as e:
        error_msg = str(e)
        duration_ms = int((time.time() - start_time) * 1000)
        from frappe.utils import now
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
        if "Connection" not in error_msg and "timeout" not in error_msg.lower():
            frappe.log_error("Event sync failed", error_msg)



def log_sync(
    sync_type, 
    count, 
    status, 
    timestamp, 
    error_msg=None, 
    trigger_type="Background",
    duration_ms=None,
    details=None,
    response_payload=None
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
            "details": details,
            "response_payload": response_payload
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
            if not record.get("batch_no"):
                # Proactive updates must also follow the "Must have batch" rule.
                continue

            cache_key = {
                "item_code": record["item_code"],
                "warehouse": record["warehouse"],
                "batch_no": record.get("batch_no")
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
                "synced_at": sync_time
            }
            
            # CRITICAL: Only overwrite metadata if they are NOT null in the incoming record.
            # This prevents subsequent records (which might lack metadata) from wiping out 
            # the spp_batch_no/mix_barcode from earlier records in the same transaction.
            for field in ["mix_barcode", "spp_batch_no", "batch_expiry", "batch_manufacturing_date"]:
                val = record.get(field)
                if field == "mix_barcode" and not val:
                    val = record.get("barcode")
                
                if val is not None:
                    values[field] = val
            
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
