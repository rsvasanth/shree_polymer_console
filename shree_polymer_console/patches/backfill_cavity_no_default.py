"""One-off backfill: default cavity_no=1 on Compound family Console Inspection
records that pre-date the cavity_no scan-time field.

Context: cavity_no was added to Console Inspection in the moulding-cavity wiring
work that retired the Bridge-side default-to-1 fallback. Existing rows from
before that change have NULL/0 cavity_no, which would otherwise look invalid
in the audit trail. We default them to 1 (matches the Bridge fallback behaviour
they were submitted under) and log how many rows were touched.

Idempotent: a re-run finds no NULL/0 rows and updates nothing.
"""

import frappe


def execute():
    affected = frappe.db.sql(
        """
        UPDATE `tabConsole Inspection`
           SET cavity_no = 1
         WHERE process_code IN ('COMPOUND_INSPECTION', 'COMPOUND_DEVIATION')
           AND (cavity_no IS NULL OR cavity_no = 0)
        """
    )
    # frappe.db.sql returns an empty tuple for UPDATEs; pull the row count from
    # the cursor instead.
    rows_changed = frappe.db.sql(
        "SELECT ROW_COUNT()", as_list=True
    )[0][0] or 0

    if rows_changed:
        frappe.logger().info(
            f"backfill_cavity_no_default: defaulted cavity_no=1 on "
            f"{rows_changed} Console Inspection rows (Compound + Deviation)."
        )
    else:
        frappe.logger().info(
            "backfill_cavity_no_default: no rows needed backfill — already clean."
        )

    frappe.db.commit()
