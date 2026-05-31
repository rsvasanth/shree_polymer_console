"""Phase 2: declare the Ops rejection Stock Entry for production inspections.

Legacy Inspection Entry.on_submit creates a Material Transfer of the rejected
weight (Kg) from the unit-2 store to the moulding-rejection warehouse. Port
that to the generic Ops engine by declaring a create_doc → Stock Entry action
on the Line/Patrol/Lot inspection templates, so Ops produces the same movement
on its own ledger (interlock option A: submit immediately).

Warehouse mapping (confirmed):
  U2-Store          -> Unit-2 Store - SPP
  Moulding Rejection -> F1 - Rejection - SPP

Idempotent: re-running overwrites the action in place.
"""

import json

import frappe

OPS_SOURCE_WAREHOUSE = "Unit-2 Store - SPP"
OPS_REJECTION_WAREHOUSE = "F1 - Rejection - SPP"

_REJECTION_SE_PAYLOAD = {
    "doctype": "Stock Entry",
    "stock_entry_type": "Material Transfer",
    "purpose": "Material Transfer",
    "company": "{{config.company}}",
    "from_warehouse": OPS_SOURCE_WAREHOUSE,
    "to_warehouse": OPS_REJECTION_WAREHOUSE,
    "items": [
        {
            "item_code": "{{production_item}}",
            "s_warehouse": OPS_SOURCE_WAREHOUSE,
            "t_warehouse": OPS_REJECTION_WAREHOUSE,
            "qty": "{{total_rejected_qty_kg}}",
            "transfer_qty": "{{total_rejected_qty_kg}}",
            "uom": "Kg",
            "stock_uom": "Kg",
            "conversion_factor": 1,
            "allow_zero_valuation_rate": 1,
            "use_serial_batch_fields": 1,
        }
    ],
    "__submit": True,
}


def execute():
    for code in ("LINE_INSPECTION", "PATROL_INSPECTION", "LOT_INSPECTION"):
        if not frappe.db.exists("Console Process Template", code):
            continue
        doc = frappe.get_doc("Console Process Template", code)
        action = next((a for a in doc.actions if a.action_id == "ops_rejection_stock_entry"), None)
        if not action:
            action = doc.append("actions", {})
        action.action_id = "ops_rejection_stock_entry"
        action.action_type = "create_doc"
        action.target_doctype = "Stock Entry"
        action.condition = "target_system == 'Ops' and (total_rejected_qty_kg or 0) > 0"
        action.payload_template = json.dumps(_REJECTION_SE_PAYLOAD)
        for idx, a in enumerate(doc.actions, start=1):
            a.idx = idx
        doc.save(ignore_permissions=True)
    frappe.db.commit()
