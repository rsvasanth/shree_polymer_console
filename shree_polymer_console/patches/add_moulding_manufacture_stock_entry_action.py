"""Phase 2b: declare the Ops Manufacture Stock Entry for Moulding Production.

Legacy MPE.make_stock_entry creates a BOM-driven Manufacture Stock Entry
(consume the produce-item BOM, yield the moulded FG batch). Port that to the
generic Ops engine as a create_doc -> Stock Entry action on the
MOULDING_PRODUCTION_ENTRY template (interlock option A: submit immediately).

The SE items (one compound consume row per scanned bin from batch_details +
the moulded FG produce row) and warehouses are assembled by
_normalise_moulding_production_payload at build time. Also declares the
empty-bin return Asset Movement (legacy update_bins -> make_asset_movement):
each emptied normal bin's Asset moves from the moulding location back home.
Idempotent.
"""

import json

import frappe

_MANUFACTURE_SE_PAYLOAD = {
    "doctype": "Stock Entry",
    "stock_entry_type": "Manufacture",
    "purpose": "Manufacture",
    "company": "{{config.company}}",
    "from_warehouse": "{{manufacture_se.source_warehouse}}",
    "to_warehouse": "{{manufacture_se.fg_warehouse}}",
    "fg_completed_qty": "{{manufacture_se.fg_completed_qty}}",
    "items": "{{manufacture_se.items}}",
    "__submit": True,
}

_BIN_RETURN_AM_PAYLOAD = {
    "doctype": "Asset Movement",
    "purpose": "Transfer",
    "company": "{{config.company}}",
    "transaction_date": "{{moulding_asset_movement.transaction_date}}",
    "assets": "{{moulding_asset_movement.assets}}",
    "__submit": True,
}


def _upsert_action(doc, action_id, target_doctype, condition, payload):
    action = next((a for a in doc.actions if a.action_id == action_id), None)
    if not action:
        action = doc.append("actions", {})
    action.action_id = action_id
    action.action_type = "create_doc"
    action.target_doctype = target_doctype
    action.condition = condition
    action.payload_template = json.dumps(payload)


def execute():
    code = "MOULDING_PRODUCTION_ENTRY"
    if not frappe.db.exists("Console Process Template", code):
        return
    doc = frappe.get_doc("Console Process Template", code)
    _upsert_action(doc, "ops_moulding_stock_entry", "Stock Entry",
                   "target_system == 'Ops' and (fg_completed_qty or 0) > 0",
                   _MANUFACTURE_SE_PAYLOAD)
    _upsert_action(doc, "ops_moulding_bin_return", "Asset Movement",
                   "target_system == 'Ops' and (has_empty_bins or 0) > 0",
                   _BIN_RETURN_AM_PAYLOAD)
    for idx, a in enumerate(doc.actions, start=1):
        a.idx = idx
    # Tolerate stale master links on the template (e.g. a missing entry_role)
    # so the action change applies regardless of unrelated data drift.
    doc.flags.ignore_links = True
    doc.save(ignore_permissions=True)
    frappe.db.commit()
