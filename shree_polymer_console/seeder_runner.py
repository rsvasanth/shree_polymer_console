"""
Bench-runnable seeder for COMPOUND_INSPECTION process template.
Run: bench --site smartscreen.local execute shree_polymer_console.seeder_runner.run_compound_inspection_seed
"""
import frappe
import json


def run_compound_inspection_seed():
    """Update COMPOUND_INSPECTION process template: SE first (Accepted), QI second (always)."""

    # Ensure template metadata is correct
    if frappe.db.exists("Console Process Template", "COMPOUND_INSPECTION"):
        frappe.db.set_value("Console Process Template", "COMPOUND_INSPECTION", {
            "source_warehouse": "Compound Inspection - SPP INDIA",
            "target_warehouse": "U3-Store - SPP INDIA",
            "sync_strategy": "Both (Parallel)",
        })
        print("  ✅ Console Process Template metadata updated")
    else:
        print("  ⚠️  COMPOUND_INSPECTION template not found — run full seeder first")
        return

    # Action definitions: SE first (idx=1), QI second (idx=2)
    templates = {
        "transfer_to_store": {
            "idx": 1,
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
        "create_quality_inspection": {
            "idx": 2,
            "action_type": "create_doc",
            "target_doctype": "Quality Inspection",
            "depends_on": None,
            "condition": None,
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
    }

    existing_rows = frappe.db.get_all(
        "Console Payload Action",
        filters={"parent": "COMPOUND_INSPECTION"},
        fields=["name", "action_id"]
    )
    existing_map = {r["action_id"]: r["name"] for r in existing_rows}

    for action_id, tpl in templates.items():
        if action_id in existing_map:
            frappe.db.set_value("Console Payload Action", existing_map[action_id], {
                "idx": tpl["idx"],
                "action_type": tpl["action_type"],
                "target_doctype": tpl["target_doctype"],
                "depends_on": tpl["depends_on"],
                "condition": tpl.get("condition"),
                "payload_template": tpl["payload_template"],
            })
            print(f"  ✅ Updated: {action_id} (idx={tpl['idx']})")
        else:
            print(f"  ⚠️  Action not found, skipping insert: {action_id}")

    frappe.db.commit()
    print("\n✅ COMPOUND_INSPECTION seeding complete")

    # Verification
    rows = frappe.db.get_all(
        "Console Payload Action",
        filters={"parent": "COMPOUND_INSPECTION"},
        fields=["idx", "action_id", "depends_on"],
        order_by="idx asc"
    )
    print("\nFinal state:")
    for r in rows:
        print(f"  [{r.idx}] {r.action_id} | depends_on={r.depends_on}")
