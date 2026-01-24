#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Seed Script: Populate Console Process Template for Mixing Process
Run with: bench --site smartscreen.local execute shree_polymer_console.seed_mixing_template.seed_mixing_process_template
"""

import frappe
import json

def seed_mixing_process_template():
    """
    Create or update the Mixing Process Entry template with all steps and settings.
    Based on the process specification spreadsheet.
    """
    
    # Check if template already exists
    if frappe.db.exists("Console Process Template", "MIXING_PROCESS"):
        print("⚠️  MIXING_PROCESS template already exists. Updating...")
        doc = frappe.get_doc("Console Process Template", "MIXING_PROCESS")
        doc.steps = []  # Clear existing steps
    else:
        print("✅ Creating new MIXING_PROCESS template...")
        doc = frappe.new_doc("Console Process Template")
        doc.process_code = "MIXING_PROCESS"
    
    # Main template fields
    doc.template_name = "Mixing Process Entry"
    doc.description = "Mixing of master batch compounds with consumption tracking"
    doc.component_name = "MixingProcessEntry"
    # doc.entry_role = "Mixing Operator"  # Comment out - role may not exist yet
    doc.output_doctypes = "Work Order, Job Card (1), Manufacture Stock Entry (1)"
    doc.is_active = 1
    
    # Define process steps based on the spreadsheet
    steps = [
        {
            "label": "Date",
            "method": "get_current_date",
            "validations": json.dumps({
                "can_be_past": True,
                "max_days_past": 1,
                "editable": True
            }),
            "output_mapping": "posting_date, start_date",
            "reference_data": None,
            "settings": json.dumps({
                "default": "today",
                "required": True
            })
        },
        {
            "label": "Time",
            "method": "get_current_time",
            "validations": json.dumps({
                "cannot_be_future": True,
                "editable": True
            }),
            "output_mapping": "posting_time, start_time",
            "reference_data": None,
            "settings": json.dumps({
                "default": "now",
                "required": True
            })
        },
        {
            "label": "Operator",
            "method": "validate_operator_role",
            "validations": json.dumps({
                "required_role": "Mixing Operator",
                "check_active": True
            }),
            "output_mapping": "employee_code",
            "reference_data": "?",
            "settings": json.dumps({
                "input_type": "scan_or_enter",
                "field_type": "employee_id"
            })
        },
        {
            "label": "Produced Item",
            "method": "get_available_items",
            "validations": json.dumps({
                "item_groups": ["Master Batch", "Compound"],
                "only_active": True
            }),
            "output_mapping": "produced_item",
            "reference_data": None,
            "settings": json.dumps({
                "input_type": "select",
                "required": True
            })
        },
        {
            "label": "BOM Lookup",
            "method": "get_bom_for_produced_item",
            "validations": json.dumps({
                "require_active_bom": True
            }),
            "output_mapping": "bom",
            "reference_data": None,
            "settings": json.dumps({
                "auto_trigger": True,
                "depends_on": "produced_item"
            })
        },
        {
            "label": "Consumption Items Display",
            "method": None,
            "validations": None,
            "output_mapping": "[bom_items]",
            "reference_data": json.dumps({
                "source": "Consumption Stock Table",
                "fields": ["Batch No", "Mix Barcode", "Stock Qty"],
                "warehouse": "Source Warehouse"
            }),
            "settings": json.dumps({
                "display_only": True,
                "show_table": True
            })
        },
        {
            "label": "Scan Consumption Mix Barcode",
            "method": "validate_rm_barcode",
            "validations": json.dumps({
                "check_availability": True,
                "match_bom_requirements": True,
                "warehouse": "Consumption Stock Table"
            }),
            "output_mapping": "consumption_items[item_code, batch_no, mixbarcode, qty]",
            "reference_data": None,
            "settings": json.dumps({
                "input_type": "scan_or_enter_barcode",
                "repeat": True,
                "validation_endpoint": "validate_rm_barcode"
            })
        },
        {
            "label": "Produced Qty",
            "method": None,
            "validations": None,
            "output_mapping": "produced_qty",
            "reference_data": None,
            "settings": json.dumps({
                "input_type": "number",
                "unit": "Weight",
                "required": True
            })
        },
        {
            "label": "Mixing Complete",
            "method": None,
            "validations": None,
            "output_mapping": "-",
            "reference_data": None,
            "settings": json.dumps({
                "trigger_button": True,
                "action": "proceed_to_end_time"
            })
        },
        {
            "label": "End Date",
            "method": "get_current_date",
            "validations": json.dumps({
                "can_be_past": True,
                "max_days_past": 1,
                "editable": True
            }),
            "output_mapping": "stop_date",
            "reference_data": None,
            "settings": json.dumps({
                "default": "today",
                "auto_capture": True
            })
        },
        {
            "label": "End Time",
            "method": "get_current_time",
            "validations": json.dumps({
                "cannot_be_future": True,
                "editable": True
            }),
            "output_mapping": "stop_time",
            "reference_data": None,
            "settings": json.dumps({
                "default": "now",
                "auto_capture": True
            })
        },
        {
            "label": "Duration Calculation",
            "method": None,
            "validations": None,
            "output_mapping": "duration",
            "reference_data": "stop_date/time - start_date/time",
            "settings": json.dumps({
                "auto_calculate": True,
                "display_only": True
            })
        },
        {
            "label": "Workstation",
            "method": None,
            "validations": None,
            "output_mapping": "Workstation (Operations)",
            "reference_data": None,
            "settings": json.dumps({
                "config_key": "default_mixing_workstation",
                "default": "Mixing Station"
            })
        },
        {
            "label": "Operation",
            "method": None,
            "validations": None,
            "output_mapping": "Operation (Operations)",
            "reference_data": "from BOM",
            "settings": json.dumps({
                "auto_populate": True,
                "from_bom": True
            })
        }
    ]
    
    # Add steps to template
    for step in steps:
        doc.append("steps", step)
    
    # Define TransactionEngine action sequence
    # This is what the ops app will execute to create ERPNext documents
    actions = [
        {
            "action_id": "create_work_order",
            "action_type": "create_doc",
            "target_doctype": "Work Order",
            "payload_template": json.dumps({
                "production_item": "{{work_order_data.item_to_manufacture}}",
                "qty": "{{work_order_data.qty_to_manufacture}}",
                "bom_no": "{{work_order_data.bom_no}}",
                "planned_start_date": "{{work_order_data.planned_start_date}}",
                "fg_warehouse": "{{config.fg_warehouse}}",
                "wip_warehouse": "{{config.wip_warehouse}}",
                "skip_transfer": 1,
                "__submit": True
            }),
            "depends_on": None
        },
        {
            "action_id": "create_job_card",
            "action_type": "create_doc",
            "target_doctype": "Job Card",
            "payload_template": json.dumps({
                "work_order": "{{create_work_order.name}}",
                "operation": "{{config.operation}}",
                "workstation": "{{config.workstation}}",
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
                ],
                "__submit": True
            }),
            "depends_on": "create_work_order"
        },
        {
            "action_id": "create_stock_entry",
            "action_type": "create_doc",
            "target_doctype": "Stock Entry",
            "payload_template": json.dumps({
                "stock_entry_type": "Manufacture",
                "work_order": "{{create_work_order.name}}",
                "posting_date": "{{stock_entry_data.posting_date}}",
                "posting_time": "{{stock_entry_data.posting_time}}",
                "from_bom": 1,
                "bom_no": "{{work_order_data.bom_no}}",
                "fg_completed_qty": "{{stock_entry_data.fg_qty}}",
                "items": "{{__build_stock_entry_items}}",  # Special function
                "__submit": True
            }),
            "depends_on": "create_work_order"
        }
    ]
    
    # Add actions to template
    for action in actions:
        doc.append("actions", action)
    
    # Save template
    if doc.is_new():
        doc.insert(ignore_permissions=True)
        print(f"✅ Created template: {doc.name}")
    else:
        doc.save(ignore_permissions=True)
        print(f"✅ Updated template: {doc.name}")
    
    frappe.db.commit()
    
    print("\n" + "="*60)
    print(f"✅ Successfully populated MIXING_PROCESS template")
    print(f"   - Template Name: {doc.template_name}")
    print(f"   - Component: {doc.component_name}")
    print(f"   - Entry Role: {doc.entry_role or 'None'}")
    print(f"   - Steps: {len(doc.steps)}")
    print(f"   - Actions: {len(doc.actions)}")
    print("="*60)
    
    return doc.name


if __name__ == "__main__":
    # For direct execution
    seed_mixing_process_template()
