
import frappe
import json

def run():
    template_name = "MIXING_PROCESS"
    operation_name = "Adhesive Coating"
    if not frappe.db.exists("Console Process Template", template_name):
        print(f"❌ Template {template_name} not found")
        return
        
    print(f"🔹 Fixing template: {template_name}")
    
    # 1. Update create_work_order
    row_wo = frappe.db.get_value("Console Payload Action", {"parent": template_name, "action_id": "create_work_order"}, "name")
    if row_wo:
        payload = json.loads(frappe.db.get_value("Console Payload Action", row_wo, "payload_template"))
        payload["transfer_material_against"] = "Work Order"
        payload["__submit"] = 1
        payload["__run_methods"] = ["get_items_and_operations_from_bom"]
        frappe.db.set_value("Console Payload Action", row_wo, {
            "action_type": "create_doc",
            "payload_template": json.dumps(payload, indent=2)
        })
        print("  ✅ Fixed create_work_order")
        
    # 2. Update update_job_card
    row_jc = frappe.db.get_value("Console Payload Action", {"parent": template_name, "action_id": "update_job_card"}, "name")
    if row_jc:
        payload = json.loads(frappe.db.get_value("Console Payload Action", row_jc, "payload_template"))
        payload["filters"]["operation"] = operation_name
        # Fix time_logs instead of employee
        payload["values"]["time_logs"] = [{
            "employee": "{{job_card_data.employee_code}}",
            "from_time": "{{job_card_data.start_time}}",
            "to_time": "{{job_card_data.end_time}}",
            "completed_qty": "{{job_card_data.completed_qty}}",
            "time_in_mins": 30
        }]
        # Set docstatus 1 to submit
        payload["values"]["docstatus"] = 1
        # Set status to Completed
        payload["values"]["status"] = "Completed"
        # Set workstation
        payload["values"]["workstation"] = "{{job_card_data.workstation}}"
        # Also ensure total_completed_qty is set on parent
        payload["values"]["total_completed_qty"] = "{{job_card_data.completed_qty}}"
        
        frappe.db.set_value("Console Payload Action", row_jc, {
            "action_type": "update_doc",
            "payload_template": json.dumps(payload, indent=2)
        })
        # Add __submit flag to action params if not in template (or via database update)
        # Actually it's better to put it IN the payload_template
        payload["__submit"] = 1
        frappe.db.set_value("Console Payload Action", row_jc, "payload_template", json.dumps(payload, indent=2))
        print("  ✅ Fixed update_job_card with __submit")
        
    # 3. Update create_stock_entry
    row_se = frappe.db.get_value("Console Payload Action", {"parent": template_name, "action_id": "create_stock_entry"}, "name")
    if row_se:
        payload = json.loads(frappe.db.get_value("Console Payload Action", row_se, "payload_template"))
        payload["__submit"] = 1
        payload["purpose"] = "Manufacture"
        frappe.db.set_value("Console Payload Action", row_se, {
            "action_type": "create_doc",
            "payload_template": json.dumps(payload, indent=2)
        })
        print("  ✅ Fixed create_stock_entry")

    frappe.db.commit()
    print("🔹 All fixes committed.")

if __name__ == "__main__":
    run()
