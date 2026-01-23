
import frappe
import json

def setup():
    configure_mixing_template()
    configure_mixing_actions()

def configure_mixing_template():
    """
    Create or update the MIXING_PROCESS template with warehouse configuration
    """
    try:
        template_code = "MIXING_PROCESS"
        
        # Check if template exists
        if frappe.db.exists("Console Process Template", template_code):
            template = frappe.get_doc("Console Process Template", template_code)
            print(f"✅ Found existing template: {template_code}")
        else:
            template = frappe.new_doc("Console Process Template")
            template.process_code = template_code
            print(f"✅ Creating new template: {template_code}")
        
        # Set template fields
        template.template_name = "Mixing Process - Final Batch"
        template.description = "Final batch mixing process for compound production (MB + FB → Compound)"
        template.icon = "factory"
        template.is_active = 1
        template.entry_role = "Mixing Operator"
        
        # **Warehouse Configuration**
        template.source_warehouse = "U3-Store - SPP INDIA"
        template.target_warehouse = "U3-Store - SPP INDIA"
        template.wip_warehouse = "U3-WIP - SPP INDIA"
        
        # **Manufacturing Configuration**
        template.operation = "Final Batch Mixing"
        template.workstation = "Two Roll Mixing Mill"
        template.company = "SPP"
        template.naming_series_prefix = "MFG-WO-"
        
        # Output doctypes
        template.output_doctypes = "Work Order, Job Card, Stock Entry"
        
        # Save template
        if template.is_new():
            template.insert(ignore_permissions=True)
            print(f"🎉 Template created: {template.name}")
        else:
            template.save(ignore_permissions=True)
            print(f"💾 Template updated: {template.name}")
        
        frappe.db.commit()
    except Exception as e:
        print(f"❌ Error configuring template: {e}")
        frappe.log_error(f"Error configuring template: {e}")

def configure_mixing_actions():
    """
    Update the MIXING_PROCESS template with action sequence
    """
    try:
        template_code = "MIXING_PROCESS"
        
        if not frappe.db.exists("Console Process Template", template_code):
            print(f"❌ Template {template_code} not found! Please run configure script first.")
            return
            
        template = frappe.get_doc("Console Process Template", template_code)
        
        # clear existing actions
        template.set("actions", [])
        
        # ---------------------------------------------------------
        # ACTION 1: Create Work Order
        # ---------------------------------------------------------
        
        wo_payload = {
            "production_item": "{{work_order_data.item_to_manufacture}}",
            "qty": "{{work_order_data.qty_to_manufacture}}",
            "bom_no": "{{work_order_data.bom_no}}",
            "planned_start_date": "{{work_order_data.planned_start_date}}",
            "source_warehouse": "{{config.source_warehouse}}",
            "wip_warehouse": "{{config.wip_warehouse}}",
            "fg_warehouse": "{{config.target_warehouse}}",
            "skip_transfer": 1, 
            "use_multi_level_bom": 0,
            "company": "{{config.company}}",
            "reference_id": "{{reference_id}}",
            "naming_series": "MFG-WO-.YYYY.-"
        }
        
        template.append("actions", {
            "action_id": "create_work_order",
            "action_type": "create_doc",
            "target_doctype": "Work Order",
            "payload_template": json.dumps(wo_payload, indent=2)
        })
        
        # ---------------------------------------------------------
        # ACTION 2: Fetch Job Card (Auto-created by WO)
        # ---------------------------------------------------------
        
        jc_payload = {
            "filters": {
                "work_order": "{{create_work_order.name}}",
                "operation": "{{config.operation}}"
            }
        }
        
        template.append("actions", {
            "action_id": "fetch_job_card",
            "action_type": "get_doc",
            "target_doctype": "Job Card",
            "payload_template": json.dumps(jc_payload, indent=2),
            "depends_on": "create_work_order"
        })
        
        # ---------------------------------------------------------
        # ACTION 3: Update Job Card
        # ---------------------------------------------------------
        
        jc_update_payload = {
            "name": "{{fetch_job_card.name}}",
            "values": {
                "total_completed_qty": "{{job_card_data.completed_qty}}",
                "from_time": "{{job_card_data.start_time}}",
                "to_time": "{{job_card_data.end_time}}",
                "employee": "{{job_card_data.employee_code}}",
                "workstation": "{{config.workstation}}",
                "docstatus": 1  # Submit
            }
        }
        
        template.append("actions", {
            "action_id": "update_job_card",
            "action_type": "update_doc",
            "target_doctype": "Job Card",
            "payload_template": json.dumps(jc_update_payload, indent=2),
            "depends_on": "fetch_job_card"
        })
        
        # ---------------------------------------------------------
        # ACTION 4: Create Stock Entry (Manufacture)
        # ---------------------------------------------------------
        
        se_payload = {
            "stock_entry_type": "Manufacture",
            "work_order": "{{create_work_order.name}}",
            "company": "{{config.company}}",
            "from_bom": 1,
            "use_multi_level_bom": 0,
            "bom_no": "{{work_order_data.bom_no}}",
            "fg_completed_qty": "{{stock_entry_data.fg_qty}}",
            "inspection_required": 0,
            "items": "{{stock_entry_data.items}}", 
            "naming_series": "MAT-STE-.YYYY.-",
            "docstatus": 1 # Submit on creation
        }
        
        template.append("actions", {
            "action_id": "create_stock_entry",
            "action_type": "create_doc",
            "target_doctype": "Stock Entry",
            "payload_template": json.dumps(se_payload, indent=2),
            "depends_on": "update_job_card"
        })

        template.save(ignore_permissions=True)
        frappe.db.commit()
        
        print("\n" + "="*60)
        print(f"✅ Actions configured for {template.name}")
        print("="*60)
        for action in template.actions:
            print(f"[{action.idx}] {action.action_id} ({action.action_type} -> {action.target_doctype})")

    except Exception as e:
        print(f"❌ Error configuring actions: {e}")
        frappe.log_error(f"Error configuring actions: {e}")
