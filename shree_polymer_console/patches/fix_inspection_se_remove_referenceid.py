"""Remove `referenceid` from inspection rejection Stock Entry payload templates.

Stock Entry does not have a `referenceid` column (only Work Order has it).
The `_create_doc` idempotency check in Ops runs:
  WHERE referenceid = '<value>'
which raises (1054, "Unknown column 'referenceid' in 'WHERE'") and fails
the entire inspection Ops leg.

Idempotency for inspection rejection SEs is handled by
Console SPP QC Inspection.stock_entry_reference (captured from the step
result), not by a referenceid column on Stock Entry itself.
"""
import json
import frappe


def _remove_referenceid(payload_template_str):
    try:
        p = json.loads(payload_template_str)
        p.pop("referenceid", None)
        return json.dumps(p, separators=(",", ":"))
    except Exception:
        return payload_template_str


def _fix_template(process_code, action_id):
    if not frappe.db.exists("Console Process Template", process_code):
        return
    doc = frappe.get_doc("Console Process Template", process_code)
    for action in doc.actions:
        if action.action_id == action_id and action.payload_template:
            cleaned = _remove_referenceid(action.payload_template)
            if cleaned != action.payload_template:
                action.payload_template = cleaned
    doc.flags.ignore_links = True
    doc.save(ignore_permissions=True)
    print(f"  ✅ Fixed {process_code}.{action_id} — removed referenceid")


def execute():
    _fix_template("LINE_INSPECTION", "ops_rejection_stock_entry")
    _fix_template("PATROL_INSPECTION", "ops_rejection_stock_entry")
    _fix_template("LOT_INSPECTION", "ops_rejection_stock_entry")
    frappe.db.commit()
