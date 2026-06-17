# Copyright (c) 2026, Shree Polymer Products and contributors
# For license information, please see license.txt

"""One-time bootstrap for Console Product Mould Definition.

The clean, ordered finishing-operation sequences are the legacy BOMs. This
loader takes the extracted seed (a list of
{product, source_bom, operations:[ordered finishing ops]}) and creates a
product-level (mould-blank) Product Mould Definition for each.

Idempotent: skips a product that already has a (product, mould-blank)
definition, and skips products/operations that don't exist on Console.

Extract step (run on the legacy site) writes the JSON consumed here:
    SELECT default-active-BOM operations per item, keep only finishing ops
    (drop mixing / moulding / deflashing / packing / batch / sheet and the
    terminal Final Visual Inspection + PDIR), preserve idx order.
"""

import json

import frappe


def load_from_json(path):
    """Create Product Mould Definitions from an extracted seed JSON file."""
    with open(path) as f:
        seed = json.load(f)

    created = 0
    skipped_no_item = 0
    skipped_exists = 0
    skipped_no_ops = 0

    for entry in seed:
        product = entry.get("product")
        if not product or not frappe.db.exists("Console Item", product):
            skipped_no_item += 1
            continue

        # Idempotent: one product-level (mould-blank) definition per product
        if frappe.db.get_value(
            "Console Product Mould Definition",
            {"product": product, "mould": ""},
            "name",
        ):
            skipped_exists += 1
            continue

        # Keep only operations that exist as Console Operation, preserve order
        ops = [
            op for op in entry.get("operations", [])
            if frappe.db.exists("Console Operation", op)
        ]
        if not ops:
            skipped_no_ops += 1
            continue

        doc = frappe.get_doc({
            "doctype": "Console Product Mould Definition",
            "product": product,
            "mould": "",
            "is_active": 1,
            "seeded_from_bom": 1,
            "source_bom": entry.get("source_bom"),
            "operations": [{"operation": op, "is_mandatory": 1} for op in ops],
        })
        doc.insert(ignore_permissions=True)
        created += 1

    frappe.db.commit()
    summary = {
        "created": created,
        "skipped_exists": skipped_exists,
        "skipped_no_item": skipped_no_item,
        "skipped_no_ops": skipped_no_ops,
        "total": len(seed),
    }
    print(f"[finishing_pmd_seeder] {summary}")
    return summary
