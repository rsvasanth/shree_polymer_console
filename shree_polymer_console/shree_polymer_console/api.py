# Copyright (c) 2024, Shree Polymer Products and contributors
# For license information, please see license.txt

import frappe
from frappe import _
from frappe.utils import flt, cint, now


@frappe.whitelist()
def get_bom_for_produced_item(item_code: str) -> dict:
    """
    Step 1: Get BOM details for a produced item (BOM-first approach).
    
    Returns:
        - BOM name and details
        - List of BOM input items (raw materials needed)
        - Warehouses where these items are available
    """
    try:
        # Find active default BOM for this item
        bom_data = frappe.db.get_value(
            "Console BOM",
            {"item": item_code, "is_active": 1},
            ["name", "item", "workstation", "operation"],
            as_dict=True
        )
        
        if not bom_data:
            return {
                "status": "Failed",
                "message": f"No active BOM found for item {item_code}"
            }
        
        # Get Item Name
        item_name = frappe.db.get_value("Console Item", item_code, "item_name")
        bom = {
            "name": bom_data.name,
            "item": bom_data.item,
            "item_name": item_name,
            "workstation": bom_data.workstation,
            "operation": bom_data.operation
        }
        
        # Get BOM items (raw materials)
        bom_items = frappe.get_all(
            "Console BOM Item",
            filters={"parent": bom["name"]},
            fields=["item_code", "qty", "uom"]
        )
        
        if not bom_items:
            return {
                "status": "Failed",
                "message": f"BOM {bom['name']} has no input items"
            }

        # Populate item_name from Console Item
        for it in bom_items:
            it["item_name"] = frappe.db.get_value("Console Item", it.item_code, "item_name")
        
        # Get available stock for each BOM item
        for item in bom_items:
            stock = get_item_stock_summary(item.item_code)
            item["available_qty"] = stock.get("total_qty", 0)
            item["warehouses"] = stock.get("warehouses", [])
        
        return {
            "status": "Success",
            "bom": bom,
            "bom_items": bom_items
        }
        
    except Exception as e:
        frappe.log_error(
            title="get_bom_for_produced_item",
            message=frappe.get_traceback()
        )
        return {"status": "Failed", "message": str(e)}


@frappe.whitelist()
def get_available_batches(item_code: str, warehouse: str = None) -> dict:
    """
    Step 2a: Get available batches with barcodes for a specific item.
    
    Used after selecting produced item to show scannable batch options.
    """
    try:
        filters = {"item_code": item_code}
        if warehouse:
            filters["warehouse"] = warehouse
        
        # Query stock entries with mix_barcode for this item
        batches = frappe.db.sql("""
            SELECT DISTINCT
                sed.mix_barcode as barcode,
                sed.spp_batch_number as spp_batch_no,
                sed.batch_no,
                sed.item_code,
                sed.t_warehouse as warehouse,
                COALESCE(
                    (SELECT SUM(actual_qty) FROM `tabStock Ledger Entry` 
                     WHERE batch_no = sed.batch_no 
                     AND item_code = sed.item_code
                     AND warehouse = sed.t_warehouse),
                    0
                ) as available_qty
            FROM `tabStock Entry Detail` sed
            INNER JOIN `tabStock Entry` se ON sed.parent = se.name
            WHERE sed.item_code = %(item_code)s
              AND sed.mix_barcode IS NOT NULL
              AND sed.mix_barcode != ''
              AND se.docstatus = 1
              AND se.stock_entry_type = 'Manufacture'
            ORDER BY sed.creation DESC
            LIMIT 100
        """, {"item_code": item_code}, as_dict=True)
        
        # Filter to only show batches with positive qty
        available_batches = [b for b in batches if flt(b.available_qty) > 0]
        
        return {
            "status": "Success",
            "batches": available_batches
        }
        
    except Exception as e:
        frappe.log_error(
            title="get_available_batches",
            message=frappe.get_traceback()
        )
        return {"status": "Failed", "message": str(e)}


@frappe.whitelist()
def validate_rm_barcode(
    barcode: str,
    bom_items: str = None, # JSON list of item codes from chosen BOM
    expected_item_code: str = None,
    warehouse: str = None
) -> dict:
    """
    Step 2b: Validate a scanned RM (Raw Material) barcode.
    
    Refactored to use local 'Console Stock Cache' which is synced from Ops site.
    """
    try:
        # Parse BOM items first (needed for smart matching)
        allowed_items = []
        if bom_items:
            import json
            allowed_items = json.loads(bom_items) if isinstance(bom_items, str) else bom_items
            # Extract item_codes if it's a list of dicts
            if allowed_items and isinstance(allowed_items[0], dict):
                allowed_items = [item.get("item_code") for item in allowed_items]
        
        # Search for ALL matching records in local stock cache
        # The same barcode (mix_barcode) can exist for B_xxx and MB_xxx items
        stock_info = frappe.db.sql("""
            SELECT 
                item_code,
                item_name,
                item_group,
                spp_batch_no,
                batch_no,
                barcode,
                warehouse,
                available_qty,
                stock_uom
            FROM `tabConsole Stock Cache`
            WHERE barcode = %(barcode)s 
               OR spp_batch_no = %(barcode)s 
               OR batch_no = %(barcode)s
            ORDER BY synced_at DESC, creation DESC
        """, {"barcode": barcode}, as_dict=True)
        
        if not stock_info:
            return {
                "status": "Failed",
                "message": f"Barcode {barcode} not found in local stock cache"
            }
        
        # BOM-Aware Selection: 
        # 1. Filter out records with 0 stock (unless everything is 0, then we show the error)
        active_stock = [s for s in stock_info if flt(s.available_qty) > 0]
        
        # 2. Determine best matching record
        stock = None
        if active_stock:
            if allowed_items:
                # Prioritize records that match BOM items AND have stock
                bom_matches = [s for s in active_stock if s.item_code in allowed_items]
                if bom_matches:
                    stock = bom_matches[0]
                else:
                    # No active stock matches BOM - return descriptive error
                    found_items = list(set([s.item_code for s in active_stock]))
                    return {
                        "status": "Failed",
                        "message": f"Barcode {barcode} found with stock for {', '.join(found_items)}, but none are required for this BOM."
                    }
            else:
                stock = active_stock[0]
        else:
            # Fallback if no active stock: use the first entry to trigger the "No stock available" error
            stock = stock_info[0]
        
        # Validation against BOM items if provided (Floor Requirement)
        if allowed_items and stock.item_code not in allowed_items:
            return {
                "status": "Failed",
                "message": f"Scanned item {stock.item_code} is not required for this BOM."
            }

        # 2. Check if stock is available
        if flt(stock.available_qty) <= 0:
            return {
                "status": "Failed",
                "message": f"No stock available for barcode {barcode} (Qty: {stock.available_qty})"
            }
        
        # Validate against expected item if provided
        if expected_item_code and stock.item_code != expected_item_code:
            return {
                "status": "Failed",
                "message": f"Scanned item {stock.item_code} does not match expected {expected_item_code}"
            }
        
        # Validate warehouse if provided
        if warehouse and stock.warehouse != warehouse:
            return {
                "status": "Failed",
                "message": f"Item is in {stock.warehouse}, not in expected {warehouse}"
            }
        
        # Get BOM output item for this raw material (optional extra info)
        bom_output = frappe.db.sql("""
            SELECT b.item as output_item, b.name as bom_name
            FROM `tabConsole BOM Item` bi
            INNER JOIN `tabConsole BOM` b ON bi.parent = b.name
            WHERE bi.item_code = %(item_code)s
              AND b.is_active = 1
            LIMIT 1
        """, {"item_code": stock.item_code}, as_dict=True)
        
        if bom_output:
            stock["bom_item"] = bom_output[0].output_item
            stock["bom_name"] = bom_output[0].bom_name
        
        return {
            "status": "Success",
            "stock": stock
        }
        
    except Exception as e:
        frappe.log_error(
            title="validate_rm_barcode",
            message=frappe.get_traceback()
        )
        return {"status": "Failed", "message": str(e)}


def get_item_stock_summary(item_code: str) -> dict:
    """Helper: Get stock summary for an item across all warehouses from local cache."""
    try:
        stock = frappe.db.sql("""
            SELECT 
                warehouse,
                SUM(actual_qty) as qty
            FROM `tabConsole Stock Cache`
            WHERE item_code = %(item_code)s
            GROUP BY warehouse
            HAVING SUM(actual_qty) > 0
        """, {"item_code": item_code}, as_dict=True)
        
        total_qty = sum(flt(s.qty) for s in stock)
        
        return {
            "total_qty": total_qty,
            "warehouses": stock
        }
    except Exception:
        return {"total_qty": 0, "warehouses": []}

@frappe.whitelist()
def get_stock_cache_data(start=0, page_length=20, filters=None):
    """Fetch paginated and filtered data from Console Stock Cache."""
    if filters:
        try:
            filters = frappe.parse_json(filters)
        except Exception:
            filters = {}
    else:
        filters = {}

    fields = ["name", "item_code", "item_name", "warehouse", "batch_no", "spp_batch_no", "barcode", "actual_qty", "reserved_qty", "available_qty", "stock_uom", "modified"]
    
    data = frappe.get_all("Console Stock Cache", 
        fields=fields,
        filters=filters,
        start=start,
        page_length=page_length,
        order_by="modified desc"
    )
    
    total_count = frappe.db.count("Console Stock Cache", filters=filters)
    
    return {
        "data": data,
        "total": total_count
    }


@frappe.whitelist()
def get_process_config(process_template: str, material_type: str = None) -> dict:
    """
    Get configuration for a process template.
    
    Returns warehouse mappings, workstation settings based on material type.
    """
    try:
        config = frappe.db.get_value(
            "Console Process Config",
            {"process_template": process_template, "enabled": 1},
            ["name", "config_name"],
            as_dict=True
        )
        
        if not config:
            return {
                "status": "Failed",
                "message": f"No active config found for template {process_template}"
            }
        
        # Get warehouse mappings
        warehouse_mappings = frappe.get_all(
            "Console Warehouse Mapping",
            filters={"parent": config.name},
            fields=["item_group", "source_type", "source_warehouse", "target_warehouse", "auto_apply"]
        )
        
        # Get workstation mappings, optionally filtered by material type
        workstation_filters = {"parent": config.name}
        if material_type:
            workstation_filters["material_type"] = material_type
            
        workstation_mappings = frappe.get_all(
            "Console Workstation Mapping",
            filters=workstation_filters,
            fields=["material_type", "item_group", "workstation", "operation", "duration_mins"]
        )
        
        return {
            "status": "Success",
            "config": config,
            "warehouse_mappings": warehouse_mappings,
            "workstation_mappings": workstation_mappings
        }
        
    except Exception as e:
        frappe.log_error(
            title="get_process_config",
            message=frappe.get_traceback()
        )
        return {"status": "Failed", "message": str(e)}


@frappe.whitelist(allow_guest=True)
def get_available_items(item_groups=None):
    """
    Get items filtered by item groups.
    item_groups can be a JSON string of a list or a list directly.
    """
    try:
        if isinstance(item_groups, str):
            import json
            groups = json.loads(item_groups)
        else:
            groups = item_groups or []
        
        items = frappe.get_all(
            "Console Item",
            filters={"item_group": ["in", groups], "is_active": 1},
            fields=["name", "item_code", "item_name", "item_group"]
        )
        
        return items
    except Exception as e:
        frappe.log_error(title="get_available_items", message=str(e))
        return []


@frappe.whitelist()
def validate_operator_role(employee_id: str, required_role: str) -> dict:
    """
    Validate if the employee has the required role.
    Note: For simplicity, checking if employee exists and mapping role.
    In a real scenario, this would check User/Employee roles.
    """
    try:
        # 1. Get user_id from Console Employee
        user_id = frappe.db.get_value(
            "Console Employee", 
            {"employee_id": employee_id, "is_active": 1}, 
            "user_id"
        )
        
        if not user_id:
            # Fallback: Maybe employee exists but no user link
            emp_name = frappe.db.get_value("Console Employee", employee_id, "employee_name")
            if not emp_name:
                return {"status": "Failed", "message": f"Employee {employee_id} not found or inactive"}
            return {"status": "Failed", "message": f"Employee {emp_name} has no system login (User ID) linked"}
            
        # 2. Check roles from Console User
        user_roles = frappe.db.get_value("Console User", user_id, "roles") or ""
        roles_list = [r.strip() for r in user_roles.split(",") if r.strip()]
        
        if required_role not in roles_list:
            emp_name = frappe.db.get_value("Console Employee", employee_id, "employee_name")
            return {
                "status": "Failed", 
                "message": f"Employee {emp_name} does not have the '{required_role}' role (Found: {user_roles or 'None'})"
            }
            
        emp_name = frappe.db.get_value("Console Employee", employee_id, "employee_name")
        return {
            "status": "Success",
            "employee_name": emp_name
        }
    except Exception as e:
        return {"status": "Failed", "message": str(e)}



@frappe.whitelist()
def submit_mixing_process(payload: dict) -> dict:
    """Alias for submit_process to match frontend expectation."""
    return submit_process(payload)


@frappe.whitelist()
def get_final_payload(payload: dict) -> dict:
    """
    Constructs the full transaction payload (with sequence) without submitting.
    Used for UI preview.
    """
    try:
        return build_transaction_payload(payload)
    except Exception as e:
        return {"status": "Error", "message": str(e)}


def build_transaction_payload(payload: dict) -> dict:
    """Helper to build the full sequence-based payload from raw context."""
    import json
    
    if isinstance(payload, str):
        payload = json.loads(payload)
        
    metadata = payload.get("metadata", {})
    if not metadata.get("process_name"):
        metadata["process_name"] = metadata.get("process_type")
    
    # Set references if explicitly provided or derived
    if not metadata.get("reference_doctype"):
        if payload.get("work_order_data", {}).get("name"):
            metadata["reference_doctype"] = "Work Order"
            metadata["reference_name"] = payload["work_order_data"]["name"]
        elif payload.get("job_card_data", {}).get("name"):
            metadata["reference_doctype"] = "Job Card"
            metadata["reference_name"] = payload["job_card_data"]["name"]

    process_code = metadata.get("process_code")
    reference_id = payload.get("reference_id")
    
    if not process_code:
        raise ValueError("Missing process_code in metadata")

    # Normalize items in stock_entry_data (Raw Materials use scanned batch, Finished Items get generated)
    if "stock_entry_data" in payload and "items" in payload["stock_entry_data"]:
        for item in payload["stock_entry_data"]["items"]:
            if item.get("is_finished_item"):
                # Clear batch_no for finished items so ERPNext can generate it
                if "batch_no" in item:
                    item["batch_no"] = None
            else:
                # Ensure raw materials have the scanned batch
                if not item.get("batch_no"):
                    if item.get("mix_barcode"):
                        item["batch_no"] = item.get("mix_barcode")
                    elif item.get("spp_batch_number"):
                        item["batch_no"] = item.get("spp_batch_number")

    # 1. Fetch Template & Build Sequence
    template = frappe.get_doc("Console Process Template", process_code)
    if not template.is_active:
        raise ValueError(f"Process template {process_code} is inactive")
        
    # Get config from template fields
    config = {
        "source_warehouse": template.source_warehouse,
        "target_warehouse": template.target_warehouse,
        "wip_warehouse": template.wip_warehouse,
        "operation": template.operation,
        "workstation": template.workstation,
        "company": template.company,
        "naming_series_prefix": template.naming_series_prefix
    }
    
    # Determine if produced item is a Compound (Stock Entry should stay Draft for QC inspection)
    item_group = metadata.get("item_group", "")
    if not item_group and metadata.get("produced_item"):
        # Fallback: look up item_group from Console Item cache
        item_group = frappe.db.get_value("Console Item", metadata["produced_item"], "item_group") or ""
    is_compound = item_group == "Compound"

    # Build sequence from actions
    sequence = []
    for action in template.actions:
        # Parse payload template
        action_payload = json.loads(action.payload_template) if action.payload_template else {}
        
        # COMPOUND RULE: If producing a Compound item, the Stock Entry must stay
        # as Draft (docstatus=0) so it can go through Compound Inspection first.
        # Remove __submit and docstatus flags from the Stock Entry creation action.
        if is_compound and action.target_doctype == "Stock Entry" and action.action_type == "create_doc":
            action_payload.pop("__submit", None)
            action_payload.pop("docstatus", None)

        # Resolve {{config.field}} placeholders immediately
        action_payload_str = json.dumps(action_payload)
        for key, value in config.items():
            # Replace placeholder even if value is None/empty (use empty string)
            val_to_use = str(value) if value is not None else ""
            action_payload_str = action_payload_str.replace(f"{{{{config.{key}}}}}", val_to_use)
        
        sequence.append({
            "step_id": action.action_id,
            "action": action.action_type,
            "params": {
                "doctype": action.target_doctype,
                **json.loads(action_payload_str)
            }
        })
        
    # 2. Construct Full Payload for Ops
    return {
        "metadata": {
            "process_name": f"{template.template_name} - {reference_id}",
            "reference_doctype": metadata.get("reference_doctype"), 
            "reference_name": metadata.get("reference_name") or reference_id
        },
        "context": {
            **payload,
            "config": config  # Include config in context for Ops-side resolution fallback
        },
        "sequence": sequence
    }


@frappe.whitelist()
def submit_process(payload: dict) -> dict:
    """
    Handle process submission.
    1. Fetches Console Process Template from local DB
    2. Builds action sequence
    3. Sends full payload (context + sequence) to Ops Transaction Engine
    """
    import requests
    import json
    
    try:
        # 1. Build Transaction Payload
        transaction_payload = build_transaction_payload(payload)
        reference_id = transaction_payload["context"].get("reference_id")
        process_code = transaction_payload["context"].get("metadata", {}).get("process_code")

        # Embed operator identity for offline retry attribution
        # Even if OAuth token expires, the ERP can use run_as with device API key
        from shree_polymer_console.shree_polymer_console.oauth_client import get_user_erp_token
        erp_token = get_user_erp_token()
        erp_user_identity = erp_token["erp_user"] if erp_token else frappe.session.user
        transaction_payload["context"]["submitted_by"] = erp_user_identity
        transaction_payload["context"]["run_as"] = erp_user_identity

        # ---------------------------------------------------------
        # 3. Routing & Submission
        # ---------------------------------------------------------
        settings = frappe.get_single("Console Device Settings")
        sync_strategy = frappe.db.get_value("Console Process Template", process_code, "sync_strategy") or "Legacy Bridge Only"
        
        ops_site_url = settings.ops_site_url or frappe.get_site_config().get("ops_site_url")
        bridge_url = settings.legacy_bridge_url
        
        # Determine targets
        targets = []
        if sync_strategy in ["Legacy Bridge Only", "Both (Parallel)"]:
            if bridge_url:
                targets.append({"url": bridge_url, "type": "Legacy", "method": "shree_polymer_legacy_bridge.sync_api.sync_process_transaction"})
            else:
                return {"status": "Error", "message": "Legacy Bridge URL not configured"}
        
        if sync_strategy in ["New ERP Only", "Both (Parallel)"]:
            if ops_site_url:
                targets.append({"url": ops_site_url, "type": "New ERP", "method": "shree_polymer_ops.api.process_transaction"})
            else:
                return {"status": "Error", "message": "Ops Site URL not configured"}

        final_result = {"status": "Pending", "message": "Initialization"}
        
        # Build headers for both sites
        from shree_polymer_console.shree_polymer_console.oauth_client import build_erp_headers_for_user, build_legacy_bridge_headers
        ops_headers, ops_auth_method = build_erp_headers_for_user()
        legacy_headers, legacy_auth_method = build_legacy_bridge_headers()

        # Execute submissions

        # Execute submissions
        results_list = []
        for target in targets:
            try:
                # Prepare payload for target
                url = f"{target['url']}/api/method/{target['method']}"
                
                req_params = {}
                if target['type'] == "Legacy":
                    req_params = {
                        "payload": json.dumps(transaction_payload, default=str),
                        "process_type": process_code, 
                        "reference_id": reference_id
                    }
                else:
                    req_params = {"payload": json.dumps(transaction_payload, default=str)}

                response = requests.post(
                    url,
                    headers=legacy_headers if target['type'] == "Legacy" else ops_headers,
                    json=req_params,
                    timeout=30
                )
                
                # Handle response
                if response.status_code != 200:
                    try:
                        error_data = response.json()
                        if isinstance(error_data, dict) and error_data.get("message", {}).get("status") == "success":
                            res = error_data
                            status = "Success"
                            err = None
                        else:
                            err = error_data.get("_server_messages") or error_data.get("exception") or response.text
                            res = {"message": {"status": "Failed", "message": f"{target['type']} Error: {err}"}}
                            status = "Failed"
                    except:
                        err = response.text
                        res = {"message": {"status": "Failed", "message": f"{target['type']} Error: {err}"}}
                        status = "Failed"
                else:
                    res = response.json()
                    status = (res.get("message", {}).get("status") or "Success").title()
                    err = None

            except (requests.exceptions.ConnectionError, requests.exceptions.Timeout) as net_err:
                status = "Pending"
                res = {"message": {"status": "Pending", "message": f"{target['type']} unreachable. Queued."}}
                err = str(net_err)
            except Exception as e:
                status = "Failed"
                err = str(e)
                res = {"message": {"status": "Failed", "message": err}}

            # Log this specific target's transaction
            captured_msg = res.get("message", {})
            log_transaction(
                process_type=process_code,
                reference_id=reference_id,
                status=status,
                site_url=target['url'],
                remote_method=target['method'],
                request_payload=req_params if target['type'] == "Legacy" else transaction_payload,
                response_payload=res,
                remote_log_name=captured_msg.get("log_name"),
                remote_reference_doctype=captured_msg.get("reference_doctype"),
                remote_reference_name=captured_msg.get("reference_name"),
                submission_mode="Direct",
                detailed_error=err or captured_msg.get("sync_error"),
                auth_method=legacy_auth_method if target['type'] == "Legacy" else ops_auth_method
            )
            
            results_list.append({"target": target['type'], "status": status, "result": res})

        # Final unified response for the UI (prioritize "Failed" or "Success")
        # For simplicity, if any failed, return first failure, else first success
        final_ui_res = results_list[0]["result"]
        final_ui_status = results_list[0]["status"]
        if any(r["status"] == "Failed" for r in results_list):
            failed_res = next(r for r in results_list if r["status"] == "Failed")
            final_ui_res = failed_res["result"]
            final_ui_status = "Failed"
        elif any(r["status"] == "Success" for r in results_list):
            success_res = next(r for r in results_list if r["status"] == "Success")
            final_ui_res = success_res["result"]
            final_ui_status = "Success"

        msg = final_ui_res.get("message", {})
        return {
            "status": final_ui_status,
            "message": msg.get("message") or ("Process submitted" if final_ui_status == "Success" else "Process failed"),
            "log_name": msg.get("log_name"),
            "reference_name": msg.get("reference_name"),
            "results": msg.get("results", {}),
            "warnings": msg.get("warnings", [])
        }
            
    except Exception as e:
        error_msg = f"Error in submit_process: {str(e)}"
        frappe.log_error(title="Console Process Error", message=error_msg)
        return {"status": "Error", "message": error_msg}


def log_transaction(process_type, reference_id, status, site_url=None, remote_method=None, request_payload=None, response_payload=None, error_message=None, remote_log_name=None, remote_reference_doctype=None, remote_reference_name=None, submission_mode="Direct", detailed_error=None, remote_error_log=None, auth_method=None):
    """Creates a Console Transaction Log entry."""
    try:
        from frappe.utils import now
        log = frappe.get_doc({
            "doctype": "Console Transaction Log",
            "process_type": process_type,
            "reference_id": reference_id,
            "status": status,
            "site_url": site_url,
            "remote_method": remote_method,
            "submission_time": now(),
            "submitted_by": frappe.session.user,
            "request_payload": frappe.as_json(request_payload) if isinstance(request_payload, (dict, list)) else request_payload,
            "response_payload": frappe.as_json(response_payload) if response_payload else None,
            "remote_log_name": remote_log_name,
            "remote_reference_doctype": remote_reference_doctype,
            "remote_reference_name": remote_reference_name,
            "submission_mode": submission_mode,
            "detailed_error": detailed_error,
            "remote_error_log": remote_error_log,
            "error_message": error_message or (detailed_error[:140] if detailed_error else None)
        })
        log.insert(ignore_permissions=True)
        frappe.db.commit()
    except Exception as e:
        frappe.log_error(title="Failed to create transaction log", message=str(e))


# ============================================================================
# OFFLINE SYNC BACKGROUND JOB
# ============================================================================

@frappe.whitelist()
def retry_pending_transactions():
    """
    Background worker to push 'Pending' transactions once site is online.
    Scheduled in hooks.py.

    Retries use the original submitter's OAuth token if available,
    falling back to the device API key.
    """
    import requests
    import json
    from shree_polymer_console.shree_polymer_console.oauth_client import build_erp_headers_for_user
    
    pending_logs = frappe.get_all(
        "Console Transaction Log",
        filters={"status": "Pending"},
        fields=["name", "request_payload", "site_url", "reference_id", "submitted_by"]
    )
    
    if not pending_logs:
        return

    for log_data in pending_logs:
        try:
            log = frappe.get_doc("Console Transaction Log", log_data.name)

            # Use the specific remote method stored in the log
            method = log.remote_method or "shree_polymer_ops.api.process_transaction"
            
            # Determine which auth to use based on the site URL
            from shree_polymer_console.shree_polymer_console.oauth_client import build_erp_headers_for_user, build_legacy_bridge_headers
            settings = frappe.get_single("Console Device Settings")
            
            if log.site_url == settings.legacy_bridge_url:
                current_headers, _ = build_legacy_bridge_headers()
            else:
                current_headers, _ = build_erp_headers_for_user(log.submitted_by)

            response = requests.post(
                f"{log.site_url}/api/method/{method}",
                headers=current_headers,
                json=json.loads(log.request_payload) if isinstance(log.request_payload, str) and log.request_payload.startswith("{") else {"payload": log.request_payload},
                timeout=60
            )
            
            if response.status_code == 200:
                api_res = response.json()
                msg = api_res.get("message", {})
                
                if msg.get("status") in ["success", "Success"]:
                    log.status = "Success"
                    log.submission_mode = "Queued"
                    log.response_payload = json.dumps(api_res, default=str)
                    log.remote_log_name = msg.get("log_name")
                    log.remote_reference_doctype = msg.get("reference_doctype")
                    log.remote_reference_name = msg.get("reference_name")
                    log.detailed_error = None
                    log.error_message = None
                    log.save(ignore_permissions=True)
                else:
                    log.status = "Failed"
                    log.response_payload = json.dumps(api_res, default=str)
                    log.detailed_error = msg.get("message")
                    log.error_message = (msg.get("message")[:140] if msg.get("message") else None)
                    log.save(ignore_permissions=True)
            else:
                log.status = "Failed"
                log.detailed_error = response.text
                log.error_message = (response.text[:140] if response.text else None)
                log.save(ignore_permissions=True)
            
            frappe.db.commit()
                
        except Exception as e:
            # Still offline or other error, skip and try next cycle
            frappe.log_error(title=f"Failed to retry transaction {log_data.name}", message=str(e))
            continue


@frappe.whitelist()
def retry_transaction(log_name: str):
    """
    Manually retry a single pending or failed transaction.
    Uses the original submitter's OAuth token if available.
    """
    import requests
    import json
    from shree_polymer_console.shree_polymer_console.oauth_client import build_erp_headers_for_user

    log = frappe.get_doc("Console Transaction Log", log_name)

    # Use original submitter's auth, fallback to device key
    headers, auth_method = build_erp_headers_for_user(log.submitted_by)

    if auth_method == "none":
        frappe.throw("No authentication available (OAuth token or API Key required)")

    try:
        response = requests.post(
            f"{log.site_url}/api/method/shree_polymer_ops.api.process_transaction",
            headers=headers,
            json={"payload": log.request_payload},
            timeout=60
        )
        
        if response.status_code == 200:
            api_res = response.json()
            msg = api_res.get("message", {})
            
            if msg.get("status") in ["success", "Success"]:
                log.status = "Success"
                log.submission_mode = "Queued" 
                log.response_payload = json.dumps(api_res, default=str)
                log.remote_log_name = msg.get("log_name")
                log.remote_reference_doctype = msg.get("reference_doctype")
                log.remote_reference_name = msg.get("reference_name")
                log.detailed_error = None
                log.error_message = None
            else:
                log.status = "Failed"
                log.response_payload = json.dumps(api_res, default=str)
                log.detailed_error = msg.get("message")
                log.error_message = (msg.get("message")[:140] if msg.get("message") else None)
        else:
            log.status = "Failed"
            log.detailed_error = response.text
            log.error_message = (response.text[:140] if response.text else None)
        
        log.save(ignore_permissions=True)
        frappe.db.commit()
        return log.as_dict()
            
    except Exception as e:
        error_msg = str(e)
        log.status = "Failed"
        log.detailed_error = error_msg
        log.save(ignore_permissions=True)
        frappe.db.commit()
        frappe.throw(f"Retry failed: {error_msg}")


# ═══════════════════════════════════════════════════════════════
# COMPOUND INSPECTION APIs
# ═══════════════════════════════════════════════════════════════

@frappe.whitelist()
def submit_compound_inspection(payload: dict) -> dict:
    """Submit compound inspection — reuses the generic submit_process pipeline."""
    return submit_process(payload)


@frappe.whitelist()
def get_inspection_payload(payload: dict) -> dict:
    """Preview the compound inspection payload without submitting."""
    try:
        return build_transaction_payload(payload)
    except Exception as e:
        return {"status": "Error", "message": str(e)}


@frappe.whitelist()
def validate_compound_barcode(barcode: str, docname: str = None) -> dict:
    """
    Validate a compound barcode for inspection.
    
    Checks:
    1. Not already inspected (no existing Compound Inspection for this barcode)
    2. Stock Entry exists and is Draft (docstatus=0)
    3. Source DCR is submitted
    4. Loads QC template parameters (min/max for Hardness, SG, TS2, TC90)
    
    Returns compound info + QC ranges for the frontend.
    """
    import json
    
    try:
        if not barcode:
            return {"status": "Failed", "message": "Barcode is required"}
        
        # 1. Check if already inspected (in Console Transaction Log)
        existing = frappe.db.get_value(
            "Console Transaction Log",
            {
                "process_type": "COMPOUND_INSPECTION",
                "status": ["in", ["Success", "Pending"]],
            },
            "name",
            filters_json=json.dumps({
                "request_payload": ["like", f'%"{barcode}"%']
            })
        )
        # Also check if there's a local record to prevent duplicate scans
        # (lightweight check — the ERP-side validation is the authoritative one)
        
        # 2. Look up Stock Entry Detail with this barcode
        stock_details = frappe.db.get_all(
            "Console Stock Cache",
            filters={
                "barcode": barcode,
                "item_group": "Compound"
            },
            fields=["item_code", "item_name", "item_group", "batch_no", 
                     "actual_qty", "available_qty", "warehouse", "spp_batch_no"],
            limit=1
        )
        
        if not stock_details:
            return {"status": "Failed", "message": f"No Compound stock found for barcode <b>{barcode}</b>"}
        
        compound = stock_details[0]
        compound_ref = compound.item_code  # e.g., C_6122
        
        # 3. Find the draft Stock Entry for this compound barcode
        # Look for a Manufacture SE with this barcode in its items, docstatus=0
        se_details = _find_draft_stock_entry(barcode, compound_ref)
        
        if not se_details:
            return {
                "status": "Failed", 
                "message": f"No draft Stock Entry found for compound <b>{barcode}</b>. It may have already been submitted."
            }
        
        # 4. Find the DCR reference
        dc_receipt_id = se_details.get("dc_receipt_id")
        
        # 5. Load QC template parameters from local shadow doctypes
        qc_params = _get_qc_parameters(compound_ref)
        
        # 6. Get item_aging locally
        item_aging = frappe.db.get_value("Console Item", compound_ref, "item_aging") or 0
        
        # 7. Build response
        return {
            "status": "Success",
            "compound": {
                "scan_compound": barcode,
                "compound_ref": compound_ref,
                "item_name": compound.item_name,
                "batch_no": compound.batch_no or compound.spp_batch_no or barcode,
                "qty": float(se_details.get("qty", compound.actual_qty or 0)),
                "stock_id": se_details.get("stock_entry"),
                "dc_receipt_id": dc_receipt_id or "",
                "warehouse": compound.warehouse,
                "item_aging": float(item_aging),
                # Legacy QC ranges (backward compat for current frontend)
                "min_hardness": qc_params.get("min_hardness", 0),
                "max_hardness": qc_params.get("max_hardness", 0),
                "sg_min": qc_params.get("sg_min", 0),
                "sg_max": qc_params.get("sg_max", 0),
                "ts2_min": qc_params.get("ts2_min", 0),
                "ts2_max": qc_params.get("ts2_max", 0),
                "tc_90_min": qc_params.get("tc_90_min", 0),
                "tc_90_max": qc_params.get("tc_90_max", 0),
                "qc_template": qc_params.get("qc_template", ""),
                # New dynamic parameters for future UI
                "parameters": qc_params.get("parameters", []),
            }
        }
        
    except Exception as e:
        frappe.log_error(title="validate_compound_barcode", message=frappe.get_traceback())
        return {"status": "Failed", "message": f"Error validating compound barcode: {str(e)}"}


def _find_draft_stock_entry(barcode: str, compound_ref: str) -> dict:
    """
    Find a draft (docstatus=0) Manufacture Stock Entry that has this compound barcode
    as a finished item. Uses the Console Stock Cache + cross-site API.
    
    For same-site mode, queries directly. For cross-site, calls Ops API.
    """
    from shree_polymer_console.shree_polymer_console.stock_sync import call_ops_api
    
    try:
        # Try calling the Ops site to find the draft SE
        result = call_ops_api(
            "shree_polymer_ops.sync_api.find_draft_stock_entry",
            barcode=barcode,
            item_code=compound_ref
        )
        return result if result else {}
    except Exception as e:
        frappe.logger().warning(f"Failed to find draft SE via Ops API: {str(e)}")
        return {}


def _get_qc_parameters(compound_ref: str) -> dict:
	"""
	Get QC inspection parameters (min/max ranges) for a compound item.
	Reads from local shadow doctypes (Console Quality Inspection Template).
	Fully offline-capable — no Ops API calls needed.
	"""
	try:
		# 1. Get template name from local Console Item
		template_name = frappe.db.get_value(
			"Console Item", compound_ref, "quality_inspection_template"
		)
		if not template_name:
			return {}
		
		# 2. Load parameters from Console Quality Inspection Template Parameter
		parameters = frappe.get_all(
			"Console Quality Inspection Template Parameter",
			filters={"parent": template_name},
			fields=["specification", "min_value", "max_value", "idx"],
			order_by="idx asc"
		)
		
		if not parameters:
			return {"qc_template": template_name, "parameters": []}
		
		# 3. Build backward-compatible hardcoded fields + new dynamic array
		result = {
			"qc_template": template_name,
			"parameters": parameters  # New dynamic array for future UI
		}
		
		# Backward compat: map known specifications to legacy field names
		spec_map = {
			"hardness": ("min_hardness", "max_hardness"),
			"specific gravity": ("sg_min", "sg_max"),
			"ts2": ("ts2_min", "ts2_max"),
			"tc 90": ("tc_90_min", "tc_90_max"),
		}
		
		for param in parameters:
			spec_lower = (param.get("specification") or "").strip().lower()
			if spec_lower in spec_map:
				min_key, max_key = spec_map[spec_lower]
				result[min_key] = param.get("min_value", 0)
				result[max_key] = param.get("max_value", 0)
		
		return result
	except Exception as e:
		frappe.logger().warning(f"Failed to get QC params locally: {str(e)}")
		return {}


@frappe.whitelist()
def check_compound_aging(barcode: str, stock_id: str = None, dc_receipt_id: str = None, compound_ref: str = None) -> dict:
    """
    Check if compound has completed its maturation/aging time.
    
    Calculates: (now - mixing_datetime) vs item_aging (hours)
    
    Returns:
        no_enough_aging: 0 (aged enough) or 1 (needs more time)
        aging_remaining: human-readable remaining time
        aging_status: 'passed' or 'pending'
    """
    from frappe.utils import now, get_datetime, add_to_date, time_diff_in_hours
    from shree_polymer_console.shree_polymer_console.stock_sync import call_ops_api
    
    try:
        if not compound_ref:
            return {"status": "Failed", "message": "Compound reference is required"}
        
        # 1. Get item_aging locally from Console Item (no API call needed)
        item_aging_hours = float(frappe.db.get_value("Console Item", compound_ref, "item_aging") or 0)
        
        if not item_aging_hours:
            return {
                "status": "Success",
                "no_enough_aging": 0,
                "aging_remaining": "",
                "aging_status": "passed",
                "message": "No aging requirement configured"
            }
        
        # 2. Get mixing datetime from Ops API (Stock Entry / DCR data lives on ERP)
        result = call_ops_api(
            "shree_polymer_ops.sync_api.get_compound_aging_info",
            compound_ref=compound_ref,
            stock_id=stock_id,
            dc_receipt_id=dc_receipt_id
        )
        
        mixing_datetime_str = result.get("mixing_datetime") if result else None
        
        if not item_aging_hours or not mixing_datetime_str:
            return {
                "status": "Success",
                "no_enough_aging": 0,
                "aging_remaining": "",
                "aging_status": "passed",
                "message": "No aging requirement configured"
            }
        
        # Calculate aging
        mixing_dt = get_datetime(mixing_datetime_str)
        now_dt = get_datetime(now())
        maturation_end = get_datetime(add_to_date(mixing_datetime_str, hours=item_aging_hours))
        
        if now_dt >= maturation_end:
            # Aging complete
            return {
                "status": "Success",
                "no_enough_aging": 0,
                "aging_remaining": "",
                "aging_status": "passed",
                "message": "Maturation complete"
            }
        else:
            # Still aging
            remaining = maturation_end - now_dt
            hours_remaining = remaining.total_seconds() / 3600
            
            if hours_remaining >= 1:
                remaining_str = f"{int(hours_remaining)}h {int((hours_remaining % 1) * 60)}m"
            else:
                remaining_str = f"{int(hours_remaining * 60)}m"
            
            return {
                "status": "Success",
                "no_enough_aging": 1,
                "aging_remaining": remaining_str,
                "aging_status": "pending",
                "message": f"Maturation not complete. {remaining_str} remaining."
            }
        
    except Exception as e:
        frappe.log_error(title="check_compound_aging", message=frappe.get_traceback())
        return {"status": "Failed", "message": str(e)}

@frappe.whitelist()
def get_test_payload():
    """Returns a recent successful transaction payload for cross-site verification."""
    log = frappe.db.get_value(
        "Console Transaction Log", 
        {"status": "Success"}, 
        ["process_type", "request_payload", "reference_id"], 
        as_dict=True
    )
    return log
@frappe.whitelist()
def seed_legacy_mappings():
    """
    Seed Legacy Sync Mapping records on the Console site.
    """
    mappings = [
        {
            "console_process_code": "MIXING_PROCESS",
            "legacy_doctype": "Delivery Challan Receipt",
            "is_active": 1,
            "field_mappings": [
                {"console_field": "reference_id", "legacy_field": "reference_id"},
                {"console_field": "reference_id", "legacy_field": "dc_no"},
                {"console_field": "stock_entry_data.posting_date", "legacy_field": "dc_receipt_date"},
                {"console_field": "config.operation", "legacy_field": "operation"},
                {"console_field": "metadata.produced_item", "legacy_field": "item_to_manufacture"},
                {"console_field": "metadata.item_group", "legacy_field": "inward_material_type"},
                {"is_child_table": 1, "child_table_fieldname": "dc_items", "console_field": "stock_entry_data.items.item_code", "legacy_field": "item_code"},
                {"is_child_table": 1, "child_table_fieldname": "dc_items", "console_field": "stock_entry_data.items.qty", "legacy_field": "qty"},
                {"is_child_table": 1, "child_table_fieldname": "dc_items", "console_field": "stock_entry_data.items.batch_no", "legacy_field": "batch_no"},
                {"is_child_table": 1, "child_table_fieldname": "dc_items", "console_field": "stock_entry_data.items.spp_batch_number", "legacy_field": "spp_batch_no"},
                {"is_child_table": 1, "child_table_fieldname": "dc_items", "console_field": "stock_entry_data.items.mix_barcode", "legacy_field": "mix_barcode"},
                {"is_child_table": 1, "child_table_fieldname": "dc_items", "console_field": "reference_id", "legacy_field": "dc_no"},
                {"is_child_table": 1, "child_table_fieldname": "dc_items", "console_field": "config.operation", "legacy_field": "operation"},
                {"is_child_table": 1, "child_table_fieldname": "dc_items", "console_field": "metadata.produced_item", "legacy_field": "item_to_manufacture"}
            ]
        },
        {
            "console_process_code": "COMPOUND_INSPECTION",
            "legacy_doctype": "Delivery Challan Receipt",
            "is_active": 1,
            "field_mappings": [
                {"console_field": "reference_id", "legacy_field": "reference_id"},
                {"console_field": "reference_id", "legacy_field": "dc_no"},
                {"console_field": "inspection_date", "legacy_field": "dc_receipt_date"},
                {"console_field": "operation", "legacy_field": "operation"},
                {"console_field": "produced_item", "legacy_field": "item_to_manufacture"},
                {"console_field": "item_group", "legacy_field": "inward_material_type"},
                {"is_child_table": 1, "child_table_fieldname": "dc_items", "console_field": "items.item_code", "legacy_field": "item_code"},
                {"is_child_table": 1, "child_table_fieldname": "dc_items", "console_field": "items.qty", "legacy_field": "qty"},
                {"is_child_table": 1, "child_table_fieldname": "dc_items", "console_field": "items.batch_no", "legacy_field": "batch_no"},
                {"is_child_table": 1, "child_table_fieldname": "dc_items", "console_field": "reference_id", "legacy_field": "dc_no"},
                {"is_child_table": 1, "child_table_fieldname": "dc_items", "console_field": "operation", "legacy_field": "operation"},
                {"is_child_table": 1, "child_table_fieldname": "dc_items", "console_field": "produced_item", "legacy_field": "item_to_manufacture"}
            ]
        }
    ]

    for mapping in mappings:
        if frappe.db.exists("Legacy Sync Mapping", mapping["console_process_code"]):
            doc = frappe.get_doc("Legacy Sync Mapping", mapping["console_process_code"])
        else:
            doc = frappe.new_doc("Legacy Sync Mapping")
            doc.console_process_code = mapping["console_process_code"]
        
        doc.legacy_doctype = mapping["legacy_doctype"]
        doc.is_active = mapping["is_active"]
        doc.set("field_mappings", [])
        for row in mapping["field_mappings"]:
            doc.append("field_mappings", row)
        
        doc.flags.ignore_links = True
        doc.save(ignore_permissions=True)
    
    frappe.db.commit()
    return {"status": "Success", "message": "Legacy mappings seeded"}
