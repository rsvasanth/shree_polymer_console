"""Phase 2b: declare the Ops Manufacture Stock Entry for Moulding Production.

Legacy MPE.make_stock_entry creates a BOM-driven Manufacture Stock Entry
(consume the produce-item BOM, yield the moulded FG batch). Port that to the
generic Ops engine as a create_doc -> Stock Entry action on the
MOULDING_PRODUCTION_ENTRY template (interlock option A: submit immediately).

The SE context (bom_no / fg_completed_qty / warehouses / lot batch) is
assembled by _normalise_moulding_production_payload at build time.

Agile notes (to tune Ops-side): consumption uses BOM explosion rather than
the specific issued-bin batches, and the source/FG warehouses are best-guess
defaults. Idempotent.
"""

import json

import frappe

_MANUFACTURE_SE_PAYLOAD = {
    "doctype": "Stock Entry",
    "stock_entry_type": "Manufacture",
    "purpose": "Manufacture",
    "company": "{{config.company}}",
    "from_bom": 1,
    "bom_no": "{{manufacture_se.bom_no}}",
    "use_multi_level_bom": 1,
    "fg_completed_qty": "{{manufacture_se.fg_completed_qty}}",
    "from_warehouse": "{{manufacture_se.source_warehouse}}",
    "to_warehouse": "{{manufacture_se.fg_warehouse}}",
    "__submit": True,
}


def execute():
    code = "MOULDING_PRODUCTION_ENTRY"
    if not frappe.db.exists("Console Process Template", code):
        return
    doc = frappe.get_doc("Console Process Template", code)
    action = next((a for a in doc.actions if a.action_id == "ops_moulding_stock_entry"), None)
    if not action:
        action = doc.append("actions", {})
    action.action_id = "ops_moulding_stock_entry"
    action.action_type = "create_doc"
    action.target_doctype = "Stock Entry"
    action.condition = "target_system == 'Ops' and (fg_completed_qty or 0) > 0"
    action.payload_template = json.dumps(_MANUFACTURE_SE_PAYLOAD)
    for idx, a in enumerate(doc.actions, start=1):
        a.idx = idx
    # Tolerate stale master links on the template (e.g. a missing entry_role)
    # so the action change applies regardless of unrelated data drift.
    doc.flags.ignore_links = True
    doc.save(ignore_permissions=True)
    frappe.db.commit()
