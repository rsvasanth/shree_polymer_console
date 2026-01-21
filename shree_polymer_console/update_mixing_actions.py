#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Update Mixing Template: Add TransactionEngine Action Sequence
This demonstrates storing the ops app actions in the template
"""

import frappe
import json

def add_action_sequence_to_mixing_template():
    """
    Add the TransactionEngine action sequence to the Mixing Process template.
    This moves the hardcoded sequence from ops app to database configuration.
    """
    
    # Get the existing template
    doc = frappe.get_doc("Console Process Template", "MIXING_PROCESS")
    
    # Clear existing actions
    doc.actions = []
    
    # Define the TransactionEngine action sequence
    # This is what currently lives in ops/api.py process_mixing_payload()
    
    actions = [
        {
            "step_id": "create_work_order",
            "action_type": "create_doc",
            "doctype": "Work Order",
            "field_mappings": json.dumps({
                "production_item": "{{work_order_data.item_to_manufacture}}",
                "qty": "{{work_order_data.qty_to_manufacture}}",
                "bom_no": "{{work_order_data.bom_no}}",
                "planned_start_date": "{{work_order_data.planned_start_date}}",
                "fg_warehouse": "Finished Goods - SPP",
                "wip_warehouse": "Work In Progress - SPP",
                "skip_transfer": 1
            }),
            "auto_submit": 1,
            "description": "Create Work Order for mixing operation"
        },
        {
            "step_id": "create_job_card",
            "action_type": "create_doc",
            "doctype": "Job Card",
            "field_mappings": json.dumps({
                "work_order": "{{create_work_order.name}}",
                "operation": "Mixing",
                "workstation": "Mixing Station",
                "for_quantity": "{{work_order_data.qty_to_manufacture}}",
                "employee": [
                    {
                        "employee": "{{job_card_data.employee_code}}",
                        "completed_qty": "{{job_card_data.completed_qty}}"
                    }
                ],
                "time_logs": [
                    {
                        "from_time": "{{job_card_data.start_time}}",
                        "to_time": "{{job_card_data.end_time}}",
                        "completed_qty": "{{job_card_data.completed_qty}}"
                    }
                ]
            }),
            "auto_submit": 1,
            "description": "Create Job Card linking operator and time"
        },
        {
            "step_id": "create_stock_entry",
            "action_type": "create_doc",
            "doctype": "Stock Entry",
            "field_mappings": json.dumps({
                "stock_entry_type": "Manufacture",
                "work_order": "{{create_work_order.name}}",
                "posting_date": "{{stock_entry_data.posting_date}}",
                "posting_time": "{{stock_entry_data.posting_time}}",
                "from_bom": 1,
                "bom_no": "{{work_order_data.bom_no}}",
                "fg_completed_qty": "{{stock_entry_data.fg_qty}}",
                "items": "{{stock_entry_data.items}}"  # Special: built from consumption_items
            }),
            "auto_submit": 1,
            "description": "Create Stock Entry (Manufacture) with consumption items"
        }
    ]
    
    # Add actions to template
    for action in actions:
        doc.append("actions", action)
    
    # Save template
    doc.save(ignore_permissions=True)
    frappe.db.commit()
    
    print("\n" + "="*60)
    print(f"✅ Successfully added action sequence to MIXING_PROCESS")
    print(f"   - Actions: {len(doc.actions)}")
    print("="*60)
    
    return doc.name

if __name__ == "__main__":
    add_action_sequence_to_mixing_template()
