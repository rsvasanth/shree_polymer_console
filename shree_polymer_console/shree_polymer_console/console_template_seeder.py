"""
Console Process Template Seeder

Creates all process templates and their actions:
- MIXING_PROCESS
- COMPOUND_INSPECTION  
- COMPOUND_DEVIATION

Run: bench --site [site] execute console_template_seeder
"""

import frappe
import json


def run():
    print("🔧 Setting up Console Process Templates...")
    
    seed_mixing_process()
    seed_compound_inspection()
    seed_compound_deviation()
    
    try:
        from shree_polymer_console.shree_polymer_console.config_seeder import run as config_run
        config_run()
    except Exception as e:
        print(f"  ⚠️  Failed to seed sync configs: {str(e)}")
    
    frappe.db.commit()
    print("✅ Console templates setup complete!")


def seed_mixing_process():
    """Seed MIXING_PROCESS template - creates compound via mixing."""
    
    if not frappe.db.exists("Console Process Template", "MIXING_PROCESS"):
        template = frappe.get_doc({
            "doctype": "Console Process Template",
            "process_code": "MIXING_PROCESS",
            "template_name": "Mixing Process",
            "description": "Create compound via mixing raw materials",
            "category": "Production",
            "source_warehouse": "U3-Store - SPP INDIA",
            "target_warehouse": "Compound Inspection - SPP INDIA",  # Direct to inspection!
            "wip_warehouse": "U3-WIP - SPP INDIA",
            "component_name": "MixingProcessEntry",
            "sync_strategy": "Legacy Bridge Only"
        })
    else:
        template = frappe.get_doc("Console Process Template", "MIXING_PROCESS")
        template.component_name = "MixingProcessEntry"
        template.set("actions", [])
    
    # Actions sequence — order matters: depends_on chain is WO → fetch JC → update JC → SE
    actions = [
        {
            "action_id": "create_work_order",
            "action_type": "create_doc",
            "target_doctype": "Work Order",
            "depends_on": None,
            "payload_template": json.dumps({
                "doctype": "Work Order",
                "company": "{{config.company}}",
                "naming_series": "WO-MIX-.YYYY.-",
                # These paths match generatePayload() → work_order_data keys
                "production_item": "{{work_order_data.item_to_manufacture}}",
                "qty": "{{work_order_data.qty_to_manufacture}}",
                "bom_no": "{{work_order_data.bom_no}}",
                "planned_start_date": "{{work_order_data.planned_start_date}}",
                "referenceid": "{{work_order_data.referenceid}}",
                # Warehouses from template config
                "source_warehouse": "{{config.source_warehouse}}",
                "wip_warehouse": "{{config.wip_warehouse}}",
                "fg_warehouse": "{{config.target_warehouse}}",
                "use_multi_level_bom": 0,
                "__run_methods": ["set_work_order_operations"],
                "__submit": True
            })
        },
        {
            "action_id": "fetch_job_card",
            "action_type": "get_doc",
            "target_doctype": "Job Card",
            "depends_on": "create_work_order",
            "payload_template": json.dumps({
                # Filters as a real dict — resolved at runtime by Ops engine
                "filters": {"work_order": "{{create_work_order.name}}"}
            })
        },
        {
            "action_id": "update_job_card",
            "action_type": "update_doc",
            "target_doctype": "Job Card",
            "depends_on": "fetch_job_card",
            "payload_template": json.dumps({
                # name from previous fetch_job_card step result
                "name": "{{fetch_job_card.name}}",
                "values": {
                    "time_logs": [
                        {
                            "employee": "{{job_card_data.employee_code}}",
                            "completed_qty": "{{job_card_data.completed_qty}}",
                            "from_time": "{{job_card_data.start_time}}",
                            "to_time": "{{job_card_data.end_time}}"
                        }
                    ],
                    "employee": [
                        {
                            "employee": "{{job_card_data.employee_code}}"
                        }
                    ]
                },
                "__run_methods": ["validate"],
                "__submit": True
            })
        },
        {
            "action_id": "create_stock_entry",
            "action_type": "create_doc",
            "target_doctype": "Stock Entry",
            "depends_on": "update_job_card",
            "payload_template": json.dumps({
                "doctype": "Stock Entry",
                "company": "{{config.company}}",
                "stock_entry_type": "Manufacture",
                "purpose": "Manufacture",
                "naming_series": "STE-MIX-.YYYY.-.#####",
                # Work Order from step result
                "work_order": "{{create_work_order.name}}",
                "fg_completed_qty": "{{stock_entry_data.fg_qty}}",
                "posting_date": "{{stock_entry_data.posting_date}}",
                "posting_time": "{{stock_entry_data.posting_time}}",
                # Items array from frontend payload (consumption + FG item with mix_barcode)
                "items": "{{stock_entry_data.items}}",
                "__set_missing_values": True,
                "__submit": True
            })
        }
    ]
    
    for a in actions:
        template.append("actions", a)
    
    template.save(ignore_permissions=True)
    print("  ✅ MIXING_PROCESS seeded")


def seed_compound_inspection():
    """Seed COMPOUND_INSPECTION template - QC for compounds."""
    
    if not frappe.db.exists("Console Process Template", "COMPOUND_INSPECTION"):
        template = frappe.get_doc({
            "doctype": "Console Process Template",
            "process_code": "COMPOUND_INSPECTION",
            "template_name": "Compound Inspection",
            "description": "Quality inspection for compound batches",
            "category": "Quality",
            "source_warehouse": "Compound Inspection - SPP INDIA",
            "target_warehouse": "U3-Store - SPP INDIA",
            "component_name": "CompoundInspectionEntry",
            "sync_strategy": "Both (Parallel)"
        })
    else:
        template = frappe.get_doc("Console Process Template", "COMPOUND_INSPECTION")
        template.source_warehouse = "Compound Inspection - SPP INDIA"
        template.target_warehouse = "U3-Store - SPP INDIA"
        template.component_name = "CompoundInspectionEntry"
        template.set("actions", [])
    
    # Actions:
    # Step 1: transfer_to_store — SE first (only if Accepted, no dependency)
    # Step 2: create_quality_inspection — always runs, _create_doc enrichment
    #          automatically picks up SE reference from step_results if SE was created.
    # This avoids a separate 3rd update step for reference_type/reference_name.
    actions = [
        {
            "action_id": "transfer_to_store",
            "action_type": "create_doc",
            "target_doctype": "Stock Entry",
            "depends_on": None,
            "condition": "status == 'Accepted'",
            "payload_template": json.dumps({
                "doctype": "Stock Entry",
                "company": "{{config.company}}",
                "stock_entry_type": "Material Transfer",
                "from_warehouse": "{{from_warehouse}}",
                "to_warehouse": "{{to_warehouse}}",
                "__submit": True,
                "items": [{
                    "item_code": "{{compound_ref}}",
                    "qty": "{{transfer_qty}}",
                    "s_warehouse": "{{from_warehouse}}",
                    "t_warehouse": "{{to_warehouse}}"
                }]
            })
        },
        {
            "action_id": "create_quality_inspection",
            "action_type": "create_doc",
            "target_doctype": "Quality Inspection",
            "depends_on": None,
            "payload_template": json.dumps({
                "doctype": "Quality Inspection",
                "inspection_type": "In Process",
                "item_code": "{{compound_ref}}",
                "batch_no": "{{batch_no}}",
                "sample_size": "{{sample_weight}}",
                "inspected_by": "{{inspected_by}}",
                "status": "{{status}}",
                "__submit": True,
                "readings": "{{quality_inspection_data.readings}}"
            })
        }
    ]
    
    for a in actions:
        template.append("actions", a)
    
    template.save(ignore_permissions=True)
    print("  ✅ COMPOUND_INSPECTION seeded")


def seed_compound_deviation():
    """Seed COMPOUND_DEVIATION template - handle rejected compounds."""
    
    if not frappe.db.exists("Console Process Template", "COMPOUND_DEVIATION"):
        template = frappe.get_doc({
            "doctype": "Console Process Template",
            "process_code": "COMPOUND_DEVIATION",
            "template_name": "Compound Deviation",
            "description": "Handle rejected compound batches - transfer to scrap or accept",
            "category": "Quality",
            "component_name": "CompoundDeviationEntry",
            "sync_strategy": "New ERP Only"  # New process - stays in ERP
        })
    else:
        template = frappe.get_doc("Console Process Template", "COMPOUND_DEVIATION")
        template.component_name = "CompoundDeviationEntry"
        template.set("actions", [])
    
    # Actions: Transfer to U3 if Accepted, Transfer to Scrap if Rejected
    actions = [
        {
            "action_id": "transfer_to_u3",
            "action_type": "create_doc",
            "target_doctype": "Stock Entry",
            "depends_on": None,
            "condition": "status == 'Accepted'",
            "payload_template": json.dumps({
                "doctype": "Stock Entry",
                "company": "{{config.company}}",
                "stock_entry_type": "Material Transfer",
                "from_warehouse": "{{source_warehouse}}",
                "to_warehouse": "U3-Store - SPP INDIA",
                "items": [{
                    "item_code": "{{compound_ref}}",
                    "qty": "{{qty}}",
                    "from_warehouse": "{{source_warehouse}}",
                    "to_warehouse": "U3-Store - SPP INDIA"
                }]
            })
        },
        {
            "action_id": "transfer_to_scrap",
            "action_type": "create_doc",
            "target_doctype": "Stock Entry",
            "depends_on": None,
            "condition": "status == 'Rejected'",
            "payload_template": json.dumps({
                "doctype": "Stock Entry",
                "company": "{{config.company}}",
                "stock_entry_type": "Material Transfer",
                "from_warehouse": "{{source_warehouse}}",
                "to_warehouse": "U3-Scrap - SPP INDIA",
                "items": [{
                    "item_code": "{{compound_ref}}",
                    "qty": "{{qty}}",
                    "from_warehouse": "{{source_warehouse}}",
                    "to_warehouse": "U3-Scrap - SPP INDIA"
                }]
            })
        }
    ]
    
    for a in actions:
        template.append("actions", a)
    
    template.save(ignore_permissions=True)
    print("  ✅ COMPOUND_DEVIATION seeded")


if __name__ == "__main__":
    run()
