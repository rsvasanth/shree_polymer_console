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
            "target_warehouse": "Compound Inspection - SPP",  # Direct to inspection!
            "wip_warehouse": "U3-WIP - SPP INDIA",
            "sync_strategy": "Legacy Bridge Only"
        })
    else:
        template = frappe.get_doc("Console Process Template", "MIXING_PROCESS")
        template.set("actions", [])
    
    # Actions sequence
    actions = [
        {
            "action_id": "create_work_order",
            "action_type": "create_doc",
            "target_doctype": "Work Order",
            "depends_on": None,
            "payload_template": json.dumps({
                "doctype": "Work Order",
                "company": "Shree Polymer Products",
                "naming_series": "WO-MIX-.YYYY.-.#####",
                "naming_series": "WO-MIX-.YYYY.-",
                "item": "{{produced_item}}",
                "qty": "{{production_qty}}",
                "bom_no": "{{bom_no}}",
                "source_warehouse": "{{source_warehouse}}",
                "wip_warehouse": "{{wip_warehouse}}",
                "fg_warehouse": "{{target_warehouse}}",
                "use_multi_level_bom": 1,
                "__submit": True
            })
        },
        {
            "action_id": "fetch_job_card",
            "action_type": "get_doc",
            "target_doctype": "Job Card",
            "depends_on": "create_work_order",
            "payload_template": json.dumps({
                "filters": json.dumps({"work_order": "{{work_order.name}}"})
            })
        },
        {
            "action_id": "create_stock_entry",
            "action_type": "create_doc",
            "target_doctype": "Stock Entry",
            "depends_on": "update_job_card",
            "payload_template": json.dumps({
                "doctype": "Stock Entry",
                "company": "Shree Polymer Products",
                "stock_entry_type": "Manufacture",
                "naming_series": "STE-MIX-.YYYY.-.#####",
                "work_order": "{{work_order.name}}",
                "from_warehouse": "{{source_warehouse}}",
                "to_warehouse": "{{target_warehouse}}",
                "__submit": True
            })
        },
        {
            "action_id": "update_job_card",
            "action_type": "update_doc",
            "target_doctype": "Job Card",
            "depends_on": "fetch_job_card",
            "payload_template": json.dumps({
                "filters": json.dumps({"work_order": "{{work_order.name}}"}),
                "fields": json.dumps(["status"])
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
            "source_warehouse": "Compound Inspection - SPP",
            "target_warehouse": "U3-Store - SPP INDIA",
            "sync_strategy": "Both (Parallel)"
        })
    else:
        template = frappe.get_doc("Console Process Template", "COMPOUND_INSPECTION")
        template.set("actions", [])
    
    # Actions: QC always, Transfer only if Accepted
    actions = [
        {
            "action_id": "create_quality_inspection",
            "action_type": "create_doc",
            "target_doctype": "Quality Inspection",
            "depends_on": None,
            "payload_template": json.dumps({
                "doctype": "Quality Inspection",
                "inspection_type": "In Process",
                "item_code": "{{compound_ref}}",
                "sample_size": "{{sample_weight}}",
                "accepted": 1
            })
        },
        {
            "action_id": "transfer_to_store",
            "action_type": "create_doc",
            "target_doctype": "Stock Entry",
            "depends_on": "create_quality_inspection",
            "condition": "status == 'Accepted'",
            "payload_template": json.dumps({
                "doctype": "Stock Entry",
                "company": "Shree Polymer Products",
                "stock_entry_type": "Material Transfer",
                "from_warehouse": "{{from_warehouse}}",
                "to_warehouse": "{{to_warehouse}}",
                "items": [{
                    "item_code": "{{compound_ref}}",
                    "qty": "{{sample_weight}}",
                    "from_warehouse": "{{from_warehouse}}",
                    "to_warehouse": "{{to_warehouse}}"
                }]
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
            "sync_strategy": "Ops Only"  # New process - stays in ERP
        })
    else:
        template = frappe.get_doc("Console Process Template", "COMPOUND_DEVIATION")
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
                "company": "Shree Polymer Products",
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
                "company": "Shree Polymer Products",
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
