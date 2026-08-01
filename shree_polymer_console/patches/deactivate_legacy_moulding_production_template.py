import frappe


def execute():
    """Deactivate stale Moulding Production scaffold.

    MOULDING_PRODUCTION_ENTRY is the canonical moulding production booking
    flow. The older MOULDING_PRODUCTION template pointed at the same UI
    component with an incomplete action set and caused duplicate process
    choices.
    """
    if not frappe.db.exists("Console Process Template", "MOULDING_PRODUCTION"):
        return

    frappe.db.set_value(
        "Console Process Template",
        "MOULDING_PRODUCTION",
        "is_active",
        0,
        update_modified=False,
    )
