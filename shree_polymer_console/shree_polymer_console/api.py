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
            ["name", "item"],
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
            "item_name": item_name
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
    expected_item_code: str = None,
    warehouse: str = None
) -> dict:
    """
    Step 2b: Validate a scanned RM (Raw Material) barcode.
    
    Enhanced version that can optionally validate against expected BOM item.
    """
    try:
        # Search for the barcode in stock entry details
        stock_info = frappe.db.sql("""
            SELECT 
                sed.item_code,
                sed.spp_batch_number as spp_batch_no,
                sed.batch_no,
                sed.mix_barcode as barcode,
                sed.t_warehouse as warehouse,
                se.stock_entry_type,
                COALESCE(
                    (SELECT SUM(actual_qty) FROM `tabStock Ledger Entry` 
                     WHERE batch_no = sed.batch_no 
                     AND item_code = sed.item_code
                     AND warehouse = sed.t_warehouse),
                    0
                ) as available_qty
            FROM `tabStock Entry Detail` sed
            INNER JOIN `tabStock Entry` se ON sed.parent = se.name
            WHERE sed.mix_barcode = %(barcode)s
              AND se.docstatus = 1
            ORDER BY sed.creation DESC
            LIMIT 1
        """, {"barcode": barcode}, as_dict=True)
        
        if not stock_info:
            return {
                "status": "Failed",
                "message": f"Barcode {barcode} not found in system"
            }
        
        stock = stock_info[0]
        
        # Check if stock is available
        if flt(stock.available_qty) <= 0:
            return {
                "status": "Failed",
                "message": f"No stock available for barcode {barcode}"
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
        
        # Get BOM output item for this raw material
        bom_output = frappe.db.sql("""
            SELECT b.item as output_item, b.name as bom_name
            FROM `tabConsole BOM Item` bi
            INNER JOIN `tabConsole BOM` b ON bi.parent = b.name
            WHERE bi.item_code = %(item_code)s
              AND b.is_active = 1
              AND b.is_default = 1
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
    """Helper: Get stock summary for an item across all warehouses."""
    try:
        stock = frappe.db.sql("""
            SELECT 
                warehouse,
                SUM(actual_qty) as qty
            FROM `tabStock Ledger Entry`
            WHERE item_code = %(item_code)s
            GROUP BY warehouse
            HAVING SUM(actual_qty) > 0
        """, {"item_code": item_code}, as_dict=True)
        
        total_qty = sum(s.qty for s in stock)
        
        return {
            "total_qty": total_qty,
            "warehouses": stock
        }
    except Exception:
        return {"total_qty": 0, "warehouses": []}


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
def get_available_items(item_groups: str) -> dict:
    """
    Get items filtered by item groups.
    item_groups is a JSON string of a list of strings.
    """
    try:
        import json
        groups = json.loads(item_groups)
        
        items = frappe.get_all(
            "Console Item",
            filters={"item_group": ["in", groups], "is_active": 1},
            fields=["name", "item_code", "item_name", "item_group"]
        )
        
        return {
            "status": "Success",
            "message": items
        }
    except Exception as e:
        return {"status": "Failed", "message": str(e)}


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
    """
    Handle the final submission of the Mixing Process.
    Forwards payload to ops app running on spp15.local via HTTP.
    
    Production Architecture:
    - Console app runs on smartscreen.local
    - Ops app runs on spp15.local (ERPNext)
    - Cross-site communication via authenticated HTTP calls
    """
    import requests
    import json
    
    try:
        # Get ops site configuration from site_config.json
        ops_site_url = frappe.get_site_config().get("ops_site_url", "http://spp15.local")
        ops_api_key = frappe.get_site_config().get("ops_api_key")
        ops_api_secret = frappe.get_site_config().get("ops_api_secret")
        
        # Validate configuration
        if not ops_api_key or not ops_api_secret:
            frappe.log_error(
                title="Ops Site Configuration Missing",
                message="ops_api_key and ops_api_secret not configured in site_config.json"
            )
            return {
                "status": "Error",
                "message": "Integration not configured. Please contact system administrator."
            }
        
        # Make authenticated HTTP call to ops site
        try:
            response = requests.post(
                f"{ops_site_url}/api/method/shree_polymer_ops.api.process_mixing_payload",
                headers={
                    "Authorization": f"token {ops_api_key}:{ops_api_secret}",
                    "Content-Type": "application/json"
                },
                json={"payload": json.dumps(payload)},
                timeout=30  # 30 second timeout
            )
            
            # Check HTTP status
            response.raise_for_status()
            
            # Parse response
            result = response.json()
            
            # Log successful transaction
            log_transaction(
                process_type=payload.get("metadata", {}).get("process_type") or "Mixing",
                reference_id=payload.get("reference_id"),
                status=result.get("status") or "Success",
                site_url=ops_site_url,
                request_payload=payload,
                response_payload=result
            )
            
            return result
            
        except requests.exceptions.Timeout:
            frappe.log_error(
                title="Ops Site Timeout",
                message=f"Request to {ops_site_url} timed out after 30 seconds"
            )
            return {
                "status": "Error",
                "message": "Request timeout. The operation may still be processing. Please check transaction logs."
            }
            
        except requests.exceptions.ConnectionError:
            frappe.log_error(
                title="Ops Site Connection Failed",
                message=f"Unable to connect to {ops_site_url}"
            )
            return {
                "status": "Error",
                "message": "Unable to connect to ops site. Please check network connectivity."
            }
            
        except requests.exceptions.HTTPError as http_err:
            error_detail = f"HTTP {response.status_code}: {response.text}"
            frappe.log_error(
                title="Ops Site HTTP Error",
                message=error_detail
            )
            return {
                "status": "Error",
                "message": f"Ops site returned error: {response.status_code}"
            }
            
        except requests.exceptions.RequestException as req_err:
            frappe.log_error(
                title="Ops Site Request Failed",
                message=str(req_err)
            )
            return {
                "status": "Error",
                "message": "Failed to communicate with ops site. Please try again."
            }
        
    except Exception as e:
        frappe.log_error(
            title="submit_mixing_process - Unexpected Error",
            message=frappe.get_traceback()
        )
        return {
            "status": "Error",
            "message": f"An unexpected error occurred: {str(e)}"
        }

def log_transaction(process_type, reference_id, status, site_url=None, request_payload=None, response_payload=None, error_message=None):
    """Creates a Console Transaction Log entry."""
    try:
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
            "error_message": error_message
        })
        log.insert(ignore_permissions=True)
        frappe.db.commit()
    except Exception as e:
        frappe.log_error(title="Failed to create transaction log", message=str(e))

