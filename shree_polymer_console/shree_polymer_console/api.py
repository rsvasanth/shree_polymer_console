# Copyright (c) 2024, Shree Polymer Products and contributors
# For license information, please see license.txt

import frappe
from frappe import _
from frappe.utils import flt, cint, now
from frappe.utils.oauth import get_oauth2_authorize_url


@frappe.whitelist(allow_guest=True)
def initiate_oauth_login(provider: str):
    """Initiate OAuth login flow by redirecting to the provider's authorize URL."""
    if not frappe.db.exists("Social Login Key", provider):
        frappe.throw(_("Social Login Provider {0} not found").format(provider))
        
    redirect_to = frappe.local.request.args.get("redirect_to") or "/"
    authorize_url = get_oauth2_authorize_url(provider, redirect_to)
    
    frappe.local.response["type"] = "redirect"
    frappe.local.response["location"] = authorize_url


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


@frappe.whitelist()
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
    
    # Build sequence from actions
    sequence = []
    for action in template.actions:
        # Parse payload template
        action_payload = json.loads(action.payload_template) if action.payload_template else {}
        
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

        # ---------------------------------------------------------
        # 3. Send to Ops Transaction Engine
        # ---------------------------------------------------------

        # ---------------------------------------------------------
        # 3. Send to Ops Transaction Engine
        # ---------------------------------------------------------
        # Try Console Device Settings first, fallback to site_config
        settings = frappe.get_single("Console Device Settings")
        
        # Get values with proper fallback handling (handle both None and empty strings)
        ops_site_url = settings.ops_site_url or frappe.get_site_config().get("ops_site_url")
        
        # For API credentials, ensure we handle both None and empty string
        ops_api_key = settings.get_password("ops_api_key")
        if not ops_api_key:
            ops_api_key = frappe.get_site_config().get("ops_api_key")
        
        ops_api_secret = settings.get_password("ops_api_secret")
        if not ops_api_secret:
            ops_api_secret = frappe.get_site_config().get("ops_api_secret")
        
        if not ops_site_url:
            return {"status": "Error", "message": "Ops Site URL not configured"}
        
        if not ops_api_key or not ops_api_secret:
            return {"status": "Error", "message": "Ops integration not configured (API Key/Secret missing)"}
        
        try:
            response = requests.post(
                f"{ops_site_url}/api/method/shree_polymer_ops.api.process_transaction",
                headers={
                    "Authorization": f"token {ops_api_key}:{ops_api_secret}",
                    "Content-Type": "application/json"
                },
                json={"payload": json.dumps(transaction_payload, default=str)},
                timeout=30 # Shorter timeout for floor responsiveness
            )
            
            # Handle non-200 responses (ERP Errors or Warnings)
            if response.status_code != 200:
                try:
                    error_data = response.json()
                    
                    # RESILIENCE: Check if transaction actually succeeded despite non-200 
                    # (e.g., ERPNext backdated warnings can trigger non-200 in some envs)
                    if isinstance(error_data, dict) and error_data.get("message", {}).get("status") == "success":
                        result = error_data
                        normalized_status = "Success"
                        detailed_error = None
                    else:
                        detailed_error = error_data.get("_server_messages", "")
                        if not detailed_error:
                            detailed_error = error_data.get("exception", str(response.text))
                        
                        result = {"message": {"status": "Failed", "message": f"ERP Error: {detailed_error}"}}
                        normalized_status = "Failed"
                except:
                    detailed_error = response.text
                    result = {"message": {"status": "Failed", "message": f"ERP Error: {detailed_error}"}}
                    normalized_status = "Failed"
            else:
                result = response.json()
                # Normalize status (Capitalize like 'Success', 'Failed')
                normalized_status = (result.get("message", {}).get("status") or "Success").title()
                detailed_error = None

        except (requests.exceptions.ConnectionError, requests.exceptions.Timeout) as net_err:
            # OFFICE SITE IS OFFLINE
            # System remains functional: Log as 'Pending' for background retry
            normalized_status = "Pending"
            result = {"message": {"status": "Pending", "message": "ERP site unreachable. Transaction queued for sync."}}
            detailed_error = str(net_err)
            frappe.log_error(title="Console Sync Offline", message=detailed_error)

        except Exception as e:
            normalized_status = "Failed"
            detailed_error = str(e)
            result = {"message": {"status": "Failed", "message": detailed_error}}
            frappe.log_error(title="Console Submission Error", message=detailed_error)

        # Capture remote references and metadata from Ops response
        msg = result.get("message", {})
        remote_log_name = msg.get("log_name")
        remote_results = msg.get("results", {})
        remote_warnings = msg.get("warnings", [])
        remote_sync_error = msg.get("sync_error")
        
        # Determine remote reference from results if not explicitly provided
        remote_ref_doctype = msg.get("reference_doctype")
        remote_ref_name = msg.get("reference_name")
        
        if not remote_ref_name and remote_results:
            # Fallback: Extract from last successful step (e.g., Stock Entry or Job Card)
            for step_key in reversed(list(remote_results.keys())):
                step_val = remote_results[step_key]
                if isinstance(step_val, dict) and step_val.get("name"):
                    remote_ref_doctype = step_val.get("doctype")
                    remote_ref_name = step_val.get("name")
                    break

        # Log transaction (Success, Failed, or Pending)
        log_transaction(
            process_type=process_code,
            reference_id=reference_id,
            status=normalized_status,
            site_url=ops_site_url,
            request_payload=transaction_payload,
            response_payload=result,
            remote_log_name=remote_log_name,
            remote_reference_doctype=remote_ref_doctype,
            remote_reference_name=remote_ref_name,
            submission_mode="Direct",
            detailed_error=detailed_error or remote_sync_error
        )
        
        # PROACTIVE SYNC: Update local cache immediately if balance info is available
        # This now triggers even on "Failed" status if partial results exist
        impacted_balances = msg.get("impacted_balances", [])
        if impacted_balances:
            try:
                from shree_polymer_console.shree_polymer_console.stock_sync import update_cache_from_balances
                update_cache_from_balances(impacted_balances, trigger_type="Proactive", bundles=msg.get("impacted_bundles"))
            except Exception as sync_e:
                frappe.log_error(title="Proactive Sync Failed", message=str(sync_e))

        # Build final response for frontend
        return {
            "status": normalized_status,
            "message": result.get("message", {}).get("message") or msg.get("message") or ("Process submitted successfully" if normalized_status == "Success" else "Process failed"),
            "log_name": remote_log_name,
            "reference_doctype": remote_ref_doctype,
            "reference_name": remote_ref_name,
            "results": remote_results,
            "warnings": remote_warnings
        }
            
    except Exception as e:
        error_msg = f"Error in submit_process: {str(e)}"
        frappe.log_error(title="Console Process Error", message=error_msg)
        return {"status": "Error", "message": error_msg}


def log_transaction(process_type, reference_id, status, site_url=None, request_payload=None, response_payload=None, error_message=None, remote_log_name=None, remote_reference_doctype=None, remote_reference_name=None, submission_mode="Direct", detailed_error=None, remote_error_log=None):
    """Creates a Console Transaction Log entry."""
    try:
        from frappe.utils import now
        log = frappe.get_doc({
            "doctype": "Console Transaction Log",
            "process_type": process_type,
            "reference_id": reference_id,
            "status": status,
            "site_url": site_url,
            "submission_time": now(),
            "submitted_by": frappe.session.user,
            "request_payload": frappe.as_json(request_payload) if request_payload else None,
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
    Scheduled in hooks.py
    """
    import requests
    import json
    
    pending_logs = frappe.get_all(
        "Console Transaction Log",
        filters={"status": "Pending"},
        fields=["name", "request_payload", "site_url", "reference_id"]
    )
    
    if not pending_logs:
        return
        
    settings = frappe.get_single("Console Device Settings")
    ops_api_key = settings.get_password("ops_api_key")
    ops_api_secret = settings.get_password("ops_api_secret")
    
    if not ops_api_key or not ops_api_secret:
        return

    for log_data in pending_logs:
        try:
            log = frappe.get_doc("Console Transaction Log", log_data.name)
            response = requests.post(
                f"{log.site_url}/api/method/shree_polymer_ops.api.process_transaction",
                headers={
                    "Authorization": f"token {ops_api_key}:{ops_api_secret}",
                    "Content-Type": "application/json"
                },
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
    """
    import requests
    import json

    log = frappe.get_doc("Console Transaction Log", log_name)
    
    settings = frappe.get_single("Console Device Settings")
    ops_api_key = settings.get_password("ops_api_key")
    ops_api_secret = settings.get_password("ops_api_secret")
    
    if not ops_api_key or not ops_api_secret:
        frappe.throw("Ops API credentials not configured in Console Device Settings")

    try:
        response = requests.post(
            f"{log.site_url}/api/method/shree_polymer_ops.api.process_transaction",
            headers={
                "Authorization": f"token {ops_api_key}:{ops_api_secret}",
                "Content-Type": "application/json"
            },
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
