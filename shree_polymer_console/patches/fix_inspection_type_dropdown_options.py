"""Re-seed the Line / Patrol / Lot Inspection process templates so the
Inspection Type step (idx 3) only shows its own type.

Before: each of the three templates exposed all three options in the
        Inspection Type select. Operators could open the Line Inspection
        process and pick "Lot Inspection" from the dropdown.

After:  each template's dropdown is filtered to its own type.

Idempotent: re-running the upsert with the same data is a no-op.
"""

import frappe


# Process_code -> human label used by the select.
TEMPLATES = {
    "LINE_INSPECTION":   ("Line Inspection",   "LINE_INSPECTION"),
    "PATROL_INSPECTION": ("Patrol Inspection", "PATROL_INSPECTION"),
    "LOT_INSPECTION":    ("Lot Inspection",    "LOT_INSPECTION"),
}


def _step_settings(label, value):
    import json
    return json.dumps({
        "input_type": "select",
        "options": [{"label": label, "value": value}],
        "required": True,
    })


def execute():
    for process_code, (label, value) in TEMPLATES.items():
        if not frappe.db.exists("Console Process Template", process_code):
            print(f"  [fix_inspection_type_dropdown_options] {process_code!r}: not present, skipping")
            continue

        # Find the Inspection Type step (idx 3) on this template.
        step_name = frappe.db.get_value(
            "Console Process Step",
            {
                "parent": process_code,
                "parenttype": "Console Process Template",
                "idx": 3,
                "label": "Inspection Type",
            },
            "name",
        )
        if not step_name:
            print(f"  [fix_inspection_type_dropdown_options] {process_code!r}: idx-3 Inspection Type step not found, skipping")
            continue

        frappe.db.set_value(
            "Console Process Step",
            step_name,
            "settings",
            _step_settings(label, value),
            update_modified=False,
        )
        print(f"  [fix_inspection_type_dropdown_options] {process_code!r}: filtered to single option [{label}]")

    frappe.db.commit()
    print("  [fix_inspection_type_dropdown_options] cleanup complete")
