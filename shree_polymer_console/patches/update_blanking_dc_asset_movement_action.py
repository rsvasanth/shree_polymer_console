import json

import frappe


def execute():
    if not frappe.db.exists("Console Process Template", "BLANKING_DC_ENTRY"):
        return

    doc = frappe.get_doc("Console Process Template", "BLANKING_DC_ENTRY")
    doc.description = "Record compound-filled blanking bins and move bin assets"
    doc.output_doctypes = "Asset Movement"
    doc.sync_strategy = "Both (Parallel)"

    config = {}
    if doc.custom_config:
        try:
            config = json.loads(doc.custom_config) if isinstance(doc.custom_config, str) else doc.custom_config
        except (json.JSONDecodeError, TypeError):
            config = {}
    config.setdefault("item_groups", ["Mat"])
    config.setdefault("asset_source_location", "U3 - Ambattur")
    config.setdefault("asset_target_location", "U2 - Ambattur")
    doc.custom_config = json.dumps(config)

    doc.set("actions", [row for row in doc.actions if row.action_id != "ops_blanking_mt"])

    ops_action = next((row for row in doc.actions if row.action_id == "ops_blanking_asset_movement"), None)
    if not ops_action:
        ops_action = doc.append("actions", {})
    ops_action.action_id = "ops_blanking_asset_movement"
    ops_action.action_type = "create_doc"
    ops_action.target_doctype = "Asset Movement"
    ops_action.condition = "target_system == 'Ops'"
    ops_action.payload_template = json.dumps({
        "doctype": "Asset Movement",
        "company": "{{config.company}}",
        "purpose": "Transfer",
        "transaction_date": "{{asset_movement_data.transaction_date}}",
        "reference_doctype": "Console Blanking DC Entry",
        "reference_name": "{{reference_id}}",
        "assets": "{{asset_movement_data.assets}}",
        "__submit": True,
    })

    legacy_action = next((row for row in doc.actions if row.action_id == "legacy_blanking_dc"), None)
    if not legacy_action:
        legacy_action = doc.append("actions", {})
    legacy_action.action_id = "legacy_blanking_dc"
    legacy_action.action_type = "call_method"
    legacy_action.target_doctype = "Legacy Sync Mapping"
    legacy_action.condition = "target_system == 'Legacy'"
    legacy_action.payload_template = json.dumps({
        "process_type": "BLANKING_DC_ENTRY",
        "reference_id": "{{reference_id}}",
    })

    for idx, action in enumerate(doc.actions, start=1):
        action.idx = idx

    doc.save(ignore_permissions=True)
