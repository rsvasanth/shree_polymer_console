"""Move the inspection rejection Stock Entry to Lot Inspection (consolidated).

The rejected moulded FG belongs to the MPE FG batch (T<lot>), which only exists
after moulding. So Line/Patrol can't emit a valid rejection SE at their own
submit time. This patch:

  - removes the per-inspection ops_rejection_stock_entry action from
    LINE_INSPECTION and PATROL_INSPECTION;
  - sets LOT_INSPECTION's ops_rejection_stock_entry to build ONE consolidated
    rejection SE (items assembled by _normalise_lot_inspection_payload), batched
    to T<lot> and submitted — the declarative port of legacy
    submit_inspection_stock_entry_immediately.

Idempotent.
"""

import json

import frappe

_LOT_REJECTION_SE_PAYLOAD = {
    "doctype": "Stock Entry",
    "stock_entry_type": "Material Transfer",
    "purpose": "Material Transfer",
    "company": "{{config.company}}",
    "from_warehouse": "Unit-2 Store - SPP",
    "to_warehouse": "F1 - Rejection - SPP",
    "items": "{{lot_rejection_se.items}}",
    "__submit": True,
}


def _save(doc):
    for idx, a in enumerate(doc.actions, start=1):
        a.idx = idx
    doc.flags.ignore_links = True
    doc.save(ignore_permissions=True)


def execute():
    if frappe.db.exists("Console Process Template", "LOT_INSPECTION"):
        doc = frappe.get_doc("Console Process Template", "LOT_INSPECTION")
        action = next((a for a in doc.actions if a.action_id == "ops_rejection_stock_entry"), None)
        if not action:
            action = doc.append("actions", {})
        action.action_id = "ops_rejection_stock_entry"
        action.action_type = "create_doc"
        action.target_doctype = "Stock Entry"
        action.condition = "target_system == 'Ops' and (has_lot_rejection or 0) > 0"
        action.payload_template = json.dumps(_LOT_REJECTION_SE_PAYLOAD)
        _save(doc)

    for code in ("LINE_INSPECTION", "PATROL_INSPECTION"):
        if not frappe.db.exists("Console Process Template", code):
            continue
        doc = frappe.get_doc("Console Process Template", code)
        before = len(doc.actions)
        doc.set("actions", [a for a in doc.actions if a.action_id != "ops_rejection_stock_entry"])
        if len(doc.actions) != before:
            _save(doc)

    frappe.db.commit()
