import json

import frappe


def execute():
    if not frappe.db.exists("Console Process Template", "SHEETING_PROCESS"):
        return

    template = frappe.get_doc("Console Process Template", "SHEETING_PROCESS")

    for action in template.actions:
        if action.action_id == "ops_sheeting_entry":
            payload = json.loads(action.payload_template or "{}")
            if payload.get("items") != "{{stock_entry_data.items}}":
                payload["items"] = "{{stock_entry_data.items}}"
                frappe.db.set_value(
                    "Console Payload Action",
                    action.name,
                    "payload_template",
                    json.dumps(payload),
                    update_modified=False,
                )

        if action.action_id == "legacy_material_transfer":
            payload = json.loads(action.payload_template or "{}")
            legacy_payload = (
                payload
                .setdefault("kwargs", {})
                .setdefault("payload", {})
            )
            if legacy_payload.get("items") != "{{legacy_payload.items}}":
                legacy_payload["items"] = "{{legacy_payload.items}}"
                frappe.db.set_value(
                    "Console Payload Action",
                    action.name,
                    "payload_template",
                    json.dumps(payload),
                    update_modified=False,
                )

    frappe.db.commit()
