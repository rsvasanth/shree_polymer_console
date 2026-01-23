
import frappe
import json

def run():
    act4_template = {
        "from_warehouse": "{{config.wip_warehouse}}",
        "to_warehouse": "{{config.target_warehouse}}",
        "purpose": "Manufacture",
        "__submit": 1,
        "__set_missing_values": 1,
        "stock_entry_type": "Manufacture",
        "work_order": "{{create_work_order.name}}",
        "company": "{{config.company}}",
        "from_bom": 1,
        "use_multi_level_bom": 0,
        "bom_no": "{{work_order_data.bom_no}}",
        "fg_completed_qty": "{{stock_entry_data.fg_qty}}",
        "inspection_required": 0,
        "items": "{{stock_entry_data.items}}",
        "naming_series": "{{config.naming_series_prefix}}STE-.YYYY.-",
        "docstatus": 1
    }
    
    frappe.db.set_value("Console Payload Action", "ACT-MIX-04", "payload_template", json.dumps(act4_template, indent=2))
    frappe.db.commit()
    print("✅ ACT-MIX-04 template updated with __set_missing_values")

if __name__ == "__main__":
    run()
