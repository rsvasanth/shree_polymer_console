"""Restore legacy-parity Ops actions for production inspections.

Some cloud sites can carry stale Console Process Template rows from the earlier
Lot-only consolidation patch. Force Line/Patrol back to draft rejection Stock
Entries, and Lot back to submitting those drafts plus its own rejection.
"""

import json

import frappe


def _json(value):
    return json.dumps(value, separators=(",", ":"))


def _set_action(doc, action_id, action_type, target_doctype, condition, payload):
    action = next((row for row in doc.actions if row.action_id == action_id), None)
    if not action:
        action = doc.append("actions", {})
    action.action_id = action_id
    action.action_type = action_type
    action.target_doctype = target_doctype
    action.condition = condition
    action.payload_template = _json(payload)


def _save(doc):
    for idx, action in enumerate(doc.actions, start=1):
        action.idx = idx
    doc.flags.ignore_links = True
    doc.save(ignore_permissions=True)


def _line_patrol_payload(kind):
    return {
        "doctype": "Stock Entry",
        "stock_entry_type": "Material Transfer",
        "purpose": "Material Transfer",
        "company": "{{config.company}}",
        "items": "{{%s_rejection_se.items}}" % kind,
        "referenceid": "{{reference_id}}",
        "__submit": False,
    }


def _restore_inprocess_template(process_code, kind):
    if not frappe.db.exists("Console Process Template", process_code):
        return
    doc = frappe.get_doc("Console Process Template", process_code)
    _set_action(
        doc,
        "ops_rejection_stock_entry",
        "create_doc",
        "Stock Entry",
        "target_system == 'Ops' and (has_%s_rejection or 0) > 0" % kind,
        _line_patrol_payload(kind),
    )
    _save(doc)


def _restore_lot_template():
    if not frappe.db.exists("Console Process Template", "LOT_INSPECTION"):
        return
    doc = frappe.get_doc("Console Process Template", "LOT_INSPECTION")
    _set_action(
        doc,
        "ops_submit_line_draft",
        "update_doc",
        "Stock Entry",
        "target_system == 'Ops' and (has_line_draft or 0) > 0",
        {
            "name": "{{line_rejection_update.name}}",
            "values": "{{line_rejection_update.values}}",
            "__submit": True,
        },
    )
    _set_action(
        doc,
        "ops_submit_patrol_draft",
        "update_doc",
        "Stock Entry",
        "target_system == 'Ops' and (has_patrol_draft or 0) > 0",
        {
            "name": "{{patrol_rejection_update.name}}",
            "values": "{{patrol_rejection_update.values}}",
            "__submit": True,
        },
    )
    _set_action(
        doc,
        "ops_rejection_stock_entry",
        "create_doc",
        "Stock Entry",
        "target_system == 'Ops' and (has_lot_rejection or 0) > 0",
        {
            "doctype": "Stock Entry",
            "stock_entry_type": "Material Transfer",
            "purpose": "Material Transfer",
            "company": "{{config.company}}",
            "items": "{{lot_rejection_se.items}}",
            "referenceid": "{{reference_id}}",
            "__submit": True,
        },
    )
    _save(doc)


def execute():
    _restore_inprocess_template("LINE_INSPECTION", "line")
    _restore_inprocess_template("PATROL_INSPECTION", "patrol")
    _restore_lot_template()
    frappe.db.commit()
