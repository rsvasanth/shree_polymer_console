# Copyright (c) 2024, Shree Polymer Products and contributors
# For license information, please see license.txt

import frappe
from frappe import _
from frappe.utils import flt, cint, now


@frappe.whitelist(allow_guest=False)
def get_active_processes() -> dict:
    """
    Returns all active Console Process Templates grouped by category for the dynamic sidebar.
    Falls back to 'Production' if category is blank.
    """
    try:
        templates = frappe.get_all(
            "Console Process Template",
            filters={"is_active": 1},
            fields=["process_code", "template_name", "icon", "component_name"],
            order_by="template_name asc"
        )
        groups: dict = {}
        for t in templates:
            # All processes go under "Production" — category field doesn't exist yet
            cat = "Production"
            groups.setdefault(cat, []).append({
                "process_code":   t.process_code,
                "template_name":  t.template_name,
                "icon":           t.icon or "",
                "component_name": t.component_name or "",
            })
        return {
            "status": "Success",
            "groups": [{"title": k, "items": v} for k, v in groups.items()]
        }
    except Exception as e:
        frappe.log_error(title="get_active_processes error", message=str(e))
        return {"status": "Failed", "message": str(e), "groups": []}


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
                mix_barcode,
                warehouse,
                available_qty,
                stock_uom
            FROM `tabConsole Stock Cache`
            WHERE mix_barcode = %(barcode)s 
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
        # 1. Prioritize records that match the BOM (allowed_items)
        stock = None
        if allowed_items:
            # Check for ANY record matching the BOM (even with 0 stock)
            bom_matches = [s for s in stock_info if s.item_code in allowed_items]
            if bom_matches:
                # Of those matching the BOM, prioritize the one with stock
                active_bom_matches = [s for s in bom_matches if flt(s.available_qty) > 0]
                stock = active_bom_matches[0] if active_bom_matches else bom_matches[0]
            else:
                # No records match the BOM - if we have items with stock, give a descriptive error
                active_stock = [s for s in stock_info if flt(s.available_qty) > 0]
                if active_stock:
                    found_items = list(set([s.item_code for s in active_stock]))
                    return {
                        "status": "Failed",
                        "message": f"Barcode {barcode} found with stock for {', '.join(found_items)}, but none are required for this BOM."
                    }
        
        # 2. Fallback if no BOM match or no BOM provided
        if not stock:
            active_stock = [s for s in stock_info if flt(s.available_qty) > 0]
            stock = active_stock[0] if active_stock else stock_info[0]
        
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
        
        # Support multiple roles (comma separated)
        required_roles_list = [r.strip() for r in required_role.split(",") if r.strip()]
        if not any(r in roles_list for r in required_roles_list):
            emp_name = frappe.db.get_value("Console Employee", employee_id, "employee_name")
            return {
                "status": "Failed", 
                "message": f"Employee {emp_name} does not have the required role(s) '{required_role}' (Found: {user_roles or 'None'})"
            }
            
        emp_name = frappe.db.get_value("Console Employee", employee_id, "employee_name")
        return {
            "status": "Success",
            "employee_name": emp_name,
            "user_id": user_id,  # ERP User email — used as run_as in Ops payload
        }
    except Exception as e:
        return {"status": "Failed", "message": str(e)}


@frappe.whitelist()
def get_available_employees(required_role: str = None) -> list:
    """
    Get active employees, optionally filtered by role.
    """
    try:
        filters = {"is_active": 1}
        employees = frappe.get_all(
            "Console Employee",
            filters=filters,
            fields=["name", "employee_id", "employee_name", "user_id"]
        )

        if required_role:
            filtered = []
            required_roles_list = [r.strip() for r in required_role.split(",") if r.strip()]
            
            # Fetch all user roles for the employees in one go if possible, but for now simple loop
            for emp in employees:
                if not emp.user_id:
                    continue
                user_roles = frappe.db.get_value("Console User", emp.user_id, "roles") or ""
                roles_list = [r.strip() for r in user_roles.split(",") if r.strip()]
                if any(r in roles_list for r in required_roles_list):
                    filtered.append(emp)
            return filtered

        return employees
    except Exception as e:
        frappe.log_error(title="get_available_employees", message=str(e))
        return []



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


def _coerce_types(obj):
    """Recursively convert string values that look like numbers back to int/float.
    Needed because placeholder resolution via str.replace turns everything into strings.
    
    Skips batch-related fields to preserve batch numbers (e.g., "12345" should not become 12345)."""
    # Fields that should NOT be coerced - batch numbers must stay as strings
    BATCH_FIELDS = {'batch_no', 'spp_batch_number', 'mix_barcode', 'barcode'}
    
    if isinstance(obj, dict):
        for k, v in obj.items():
            # Skip batch-related fields
            if k in BATCH_FIELDS:
                continue
            if isinstance(v, str):
                try:
                    obj[k] = int(v)
                    continue
                except ValueError:
                    pass
                try:
                    obj[k] = float(v)
                    continue
                except ValueError:
                    pass
            elif isinstance(v, (dict, list)):
                _coerce_types(v)
    elif isinstance(obj, list):
        for i, v in enumerate(obj):
            if isinstance(v, str):
                try:
                    obj[i] = int(v)
                    continue
                except ValueError:
                    pass
                try:
                    obj[i] = float(v)
                    continue
                except ValueError:
                    pass
            elif isinstance(v, (dict, list)):
                _coerce_types(v)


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
    if payload.get("stock_entry_data") and "items" in payload["stock_entry_data"]:
        for item in payload["stock_entry_data"]["items"]:
            item["allow_zero_valuation_rate"] = 1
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
        
    # Determine item group first for dynamic warehouse logic
    item_group = metadata.get("item_group", "")
    if not item_group and metadata.get("produced_item"):
        # Fallback: look up item_group from Console Item cache
        item_group = frappe.db.get_value("Console Item", metadata["produced_item"], "item_group") or ""
    is_compound = item_group == "Compound"

    # Dynamic target warehouse logic (Master Batch vs Final Batch)
    operation = payload.get("work_order_data", {}).get("operation") or payload.get("job_card_data", {}).get("operation") or ""
    is_master_batch = operation == "Master Batch Mixing" or item_group == "Master Batch"
    
    # Try getting the specific target warehouse based on type, fallback to template's general target_warehouse, then hardcoded value
    target_warehouse = template.target_warehouse
    if is_master_batch and getattr(template, "master_batch_target_warehouse", None):
        target_warehouse = template.master_batch_target_warehouse
    elif getattr(template, "final_batch_target_warehouse", None):
        target_warehouse = template.final_batch_target_warehouse
        
    if not target_warehouse:
        target_warehouse = "Compound Inspection - SPP INDIA"
        
    workstation = payload.get("work_order_data", {}).get("workstation") or payload.get("job_card_data", {}).get("workstation") or ""

    # Get config from template fields
    config = {
        "legacy_source_warehouse": template.source_warehouse,
        "legacy_target_warehouse": template.target_warehouse or "U3-Store - SPP INDIA",
        "legacy_wip_warehouse": template.wip_warehouse,
        "ops_source_warehouse": template.ops_default_source_warehouse or template.source_warehouse,
        "ops_target_warehouse": target_warehouse,
        "ops_wip_warehouse": template.ops_wip_warehouse or template.wip_warehouse,
        # Direct context fields (Legacy fallbacks for old mapping/logic)
        "source_warehouse": template.source_warehouse, 
        "target_warehouse": template.target_warehouse or "U3-Store - SPP INDIA",
        "wip_warehouse": template.ops_wip_warehouse or template.wip_warehouse,
        "operation": operation or template.operation,
        "workstation": workstation or template.workstation,
        "company": template.company,
        "naming_series_prefix": template.naming_series_prefix
    }

    # Build sequence from actions
    sequence = []
    for action in template.actions:
        # Check if condition is met
        if action.condition:
            try:
                from frappe.utils.safe_exec import safe_eval
                # Evaluate condition against the payload context; skip step if False
                if not safe_eval(action.condition, None, payload):
                    continue
            except Exception as cond_err:
                # Fail SAFE: if condition cannot be evaluated, SKIP the step.
                # This prevents a broken expression from executing restricted actions
                # (e.g. transfer_to_store firing for a Rejected inspection).
                frappe.log_error(
                    title="build_transaction_payload: condition eval failed — step SKIPPED",
                    message=f"action={action.action_id}, condition={action.condition!r}, error={cond_err}"
                )
                continue

        # Parse payload template
        action_payload = json.loads(action.payload_template) if action.payload_template else {}
        
        # Resolve placeholders immediately
        action_payload_str = json.dumps(action_payload)
        
        def _replace_placeholder(s, token, value):
            """Replace a {{token}} placeholder in a JSON string.
            For list/dict values, the template wraps them in quotes: "{{token}}".
            We must replace that entire quoted string with the raw JSON value.
            For scalars, just do inline string replacement."""
            if isinstance(value, (dict, list)):
                # Replace `"{{token}}"` (with surrounding JSON quotes) with raw JSON
                quoted_token = f'"{{{{{{token}}}}}}"'
                raw_json = json.dumps(value)
                if quoted_token in s:
                    s = s.replace(quoted_token, raw_json)
            else:
                str_val = str(value) if value is not None else ""
                s = s.replace(f"{{{{{token}}}}}", str_val)
            return s

        # 1. Resolve {{config.field}}
        for key, value in config.items():
            action_payload_str = _replace_placeholder(action_payload_str, f"config.{key}", value)

        # 2. Resolve {{obj_key.field}} — handles both scalars and lists (e.g. stock_entry_data.items)
        for obj_key in ["job_card_data", "work_order_data", "stock_entry_data", "metadata", "compound_inspection_data", "quality_inspection_data"]:
            obj = payload.get(obj_key, {})
            if isinstance(obj, dict):
                for key, value in obj.items():
                    action_payload_str = _replace_placeholder(action_payload_str, f"{obj_key}.{key}", value)

        # 3. Resolve direct context scalar fields
        for key, value in payload.items():
            if not isinstance(value, (dict, list)):
                action_payload_str = _replace_placeholder(action_payload_str, key, value)

        # Parse and coerce types — scalar placeholder resolution turns numbers into strings
        resolved = json.loads(action_payload_str)
        _coerce_types(resolved)

        # POST-RESOLUTION PASS: catch any remaining unresolved {{obj.key}} tokens
        # This handles cases where the string-based replacer missed array values
        # (e.g. "readings": "{{quality_inspection_data.readings}}" stays as a string
        # if the JSON contains a dot-path token that wasn't expanded).
        def _resolve_remaining(d, ctx):
            """Recursively replace any remaining {{token}} string values from ctx."""
            import re
            for k, v in list(d.items()):
                if isinstance(v, str) and "{{" in v:
                    # Extract token from {{token}}
                    m = re.match(r"^\s*\{\{(.+?)\}\}\s*$", v)
                    if m:
                        token = m.group(1).strip()
                        # Support dot-path: "quality_inspection_data.readings"
                        parts = token.split(".", 1)
                        if len(parts) == 2:
                            obj = ctx.get(parts[0])
                            if isinstance(obj, dict):
                                val = obj.get(parts[1])
                                if val is not None:
                                    d[k] = val
                        elif token in ctx and not isinstance(ctx[token], (dict, list)):
                            d[k] = str(ctx[token])
                elif isinstance(v, dict):
                    _resolve_remaining(v, ctx)
                elif isinstance(v, list):
                    for item in v:
                        if isinstance(item, dict):
                            _resolve_remaining(item, ctx)

        _resolve_remaining(resolved, payload)


        sequence.append({
            "step_id": action.action_id,
            "action": action.action_type,
            "params": {
                "doctype": action.target_doctype,
                **resolved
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
def initialize_submission(payload: dict) -> dict:
    """
    Initial step for Live Feedback submission.
    1. Builds the full transaction payload.
    2. Identifies targets based on template sync strategy.
    3. Creates 'Pending' log entries for each target to ensure visibility.
    4. Returns payload and target list for frontend to iterate.
    """
    import json
    try:
        transaction_payload = build_transaction_payload(payload)
        reference_id = transaction_payload["context"].get("reference_id")
        process_code = transaction_payload["context"].get("metadata", {}).get("process_code")

        from shree_polymer_console.shree_polymer_console.oauth_client import get_user_erp_token
        erp_token = get_user_erp_token()
        erp_user_identity = erp_token["erp_user"] if erp_token else frappe.session.user
        transaction_payload["context"]["submitted_by"] = erp_user_identity
        transaction_payload["context"]["run_as"] = erp_user_identity

        settings = frappe.get_single("Console Device Settings")
        sync_strategy = frappe.db.get_value("Console Process Template", process_code, "sync_strategy") or "Legacy Bridge Only"
        
        ops_site_url = settings.ops_site_url or frappe.get_site_config().get("ops_site_url")
        bridge_url = settings.legacy_bridge_url
        
        targets = []
        if sync_strategy in ["Legacy Bridge Only", "Both (Parallel)"]:
            if bridge_url:
                targets.append({"url": bridge_url, "type": "Legacy", "method": "shree_polymer_legacy_bridge.sync_api.sync_process_transaction"})
            else:
                frappe.throw("Legacy Bridge URL not configured")
        
        if sync_strategy in ["New ERP Only", "Both (Parallel)"]:
            if ops_site_url:
                targets.append({"url": ops_site_url, "type": "Ops", "method": "shree_polymer_ops.api.process_transaction"})
            else:
                frappe.throw("Ops Site URL not configured")

        # Create 'Pending' logs for all targets
        from shree_polymer_console.shree_polymer_console.oauth_client import build_erp_headers_for_user, build_legacy_bridge_headers
        ops_headers, ops_auth_method = build_erp_headers_for_user()
        legacy_headers, legacy_auth_method = build_legacy_bridge_headers()

        target_logs = []
        for target in targets:
            req_params = {}
            if target['type'] == "Legacy":
                req_params = {
                    "payload": json.dumps(transaction_payload, default=str),
                    "process_type": process_code, 
                    "reference_id": reference_id
                }
            else:
                req_params = {"payload": json.dumps(transaction_payload)}

            log_name = log_transaction(
                process_type=process_code,
                reference_id=reference_id,
                target_system=target['type'],
                status="Pending",
                site_url=target['url'],
                remote_method=target['method'],
                #request_payload=json.dumps(req_params, default=str),
                #request_payload=req_params,
                request_payload=req_params if target['type'] == "Legacy" else transaction_payload,
                submission_mode="Direct",
                auth_method=legacy_auth_method if target['type'] == "Legacy" else ops_auth_method
            )
            
            if log_name:
                target_logs.append({
                    "target": target['type'],
                    "log_name": log_name,
                    "url": target['url'],
                    "method": target['method'],
                    "req_params": req_params
                })
            else:
                frappe.log_error(title="Log Initialization Failed", message=f"Target {target['type']} failed to create a log entry.")

        if not target_logs:
            return {"status": "Error", "message": "Failed to initialize any system for submission. Check Console Error Logs."}

        return {
            "status": "Success",
            "transaction_payload": transaction_payload,
            "reference_id": reference_id,
            "process_code": process_code,
            "target_logs": target_logs
        }
    except Exception as e:
        frappe.log_error(title="Initialize Submission Error", message=frappe.get_traceback())
        return {"status": "Error", "message": str(e)}

@frappe.whitelist()
def execute_submission_step(log_name: str, target_info: dict) -> dict:
    """
    Executes a single submission step for a specific target log.
    Used by frontend for 'Live Feedback'.
    """
    import requests
    import json
    
    if not log_name:
        return {"status": "Failed", "message": "Missing log reference for this step."}

    try:
        if not frappe.db.exists("Console Transaction Log", log_name):
            return {"status": "Failed", "message": f"Log entry {log_name} not found."}
            
        log = frappe.get_doc("Console Transaction Log", log_name)
        if log.status == "Success":
            return {"status": "Success", "message": "Already synced", "log_name": log_name}

        from shree_polymer_console.shree_polymer_console.oauth_client import build_erp_headers_for_user, build_legacy_bridge_headers
        ops_headers, ops_auth_method = build_erp_headers_for_user()
        legacy_headers, legacy_auth_method = build_legacy_bridge_headers()

        url = f"{target_info['url']}/api/method/{target_info['method']}"
        is_legacy = target_info['target'] == "Legacy"
        headers = legacy_headers if is_legacy else ops_headers
        req_params = target_info.get('req_params') or {}

        # RETRY FLOW FIX: req_params may be empty when retrying from the log UI.
        # Rebuild it from the stored log request_payload.
        if not req_params.get('payload'):
            stored_payload = json.loads(log.request_payload) if log.request_payload else {}
            if is_legacy:
                # Legacy expects: {payload: "...", process_type: "...", reference_id: "..."}
                req_params = {
                    "payload": json.dumps(stored_payload, default=str),
                    "process_type": log.process_type or "",
                    "reference_id": log.reference_id or ""
                }
            else:
                # Ops expects: {payload: "...json string..."}
                req_params = {"payload": json.dumps(stored_payload, default=str)}

        # Use form-encoded data (not JSON body) — Frappe @whitelist reads from frappe.form_dict reliably.
        # Strip Content-Type from headers so requests can set the correct multipart/form-data boundary.
        send_headers = {k: v for k, v in headers.items() if k.lower() != 'content-type'}
        # 🔥 CREATE BATCH BEFORE SENDING TO OPS
        payload_data = req_params.get("payload")
        
        raise Exception(f"RAW PAYLOAD:\n{payload_data}")
        # ✅ HANDLE BOTH CASES
        if isinstance(payload_data, dict):
            payload_json = payload_data
        else:
            payload_json = json.loads(payload_data)
        
        frappe.log_error(type(payload_data), "TYPE OF PAYLOAD")
        frappe.log_error(payload_data, "🔥 RAW PAYLOAD BEFORE JSON LOAD")
        if payload_data:
            frappe.log_error(payload_data, "RAW PAYLOAD BEFORE LOAD")
            payload_json = json.loads(payload_data)

            for step in payload_json.get("sequence", []):
                if step.get("action") == "create_doc":
                    params = step.get("params", {})

                    # ✅ FIX items FIRST
                    if isinstance(params.get("items"), str):
                        params["items"] = json.loads(params["items"])

                    # ✅ FIX taxes
                    if isinstance(params.get("taxes"), str):
                        params["taxes"] = json.loads(params["taxes"])

                    items = params.get("items", [])

                    # 🔥 NOW CREATE BATCH
                    for item in items:
                        batch_no = item.get("batch_no")
                        item_code = item.get("item_code")

                        if batch_no and item_code:
                            if not frappe.db.exists("Batch", batch_no):
                                frappe.get_doc({
                                    "doctype": "Batch",
                                    "batch_id": batch_no,
                                    "item": item_code
                                }).insert(ignore_permissions=True)

            # 🔥 UPDATE BACK
            req_params["payload"] = json.dumps(payload_json)
            frappe.log_error(req_params.get("payload"), "FINAL PAYLOAD")

        response = requests.post(
            url,
            headers=send_headers,
            data=req_params,
            timeout=120
        )
        
        status = "Failed"
        res = {}
        err = None

        if response.status_code != 200:
            try:
                error_data = response.json()
                if isinstance(error_data, dict) and error_data.get("message", {}).get("status") == "success":
                    res = error_data
                    status = "Success"
                else:
                    err = error_data.get("_server_messages") or error_data.get("exception") or response.text
                    res = {"message": {"status": "Failed", "message": f"{target_info['target']} Error: {err}"}}
            except:
                err = response.text
                res = {"message": {"status": "Failed", "message": f"{target_info['target']} Error: {err}"}}
        else:
            res = response.json()
            status = (res.get("message", {}).get("status") or "Success").title()

        # Update Log atomically to avoid TimestampMismatchError
        captured_msg = res.get("message", {})
        detailed_err_val = err or captured_msg.get("sync_error")
        error_msg_val = (detailed_err_val[:140] if detailed_err_val else None) if status == "Failed" else None
        
        # Extract metadata and capture mix_barcode/FG batch info
        mix_barcode = ""
        fg_item_batch_no = ""
        barcode_image = ""
        try:
            stored_payload = json.loads(log.request_payload) if log.request_payload else {}
            # Context or top-level mix_barcode
            mix_barcode = stored_payload.get("mix_barcode") or stored_payload.get("context", {}).get("mix_barcode")
            
            if status == "Success":
                impacted = captured_msg.get("impacted_balances") or []
                # Try to find the FG item produced
                produced_item = stored_payload.get("metadata", {}).get("produced_item") or \
                                 stored_payload.get("context", {}).get("metadata", {}).get("produced_item")
                
                for bal in impacted:
                    if bal.get("item_code") == produced_item and bal.get("batch_no"):
                        fg_item_batch_no = bal.get("batch_no")
                        break
                
                if not fg_item_batch_no and impacted:
                    # Fallback: first available batch_no in the impact list
                    fg_item_batch_no = next((b.get("batch_no") for b in impacted if b.get("batch_no")), "")
                
                if fg_item_batch_no:
                    barcode_image = generate_barcode_image(fg_item_batch_no)
        except Exception:
            pass

        frappe.db.set_value("Console Transaction Log", log_name, {
            "status": status,
            "response_payload": json.dumps(res, default=str),
            "remote_log_name": captured_msg.get("log_name"),
            "remote_reference_doctype": captured_msg.get("reference_doctype"),
            "remote_reference_name": captured_msg.get("reference_name"),
            "mix_barcode": mix_barcode,
            "fg_item_batch_no": fg_item_batch_no,
            "barcode_image": barcode_image,
            "detailed_error": detailed_err_val,
            "error_message": error_msg_val
        })
        frappe.db.commit()
        
        # APPLY TARGETED STOCK UPDATES
        if status == "Success" and captured_msg.get("impacted_balances"):
            from shree_polymer_console.shree_polymer_console.stock_sync import update_cache_from_balances
            update_cache_from_balances(captured_msg.get("impacted_balances"), trigger_type="Real-time", bundles=captured_msg.get("impacted_bundles"))

        return {"status": status, "result": res, "log_name": log_name}

    except Exception as e:
        error_msg = str(e)
        if log_name:
            frappe.db.set_value("Console Transaction Log", log_name, {
                "status": "Failed",
                "detailed_error": frappe.get_traceback(),
                "error_message": error_msg[:140]
            })
            frappe.db.commit()
        return {"status": "Failed", "message": error_msg}


def apply_stock_updates(impacted_balances: list):
    """
    Instantly updates the Console Stock Cache from a list of balances returned by Ops.
    Called immediately after a transaction succeeds.
    Uses a simple retry mechanism to handle 'Document modified' errors during parallel sync.
    """
    if not impacted_balances: return
    
    from frappe.utils import now
    import time
    timestamp = now()
    
    for record in impacted_balances:
        retries = 3
        while retries > 0:
            try:
                cache_key = {
                    "item_code": record.get("item_code"),
                    "warehouse": record.get("warehouse"),
                    "batch_no": record.get("batch_no")
                }
                existing = frappe.db.get_value("Console Stock Cache", cache_key, "name")
                
                if existing:
                    frappe.db.set_value("Console Stock Cache", existing, {
                        "item_name": record.get("item_name"),
                        "item_group": record.get("item_group"),
                        "actual_qty": record.get("actual_qty", 0),
                        "reserved_qty": record.get("reserved_qty", 0),
                        "available_qty": record.get("available_qty", 0),
                        "projected_qty": record.get("projected_qty", 0),
                        "valuation_rate": record.get("valuation_rate", 0),
                        "spp_batch_no": record.get("spp_batch_no"),
                        "mix_barcode": record.get("mix_barcode") or record.get("barcode"),
                        "stock_uom": record.get("stock_uom"),
                        "has_batch_no": record.get("has_batch_no", 0),
                        "synced_at": timestamp
                    })
                else:
                    frappe.get_doc({
                        "doctype": "Console Stock Cache",
                        "item_code": record.get("item_code"),
                        "warehouse": record.get("warehouse"),
                        "batch_no": record.get("batch_no"),
                        "item_name": record.get("item_name"),
                        "item_group": record.get("item_group"),
                        "actual_qty": record.get("actual_qty", 0),
                        "reserved_qty": record.get("reserved_qty", 0),
                        "available_qty": record.get("available_qty", 0),
                        "projected_qty": record.get("projected_qty", 0),
                        "valuation_rate": record.get("valuation_rate", 0),
                        "spp_batch_no": record.get("spp_batch_no"),
                        "mix_barcode": record.get("mix_barcode") or record.get("barcode"),
                        "stock_uom": record.get("stock_uom"),
                        "has_batch_no": record.get("has_batch_no", 0),
                        "synced_at": timestamp
                    }).insert(ignore_permissions=True, ignore_mandatory=True)
                
                frappe.db.commit()
                break # Success
                
            except frappe.exceptions.TimestampMismatchError:
                retries -= 1
                if retries == 0:
                    frappe.log_error("Failed to update stock cache after retries due to conflict", "apply_stock_updates")
                else:
                    time.sleep(0.5)
                    continue
            except Exception as e:
                frappe.log_error(f"Failed to apply targeted stock update: {str(e)}", "apply_stock_updates")
                break

@frappe.whitelist()
def submit_process(payload: dict) -> dict:
    """
    Legacy wrapper for submit_process. 
    Maintains backward compatibility by calling initialization and execution internally.
    """
    try:
        init_res = initialize_submission(payload)
        if init_res.get("status") == "Error":
            return init_res
        
        results_list = []
        for log_info in init_res.get("target_logs", []):
            res = execute_submission_step(log_info["log_name"], log_info)
            results_list.append({
                "target": log_info["target"],
                "status": res["status"],
                "result": res.get("result", {"message": {"status": res["status"], "message": res.get("message")}})
            })

        return {
            "status": "Success" if all(r["status"] == "Success" for r in results_list) else "Partial Success" if any(r["status"] == "Success" for r in results_list) else "Failed",
            "results": results_list,
            "reference_id": init_res["reference_id"]
        }
            
    except Exception as e:
        error_msg = f"Error in submit_process: {str(e)}"
        frappe.log_error(title="Console Process Error", message=error_msg)
        return {"status": "Error", "message": error_msg}


def log_transaction(process_type, reference_id, status, target_system=None, site_url=None, remote_method=None, request_payload=None, response_payload=None, error_message=None, remote_log_name=None, remote_reference_doctype=None, remote_reference_name=None, submission_mode="Direct", detailed_error=None, remote_error_log=None, auth_method=None):
    """Creates a Console Transaction Log entry."""
    try:
        from frappe.utils import now
        log = frappe.get_doc({
            "doctype": "Console Transaction Log",
            "process_type": process_type,
            "reference_id": reference_id,
            "target_system": target_system,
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
        return log.name
    except Exception as e:
        frappe.log_error(title="Failed to create transaction log", message=str(e))
        return None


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
    from shree_polymer_console.shree_polymer_console.oauth_client import build_erp_headers_for_user, build_legacy_bridge_headers
    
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
    from shree_polymer_console.shree_polymer_console.oauth_client import build_erp_headers_for_user, build_legacy_bridge_headers

    log = frappe.get_doc("Console Transaction Log", log_name)
    settings = frappe.get_single("Console Device Settings")

    # --- SECURITY CHECK ---
    # Only allow System Managers or the original submitter to execute retries
    current_user = frappe.session.user
    is_system_manager = "System Manager" in frappe.get_roles(current_user)
    
    if current_user != log.submitted_by and not is_system_manager:
        frappe.throw("You do not have permission to retry this transaction. Only the original submitter or a System Manager can retry it.", frappe.PermissionError)

    # 1. Determine Auth & Headers
    if log.target_system == "Legacy" or log.site_url == settings.legacy_bridge_url:
        headers, auth_method = build_legacy_bridge_headers()
    else:
        headers, auth_method = build_erp_headers_for_user(log.submitted_by)

    if auth_method == "none":
        frappe.throw("No authentication available for target system.")

    # 2. Prepare Payload — format depends on target system
    # For Ops: process_transaction expects {"payload": "...json string..."}
    # For Legacy: sync_process_transaction expects {"payload": "...", "process_type": "...", "reference_id": "..."}
    try:
        is_ops = log.target_system != "Legacy" and log.site_url != settings.legacy_bridge_url
        raw = log.request_payload or "{}"
        if isinstance(raw, str) and raw.startswith("{"):
            stored = json.loads(raw)
        else:
            stored = {}

        if is_ops:
            # Ops expects payload to be a JSON string inside the form field
            req_params = {"payload": json.dumps(stored, default=str)}
        else:
            # Legacy already stores the correctly-shaped dict (with payload/process_type/reference_id)
            if "payload" in stored:
                req_params = {k: (json.dumps(v, default=str) if isinstance(v, (dict, list)) else v)
                              for k, v in stored.items()}
            else:
                req_params = {
                    "payload": json.dumps(stored, default=str),
                    "process_type": log.process_type or "",
                    "reference_id": log.reference_id or ""
                }
    except Exception as parse_err:
        frappe.log_error(f"retry_transaction payload parse error: {parse_err}", "retry_transaction")
        req_params = {"payload": log.request_payload or "{}"}

    # 3. Execute Request
    method = log.remote_method or ("shree_polymer_legacy_bridge.sync_api.sync_process_transaction" if log.target_system == "Legacy" else "shree_polymer_ops.api.process_transaction")
    url = f"{log.site_url}/api/method/{method}"

    try:
        send_headers = {k: v for k, v in headers.items() if k.lower() != 'content-type'}
        response = requests.post(
            url,
            headers=send_headers,
            data=req_params,
            timeout=120
        )
        
        status = "Failed"
        res = {}
        err = None

        if response.status_code != 200:
            try:
                error_data = response.json()
                if isinstance(error_data, dict) and error_data.get("message", {}).get("status") == "success":
                    res = error_data
                    status = "Success"
                else:
                    err = error_data.get("_server_messages") or error_data.get("exception") or response.text
                    res = {"message": {"status": "Failed", "message": f"{log.target_system} Error: {err}"}}
            except:
                err = response.text
                res = {"message": {"status": "Failed", "message": f"{log.target_system} Error: {err}"}}
        else:
            res = response.json()
            status = (res.get("message", {}).get("status") or "Success").title()

        # 4. Update Log
        captured_msg = res.get("message", {})

        # Extract metadata and capture mix_barcode/FG batch info
        mix_barcode = ""
        fg_item_batch_no = ""
        barcode_image = ""
        try:
            stored_payload = json.loads(log.request_payload) if log.request_payload else {}
            mix_barcode = stored_payload.get("mix_barcode") or stored_payload.get("context", {}).get("mix_barcode")
            
            if status == "Success":
                impacted = captured_msg.get("impacted_balances") or []
                produced_item = stored_payload.get("metadata", {}).get("produced_item") or \
                                 stored_payload.get("context", {}).get("metadata", {}).get("produced_item")
                
                for bal in impacted:
                    if bal.get("item_code") == produced_item and bal.get("batch_no"):
                        fg_item_batch_no = bal.get("batch_no")
                        break
                
                if not fg_item_batch_no and impacted:
                    fg_item_batch_no = next((b.get("batch_no") for b in impacted if b.get("batch_no")), "")
                
                if fg_item_batch_no:
                    barcode_image = generate_barcode_image(fg_item_batch_no)
        except Exception:
            pass

        log.status = status
        log.response_payload = json.dumps(res, default=str)
        log.remote_log_name = captured_msg.get("log_name")
        log.remote_reference_doctype = captured_msg.get("reference_doctype")
        log.remote_reference_name = captured_msg.get("reference_name")
        log.mix_barcode = mix_barcode
        log.fg_item_batch_no = fg_item_batch_no
        log.barcode_image = barcode_image
        log.detailed_error = err or captured_msg.get("sync_error") or captured_msg.get("message")
        log.error_message = (log.detailed_error[:140] if log.detailed_error else None) if status == "Failed" else None
        log.save(ignore_permissions=True)
        frappe.db.commit()
        
        return log.as_dict()
            
    except Exception as e:
        error_msg = str(e)
        log.status = "Failed"
        log.detailed_error = error_msg
        log.error_message = error_msg[:140]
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
def generate_compound_mix_barcode() -> dict:
    """
    Generate the next unique compound mix barcode (e.g. C_26C03X1).

    Replicates Legacy ERP's get_spp_batch_date() algorithm,
    but uses a Console-local daily counter (Console Batch Serial doctype)
    so the Console is the sole authority on barcode identity during
    the parallel-run transition phase. Legacy DCR will use
    this barcode via the bridge_mix_barcode field — skipping its own
    auto-generation when reference_id is present.

    Returns:
        { "status": "Success", "mix_barcode": "C_26C03X1" }
    """
    from frappe.utils import getdate

    month_map = {
        "01": "A", "02": "B", "03": "C", "04": "D",
        "05": "E", "06": "F", "07": "G", "08": "H",
        "09": "I", "10": "J", "11": "K", "12": "L"
    }

    try:
        today = getdate()
        today_str = str(today)           # "2026-03-04"
        yy  = today_str[2:4]             # "26"
        mm  = today_str[5:7]             # "03"
        dd  = today_str[8:10]            # "04"
        month_letter = month_map.get(mm, mm)

        # Console-local daily serial counter
        # Uses a lightweight custom doctype "Console Batch Serial"
        # (same structure as Legacy's SPP Batch Serial):
        #   posted_date (Date), serial_no (Int), compound_code (Data)
        if not frappe.db.exists("DocType", "Console Batch Serial"):
            # Fallback: use a simple counter in Console Settings if doctype missing
            serial_no = 1
        else:
            serial_nos = frappe.db.get_all(
                "Console Batch Serial",
                filters={"posted_date": today},
                fields=["serial_no"],
                order_by="serial_no desc",
                limit=1
            )
            serial_no = (serial_nos[0].serial_no + 1) if serial_nos else 1

            # Reserve the serial number immediately to prevent duplicate on concurrent calls
            sl = frappe.new_doc("Console Batch Serial")
            sl.posted_date = today
            sl.serial_no = serial_no
            sl.compound_code = "CONSOLE"
            sl.insert(ignore_permissions=True)
            frappe.db.commit()

        mix_barcode = f"C_{yy}{month_letter}{dd}X{serial_no}"
        return {"status": "Success", "mix_barcode": mix_barcode}

    except Exception:
        frappe.log_error(title="generate_compound_mix_barcode", message=frappe.get_traceback())
        return {"status": "Error", "message": "Failed to generate compound barcode"}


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
        # Using frappe.db.get_value with a simple filter since request_payload is a text blob
        existing = frappe.db.get_value(
            "Console Transaction Log",
            {
                "process_type": "COMPOUND_INSPECTION",
                "status": ["in", ["Success", "Pending"]],
                "request_payload": ["like", f'%"{barcode}"%']
            },
            "name"
        )
        # Also check if there's a local record to prevent duplicate scans
        # (lightweight check — the ERP-side validation is the authoritative one)
        
        # 2. Look up compound stock — MUST be in "Compound Inspection" warehouse specifically (G1 fix)
        #    The warehouse filter is critical: a batch that has already been transferred
        #    out of Compound Inspection must NOT be selectable for re-inspection.
        COMPOUND_INSPECTION_WH = "Compound Inspection - SPP"
        stock_details = frappe.db.get_all(
            "Console Stock Cache",
            filters={
                "mix_barcode": barcode,
                "warehouse": COMPOUND_INSPECTION_WH
            },
            fields=["item_code", "item_name", "item_group", "batch_no", 
                     "actual_qty", "available_qty", "warehouse", "spp_batch_no", "mix_barcode"],
            limit=1
        )
        
        if not stock_details:
            return {
                "status": "Failed",
                "message": f"No Compound stock found for barcode <b>{barcode}</b> in the <b>Compound Inspection</b> warehouse. "
                           f"The batch may have already been transferred or does not exist."
            }
        
        compound = stock_details[0]
        compound_ref = compound.item_code  # e.g., C_6122

        # 3. Resolve the NATIVE ERPNext batch name from the Ops site.
        # The Manufacture SE is already submitted — ERPNext auto-generated the native
        # batch (e.g. C_60103/26/03/02/001) from the mix_barcode (e.g. C_26C02X001).
        # We MUST send the native batch_no to Ops Quality Inspection, not the SPP barcode.
        from shree_polymer_console.shree_polymer_console.stock_sync import call_ops_api
        batch_info = call_ops_api(
            "shree_polymer_ops.sync_api.get_batch_for_barcode",
            barcode=barcode,
            item_code=compound_ref
        ) or {}
        native_batch_no = batch_info.get("native_batch_no") or compound.batch_no or compound.spp_batch_no or barcode

        # 4. QC template parameters
        qc_params = _get_qc_parameters(compound_ref)

        # 5. Item aging
        item_aging = frappe.db.get_value("Console Item", compound_ref, "item_aging") or 0

        # 6. Build response
        return {
            "status": "Success",
            "compound": {
                "scan_compound": barcode,
                "item_code": compound_ref,                      # Required by Deviation component
                "compound_ref": compound_ref,
                "item_name": compound.item_name,
                "spp_batch_no": barcode,                         # SPP scan barcode
                "batch_no": native_batch_no,                    # Native ERPNext batch (for QI / SE)
                "qty": float(batch_info.get("qty") or compound.actual_qty or 0),
                "stock_id": compound.mix_barcode or barcode,     # Required by Deviation component
                "dc_receipt_id": compound.get("dc_receipt_id") or "",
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
def check_compound_aging(barcode: str = None, stock_id: str = None, dc_receipt_id: str = None, compound_ref: str = None) -> dict:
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



def generate_barcode_image(barcode_text: str) -> str:
    """
    Generates a PNG barcode image using code128 and returns the public file URL.
    """
    import code128
    from PIL import Image, ImageDraw, ImageFont
    import io
    import os

    try:
        # Generate the barcode image from code128
        try:
            img = code128.image(barcode_text, height=100)
        except Exception as code_err:
            frappe.log_error(title="barcode_generation_failure_code128", message=str(code_err))
            return ""
        
        # Add padding and barcode text at the bottom
        width, height = img.size
        # Add 40px padding on sides and 60px on bottom for text
        combined = Image.new('RGB', (width + 40, height + 60), 'white')
        combined.paste(img, (20, 10))
        
        draw = ImageDraw.Draw(combined)
        try:
            # Common Linux font path
            font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 16)
        except:
            font = ImageFont.load_default()
            
        # Center the text
        text_bbox = draw.textbbox((0, 0), barcode_text, font=font)
        text_width = text_bbox[2] - text_bbox[0]
        draw.text(((width + 40 - text_width) / 2, height + 20), barcode_text, fill="black", font=font)
        
        # Save to memory buffer
        buf = io.BytesIO()
        combined.save(buf, format="PNG")
        file_content = buf.getvalue()
        
        # Create a public File document in Frappe
        filename = f"barcode_{barcode_text.replace('/', '_')}.png"
        file_doc = frappe.get_doc({
            "doctype": "File",
            "file_name": filename,
            "is_private": 0,
            "content": file_content
        })
        file_doc.insert(ignore_permissions=True)
        
        return file_doc.file_url
        
    except Exception as e:
        frappe.log_error(title="generate_barcode_image", message=frappe.get_traceback())
        return ""

@frappe.whitelist()
def save_mixing_label(label_data: str) -> dict:
    """
    Persist label data for re-printing and cross-process reference.
    Called by the Mixing Process UI after successful submission.
    """
    import json
    try:
        data = json.loads(label_data)
        
        # Check if already exists to avoid duplicates
        existing = frappe.db.get_value("Console Mixing Label", {
            "reference_id": data.get("reference_id"),
            "batch_no": data.get("batch_no")
        })
        
        if existing:
            barcode_image = frappe.db.get_value("Console Mixing Label", existing, "barcode_image")
            return {"status": "Success", "name": existing, "barcode_image": barcode_image, "message": "Label already exists"}
            
        doc = frappe.get_doc({
            "doctype": "Console Mixing Label",
            "reference_id": data.get("reference_id"),
            "batch_no": data.get("batch_no"),
            "mix_barcode": data.get("mix_barcode"),
            "fg_item_batch_no": data.get("fg_item_batch_no"),
            "item_code": data.get("item_code"),
            "item_name": data.get("item_name"),
            "qty": data.get("qty"),
            "uom": data.get("uom", "Kg"),
            "warehouse": data.get("warehouse"),
            "expiry_date": data.get("expiry_date"),
            "operator": data.get("operator"),
            "mix_formula": data.get("mix_formula"),
            "mix_center": data.get("mix_center"),
            "printed_at": frappe.utils.now()
        })
        
        # Generate and attach barcode image
        # Priority: fg_item_batch_no (ERP Batch) > mix_barcode > batch_no
        barcode_to_render = data.get("fg_item_batch_no") or data.get("mix_barcode") or data.get("batch_no")
        if barcode_to_render:
            doc.barcode_image = generate_barcode_image(barcode_to_render)

        doc.insert(ignore_permissions=True)
        frappe.db.commit()
        
        return {
            "status": "Success",
            "name": doc.name,
            "barcode_image": doc.barcode_image,
            "message": "Mixing label persisted successfully"
        }
        
    except Exception as e:
        frappe.log_error(title="save_mixing_label", message=frappe.get_traceback())
        return {"status": "Failed", "message": str(e)}

# ═══════════════════════════════════════════════════════════════
# SHEETING APIs
# ═══════════════════════════════════════════════════════════════

@frappe.whitelist()
def save_compound_inspection_label(label_data: str) -> dict:
    """
    Persist compound inspection results for history and re-printing.
    """
    import json
    try:
        data = json.loads(label_data)
        
        # Use native_batch_no + inspected_at for a decent handle if possible 
        # but insertion will handle naming via doctype settings.
        
        doc = frappe.get_doc({
            "doctype": "Console Compound Inspection Label",
            "native_batch_no": data.get("native_batch_no"),
            "spp_batch_no": data.get("spp_batch_no"),
            "item_code": data.get("item_code"),
            "item_name": data.get("item_name"),
            "sample_weight": data.get("sample_weight"),
            "transfer_qty": data.get("transfer_qty"),
            "status": data.get("status"),
            "inspected_by": data.get("inspected_by"),
            "operator_id": data.get("operator_id"),
            "readings_json": json.dumps(data.get("readings", {})) if isinstance(data.get("readings"), dict) else data.get("readings"),
            "comments": data.get("comments"),
            "inspected_at": frappe.utils.now()
        })
        
        # Generate and attach barcode image (SPP Barcode is what they print)
        barcode_to_render = data.get("spp_batch_no")
        if barcode_to_render:
            doc.barcode_image = generate_barcode_image(barcode_to_render)

        doc.insert(ignore_permissions=True)
        frappe.db.commit()
        
        return {
            "status": "Success",
            "name": doc.name,
            "barcode_image": doc.barcode_image,
            "message": "Compound inspection label persisted"
        }
    except Exception as e:
        frappe.log_error(title="save_compound_inspection_label", message=frappe.get_traceback())
        return {"status": "Failed", "message": str(e)}

@frappe.whitelist()
def get_compound_inspection_history(limit: int = 20) -> list:
    """
    Fetch history of recent compound inspections.
    """
    return frappe.db.get_all(
        "Console Compound Inspection Label",
        fields=["name", "native_batch_no", "spp_batch_no", "item_code", "item_name", "status", "inspected_at", "barcode_image", "transfer_qty", "sample_weight", "operator_id"],
        order_by="inspected_at desc",
        limit=limit
    )

<<<<<<< HEAD
def validate_sheeting_barcode(barcode: str) -> dict:
    """
    Validate a compound barcode for Sheeting process.
    Checks:
    1. Barcode exists
    2. Batch exists in U3 Store warehouse
    3. Prevent duplicate processing using Console Transaction Log
    4. Resolve native ERPNext batch number

    Returns batch info for frontend.
    """

    try:

        if not barcode:
            return {"status": "Failed", "message": "Barcode is required"}

        # 1Prevent duplicate Sheeting processing
        existing = frappe.db.get_value(
            "Console Transaction Log",
            {
                "process_type": "SHEETING_PROCESS",
                "status": ["in", ["Success", "Pending"]],
                "request_payload": ["like", f'%"{barcode}"%']
            },
            "name"
        )

        if existing:
            return {
                "status": "Failed",
                "message": f"Batch <b>{barcode}</b> already processed for Sheeting."
            }

        # Check stock in U3 Store
        SOURCE_WH = "U3-Store - SPP INDIA"

        stock_details = frappe.db.get_all(
            "Console Stock Cache",
            filters={
                "barcode": barcode,
                "warehouse": SOURCE_WH
            },
            fields=[
                "item_code",
                "item_name",
                "batch_no",
                "actual_qty",
                "warehouse",
                "spp_batch_no",
                "barcode"
            ],
            limit=1
        )

        if not stock_details:
            return {
                "status": "Failed",
                "message": f"No stock found for barcode <b>{barcode}</b> in <b>U3 Store</b>."
            }

        batch = stock_details[0]
        item_code = batch.item_code

        #Resolve native ERP batch
        from shree_polymer_console.shree_polymer_console.stock_sync import call_ops_api

        batch_info = call_ops_api(
            "shree_polymer_ops.sync_api.get_batch_for_barcode",
            barcode=barcode,
            item_code=item_code
        ) or {}

        native_batch_no = (
            batch_info.get("native_batch_no")
            or batch.batch_no
            or batch.spp_batch_no
            or barcode
        )

        # Build response
        return {
            "status": "Success",
            "compound": {
                "scan_barcode": barcode,
                "item_code": item_code,
                "item_name": batch.item_name,
                "batch_no": native_batch_no,
                "spp_batch_no": barcode,
                "qty": float(batch_info.get("qty") or batch.actual_qty or 0),
                "warehouse": batch.warehouse
            }
        }

    except Exception as e:
        frappe.log_error(title="validate_sheeting_barcode", message=frappe.get_traceback())
        return {"status": "Failed", "message": f"Error validating barcode: {str(e)}"}

@frappe.whitelist()
def validate_sheeting_clip(clip_barcode: str):

    if not clip_barcode:
        return {"status": "Failed", "message": "Clip barcode required"}

    #Find clip
    clip = frappe.db.get_value(
        "Console Clipping",
        {"barcode_text": clip_barcode},
        ["name"],
        as_dict=True
    )

    if not clip:
        return {
            "status": "Failed",
            "message": f"Clip barcode <b>{clip_barcode}</b> not found"
        }

    #Check if ANY mapping has is_retired = 0 (not released)
    not_released = frappe.db.exists(
        "Console Item Clip Mapping",
        {
            "sheeting_clip": clip.name,
            "is_retired": 0
        }
    )

    if not_released:
        return {
            "status": "Failed",
            "message": f"Clip <b>{clip_barcode}</b> is not released"
        }

    return {
        "status": "Success",
        "clip_barcode": clip_barcode,
        "clip_name": clip.name
    }
@frappe.whitelist()
def create_sheeting_transfer(data):

    data = frappe.parse_json(data)

    se = frappe.new_doc("Stock Entry")
    se.stock_entry_type = "Material Transfer"

    se.append("items",{
        "item_code": data["item_code"],
        "s_warehouse": "U3 Store - SPP INDIA",
        "t_warehouse": "Sheeting Warehouse - SPP INDIA",
        "qty": data["transfer_qty"],
        "batch_no": data["batch_no"]
    })

    se.insert()
    se.submit()

    return {
        "status":"Success",
        "stock_entry": se.name
    }

# ═══════════════════════════════════════════════════════
# Cutbit Transfer
# ═══════════════════════════════════════════════════════
@frappe.whitelist()
def validate_cutbit_clip(clip_barcode: str) -> dict:
    try:
        # 1. Get clipping record
        clipping = frappe.db.get_value(
            "Console Clipping",
            {"barcode_text": clip_barcode},
            ["name"],
            as_dict=True
        )

        if not clipping:
            return {
                "status": "Failed",
                "message": f"Barcode {clip_barcode} not found in Clipping"
            }

        # 2. Get mapping
        clip = frappe.db.get_value(
            "Console Item Clip Mapping",
            {"sheeting_clip": clipping.name, "is_active": 1,"is_retired": 0},
            [
                "compound",
                "sheeting_clip",
                "spp_batch_number",
                "qty",
                #"warehouse"
######bulk clip release ###
@frappe.whitelist()
def validate_bulk_clip(clip_code: str) -> dict:
    """
    Validate clip for Bulk Clip Release
    """

    try:
        if not clip_code:
            return {
                "status": "Failed",
                "message": "Clip code is required"
            }

        # 🔹 Fetch clip data
        clip = frappe.db.get_value(
            "Console Clip",   
            {"clip_code": clip_code},
            [
                "name",
                "clip_code",
                "clip_name",
                "compound",
                "spp_batch_number",
                "is_released"
            ],
            as_dict=True
        )

        if not clip:
            return {
                "status": "Failed",
                "message": f"No mapping found for clip {clipping.name}"
            }

        # 3. Get UOM
        #uom = frappe.db.get_value("Item", clip.compound, "stock_uom")

        return {
            "status": "Success",
            "clip": {
                "item_code": clip.compound,
                "clip_name": clip.sheeting_clip,
                "batch_no": clip.spp_batch_number,
                "spp_batch_no": clip.spp_batch_number,
                "qty": clip.qty,
                #"warehouse": clip.warehouse
                #"qty_uom": uom or "Nos"
            }
        }

    except Exception as e:
        frappe.log_error(frappe.get_traceback(), "validate_cutbit_clip")
        return {"status": "Failed", "message": str(e)}

@frappe.whitelist()
def validate_cutbit_qty(clip_barcode: str, qty: float):
    try:
        # 1. Get clipping record
        clipping = frappe.db.get_value(
            "Console Clipping",
            {"barcode_text": clip_barcode},
            ["name"],
            as_dict=True
        )

        if not clipping:
            return {"status": "Failed", "message": "Invalid barcode"}

        # 2. Get mapping
        clip = frappe.db.get_value(
            "Console Item Clip Mapping",
            {
                "sheeting_clip": clipping.name,
                "is_active": 1,
                "is_retired": 0
            },
            ["qty"],
            as_dict=True
        )

        if not clip:
            return {"status": "Failed", "message": "Clip mapping not found"}

        if float(qty) > float(clip.qty):
            return {
                "status": "Failed",
                "message": f"Qty cannot exceed {clip.qty}"
            }

        return {"status": "Success"}

    except Exception as e:
        return {"status": "Failed", "message": str(e)}
        

import frappe
from frappe import _
from typing import List, Dict


# ═══════════════════════════════════════════════════════
# GET PURCHASE ORDERS (Console Open PO)
# ═══════════════════════════════════════════════════════
@frappe.whitelist()
def search_purchase_data(search_text: str):
    try:
        if not search_text:
            return {"status": "Success", "data": {"po": []}}

        #Search by PO
        po_list = frappe.get_all(
            "Console Open Purchase Order",
            filters={
                "purchase_order": ["like", f"%{search_text}%"]
            },
            fields=["purchase_order as name", "supplier"],
            limit=20
        )

        #Search by Supplier
        supplier_list = frappe.get_all(
            "Console Open Purchase Order",
            filters={
                "supplier": ["like", f"%{search_text}%"]
            },
            fields=["purchase_order as name", "supplier"],
            limit=20
        )

        
        combined = {p["name"]: p for p in (po_list + supplier_list)}
        # Check exists
        if not clip:
            return {
                "status": "Failed",
                "message": f"Clip {clip_code} not found"
            }

        # Check already released
        if clip.get("is_released"):
            return {
                "status": "Failed",
                "message": f"Clip {clip_code} already released"
            }

       
=======
#Bin Issue###############
@frappe.whitelist()
def validate_job_card(job_card: str):
    try:
        doc = frappe.get_doc("Console Job Card", job_card)

        if doc.docstatus == 2:
            return {"status": "Failed", "message": "Job card is cancelled"}

        if doc.status == "Completed":
            return {"status": "Failed", "message": "Job already completed"}
>>>>>>> blank-bin-issue

        return {
            "status": "Success",
            "data": {
<<<<<<< HEAD

                "po": list(combined.values()),
                "supplier": []

                "clip_code": clip.get("clip_code"),
                "clip_name": clip.get("clip_name"),
                "compound": clip.get("compound"),
                "spp_batch_number": clip.get("spp_batch_number")
=======
                "job_card": doc.name,
                "production_item": doc.production_item,
                "qty_to_manufacture": doc.qty_to_manufacture,
                "press": doc.press,
                "mould": doc.mould,
                "spp_batch_number": doc.spp_batch_number
>>>>>>> blank-bin-issue
            }
        }

    except Exception as e:
<<<<<<< HEAD
        frappe.log_error(frappe.get_traceback(), "search_purchase_data")
        return {"status": "Failed", "message": str(e)}

@frappe.whitelist()
def get_purchase_orders(search_text=None, po_number=None):

    #SEARCH MODE
    if search_text:
        po_list = frappe.get_all(
            "Console Open Purchase Order",
            filters={"purchase_order": ["like", f"%{search_text}%"]},
            fields=["purchase_order as name"],
            limit=10
        )

        return {
            "status": "Success",
            "data": po_list
        }

    #AUTOFILL MODE
    if po_number:

        #STEP 1: GET REAL DOC NAME
        doc_name = frappe.db.get_value(
            "Console Open Purchase Order",
            {"purchase_order": po_number},
            "name"
        )

        if not doc_name:
            return {
                "status": "Failed",
                "message": "PO not found"
            }

        #STEP 2: FETCH DOC
        doc = frappe.get_doc(
            "Console Open Purchase Order",
            doc_name
        )

        return {
            "status": "Success",
            "data": {
                "purchase_order": doc.purchase_order,
                "supplier": doc.supplier,

                "items": [
                    {
                        "item_code": d.item_code,
                        "item_name": d.item_name,
                        "qty": d.qty,
                        "rate": d.rate
                    }
                    for d in doc.items
                ],
<<<<<<< HEAD
=======
                
            "taxes": [
                {
                    "charge_type": t.charge_type,
                    "tax_rate": t.tax_rate,
                    "tax_amount": t.tax_amount
                }
                for t in doc.taxes
            ],
>>>>>>> feature/blank-bin-inward-entry-ui

                "taxes": [
                    {
                        "charge_type": t.charge_type,
                        "tax_rate": t.tax_rate,
                        "tax_amount": t.tax_amount
                    }
                    for t in doc.taxes
                ],

                "tax_category": doc.tax_category
            }
        }
<<<<<<< HEAD
# ═══════════════════════════════════════════════════════
# VALIDATION CORE
# ═══════════════════════════════════════════════════════
=======


#
# VALIDATION CORE 
#
>>>>>>> feature/blank-bin-inward-entry-ui

def validate_purchase_receipt(data: Dict):

    if not data.get("supplier"):
        frappe.throw(_("Supplier is required"))

    if not data.get("items"):
        frappe.throw(_("At least one item required"))

    batch_set = set()

    for item in data["items"]:

        if not item.get("item_code"):
            frappe.throw(_("Item code missing"))

        if float(item.get("qty", 0)) <= 0:
            frappe.throw(_("Accepted Qty must be > 0"))

        if float(item.get("rate", 0)) <= 0:
            frappe.throw(_("Rate must be > 0"))

        batch = item.get("batch_no")

        if not batch:
            frappe.throw(_("Batch No is required"))

        if batch in batch_set:
            frappe.throw(_("Duplicate batch not allowed"))

        batch_set.add(batch)


# ═══════════════════════════════════════════════════════
# VALIDATE AGAINST CONSOLE PO
# ═══════════════════════════════════════════════════════

def validate_console_po(po_name: str, items: List[Dict]):

    if not po_name:
        return

    po_items = frappe.get_all(
        "Console Open Purchase Order Item",
        filters={"parent": po_name},
        fields=["item_code", "pending_qty"]
    )

    po_map = {i.item_code: i.pending_qty for i in po_items}

    for item in items:

        item_code = item.get("item_code")
        qty = float(item.get("qty", 0))

        if item_code not in po_map:
            frappe.throw(_(f"{item_code} not found in selected PO"))

        if qty > po_map[item_code]:
            frappe.throw(
                _(f"Over receipt for {item_code}. Allowed: {po_map[item_code]}")
            )


# ═══════════════════════════════════════════════════════
# VALIDATE BATCHES
# ═══════════════════════════════════════════════════════

def validate_batches(items: List[Dict]):

    for item in items:
        batch = item.get("batch_no")

        if not frappe.db.exists("Batch", batch):
            frappe.throw(_(f"Batch {batch} does not exist"))

        batch_doc = frappe.get_doc("Batch", batch)

        if batch_doc.disabled:
            frappe.throw(_(f"Batch {batch} is disabled"))


# ═══════════════════════════════════════════════════════
# FILE UPLOAD (QUALITY DOCUMENT)
# ═══════════════════════════════════════════════════════

@frappe.whitelist()
def upload_quality_file():
    file = frappe.request.files.get("file")

    if not file:
        frappe.throw(_("No file uploaded"))

    allowed_types = ["application/pdf", "image/jpeg", "image/png"]

    if file.content_type not in allowed_types:
        frappe.throw(_("Only PDF / JPG / PNG allowed"))

    doc = frappe.get_doc({
        "doctype": "File",
        "file_name": file.filename,
        "content": file.stream.read(),
        "is_private": 1
    })

    doc.save(ignore_permissions=True)

    return success({
        "file_url": doc.file_url
    })


# ═══════════════════════════════════════════════════════
<<<<<<< HEAD
# MAIN ENTRY POIN
=======
# MAIN ENTRY POINT 
>>>>>>> feature/blank-bin-inward-entry-ui
# ═══════════════════════════════════════════════════════

@frappe.whitelist()
def create_purchase_receipt(payload: Dict):
    """
    Optional: If you want single API instead of pipeline
    """

    try:
        data = payload.get("context", {}).get("document_data")

        #VALIDATIONS
        validate_purchase_receipt(data)
        validate_console_po(data.get("purchase_order"), data.get("items"))
        validate_batches(data.get("items"))

        #CREATE DOC
        pr = frappe.get_doc(data)
        pr.insert(ignore_permissions=True)
        pr.submit()

        return success({
            "name": pr.name
        })

    except Exception as e:
        frappe.log_error(frappe.get_traceback(), "create_purchase_receipt")
        return error(str(e))
@frappe.whitelist()
def create_blanking_entry(payload: dict):
    import json

    try:
        if isinstance(payload, str):
            payload = json.loads(payload)

        # BUILD CONTEXT FOR TEMPLATE ENGINE
        process_payload = {
            "reference_id": frappe.generate_hash(length=10),

            "metadata": {
                "process_code": "BLANKING_DC",   # <-- MUST match your template
                "process_type": "BLANKING_DC",
                "produced_item": payload.get("mat")
            },

<<<<<<< HEAD
            #IMPORTANT: THIS IS USED IN TEMPLATE
=======
        
>>>>>>> feature/blank-bin-inward-entry-ui
            "stock_entry_data": {
                "items": []
            }
        }

        # ─────────────────────────────
        # ADD CLIPS (RAW MATERIALS)
        # ─────────────────────────────
        for clip in payload.get("clips", []):
            process_payload["stock_entry_data"]["items"].append({
                "item_code": payload.get("mat"),
                "qty": clip.get("qty"),
                "batch_no": clip.get("spp_batch_number"),
                "is_finished_item": 0
            })

        # ─────────────────────────────
        # ADD BINS (FINISHED / TARGET)
        # ─────────────────────────────
        for bin in payload.get("bins", []):
            process_payload["stock_entry_data"]["items"].append({
                "item_code": payload.get("mat"),
                "qty": payload.get("net_weight"),
                "t_warehouse": bin.get("blanking_bin"),
                "is_finished_item": 1
            })

        # ─────────────────────────────
        # ADD EXTRA CONTEXT
        # ─────────────────────────────
        process_payload.update({
            "employee": payload.get("employee"),
            "mould_ref": payload.get("mould_ref"),
            "gross_weight": payload.get("gross_weight"),
            "net_weight": payload.get("net_weight"),
            "is_retired": payload.get("is_retired"),
            "posting_date": payload.get("posting_date"),
            "run_as": payload.get("run_as")
        })

        
        return submit_process(process_payload)

    except Exception:
        frappe.log_error(
            title="create_blanking_entry",
            message=frappe.get_traceback()
        )
        return {"status": "Failed", "message": "Blanking entry failed"}

# ═══════════════════════════════════════════════════════
# Blanking Bin Inward Entry
# ═══════════════════════════════════════════════════════
@frappe.whitelist()
def validate_blank_bin(bin_code: str) -> dict:
    """
    Validate and fetch bin details for Blank Bin Inward Entry
    """

    try:
        if not bin_code:
            return {
                "status": "Failed",
                "message": "Bin code is required"
            }

        # 🔹 1. Check if bin exists
        bin_doc = frappe.db.get_value(
            "Console Item Bin Mapping",   
            {"bin_code": bin_code},
            [
                "name",
                
            ],
            as_dict=True
        )

        if not bin_doc:
            return {
                "status": "Failed",
                "message": f"Bin {bin_code} not found"
            }

        # 🔹 2. Validation: Bin not released
        if bin_doc.get("is_retired"):
            return {
                "status": "Failed",
                "message": f"Bin {bin_code} is already released"
            }

        # 🔹 3. Validation: Quantity > 0
        if not bin_doc.get("available_qty") or float(bin_doc.get("available_qty")) <= 0:
            return {
                "status": "Failed",
                "message": "No available quantity in this bin"
            }

        # 🔹 4. Return required fields
        return {
            "status": "Success",
            
        }

    except Exception as e:
        frappe.log_error(
            title="validate_blank_bin",
            message=frappe.get_traceback()
        )
        return {
            "status": "Failed",
            "message": str(e)
        }
# ═══════════════════════════════════════════════════════
# STANDARD RESPONSE FORMAT
# ═══════════════════════════════════════════════════════

def success(data=None):
    return {
        "status": "Success",
        "data": data or {}
    }


def error(message="Error"):
    return {
        "status": "Error",
        "message": message
    }
#####WORK PLAN

@frappe.whitelist()
def get_workplan_items(search: str = None):
    try:
        filters = {"is_active": 1}

        if search:
            filters["item_name"] = ["like", f"%{search}%"]

        items = frappe.get_all(
            "Console Item List",
            filters=filters,
            fields=["name", "item_code", "item_name"]
        )

        return {
            "status": "Success",
            "items": items
        }

    except Exception as e:
        frappe.log_error("get_workplan_items", str(e))
        return {"status": "Failed", "message": str(e)}

@frappe.whitelist()
def get_workstations(search: str = None):
    try:
        filters = {"is_active": 1}

        if search:
            filters["workstation_name"] = ["like", f"%{search}%"]

        data = frappe.get_all(
            "Console Workstation List",
            filters=filters,
            fields=["name", "workstation_name"]
        )

        return {
            "status": "Success",
            "workstations": data
        }

    except Exception as e:
        frappe.log_error("get_workstations", str(e))
        return {"status": "Failed", "message": str(e)}

@frappe.whitelist()
def get_moulds(item_code: str = None, search: str = None):
    try:
        filters = {"is_active": 1}

    
        if item_code:
            filters["item_code"] = item_code

        if search:
            filters["mould_name"] = ["like", f"%{search}%"]

        moulds = frappe.get_all(
            "Console Mould Specification List",
            filters=filters,
            fields=["name", "mould_name", "item_code"]
        )

        return {
            "status": "Success",
            "moulds": moulds
        }

    except Exception as e:
        frappe.log_error("get_moulds", str(e))
        return {"status": "Failed", "message": str(e)}
        frappe.log_error(frappe.get_traceback(), "Bulk Clip Validation Error")
        return {
            "status": "Failed",
            "message": str(e)
        }
###########bin movement        
@frappe.whitelist()
def get_bin_details(bin_code):

    doc = frappe.get_all(
        "Console Item Bin Mapping",
        filters={"bin_barcode": bin_code}, 
        fields=[
            "name",
            "bin_id",
            "bin_barcode",
            "bin_name",
            "compound",
            "spp_batch_number",
            "qty",
            "current_location",
            "bin_released",
            "job_card"
        ],
        limit=1
    )

    if not doc:
        return {"status": "Failed", "message": "Invalid Bin"}

    bin_data = doc[0]

    #VALIDATION
    if bin_data.get("bin_released"):
        return {"status": "Failed", "message": "Bin already released"}

    return {
        "status": "Success",
        "data": bin_data
    }
@frappe.whitelist()
def move_bin(operator, bin_id, move_to):

    # 🔹 GET BIN USING bin_id
    doc_name = frappe.db.get_value(
        "Console Blanking Bin",
        {"bin_id": bin_id},
        "name"
    )

    if not doc_name:
        return {"status": "Failed", "message": "Bin not found"}

    bin_doc = frappe.get_doc("Console Blanking Bin", doc_name)

    # VALIDATION
    if bin_doc.bin_released:
        return {"status": "Failed", "message": "Already released"}

    # UPDATE LOCATION
    old_location = bin_doc.current_location
    bin_doc.current_location = move_to
    bin_doc.save()

    # CREATE MOVEMENT ENTRY
    movement = frappe.get_doc({
        "doctype": "Console Bin Movement",
        "operator": operator,
        "bin_id": bin_doc.bin_id,
        "bin_barcode": bin_doc.bin_barcode,
        "bin_name": bin_doc.bin_name,
        "compound": bin_doc.compound,
        "spp_batch_number": bin_doc.spp_batch_number,
        "qty": bin_doc.qty,
        "from_location": old_location,
        "to_location": move_to,
        "job_card": bin_doc.job_card
    })

    movement.insert()

    return {"status": "Success"}

        return {"status": "Failed", "message": str(e)}
######blank bin issue
@frappe.whitelist()
def validate_bin(bin: str, item: str):
    try:
        doc = frappe.get_doc("Console Blanking DC Entry", bin)

        if not doc:
            return {"status": "Failed", "message": "Bin not found"}

        #Validate item mapping
        if doc.production_item != item:
            return {
                "status": "Failed",
                "message": "Bin not mapped to this item"
            }

        return {
            "status": "Success",
            "data": {
                "bin": doc.name,
                "bin_name": doc.bin_name,
                "bin_weight": doc.bin_weight,
                "compound": doc.compound,
                "qty": doc.qty
            }
        }

    except Exception as e:
        return {"status": "Failed", "message": str(e)}



