import frappe


def execute():
    frappe.db.delete(
        "Console Payload Action",
        {
            "parent": "CUT_BIT_TRANSFER",
            "action_id": "retire_source_mapping",
        },
    )
    frappe.db.commit()
