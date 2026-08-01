"""Recalculate avg_blank_wtproduct_gms and one_no_qty_equal_kgs for all
Console Mould Specifications.

The Console Mould Specification controller was a no-op (pass), so
avg_blank_wtproduct_gms was never computed from the blank_specifications
child rows even though all input data (wtpiece_min/max_gms, no_of_piece,
noof_cavities, pot_residue) was present. This patch runs the exact same
formula as the legacy MouldSpecification.validate() against all specs that
have blank_specifications rows but avg_blank_wtproduct_gms = 0.
"""
import frappe
from frappe.utils import flt


def execute():
    specs = frappe.get_all(
        "Console Mould Specification",
        filters=[["avg_blank_wtproduct_gms", "in", [0, None, ""]]],
        fields=["name"],
        ignore_permissions=True,
    )
    updated = 0
    skipped = 0
    for row in specs:
        try:
            doc = frappe.get_doc("Console Mould Specification", row.name)
            if not doc.blank_specifications:
                skipped += 1
                continue
            # Run the same validate logic the controller now has
            doc.run_method("validate")
            doc.save(ignore_permissions=True)
            updated += 1
        except Exception as e:
            frappe.log_error(
                f"recalculate_mould_spec: skipped {row.name}: {e}",
                "Patch: recalculate_mould_spec_avg_blank_weight",
            )
            skipped += 1
    frappe.db.commit()
    print(f"  ✅ Recalculated avg_blank_wtproduct_gms for {updated} Console Mould Specs "
          f"({skipped} skipped — no blank_specifications)")
