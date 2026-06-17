# Copyright (c) 2026, Shree Polymer Products and contributors
# For license information, please see license.txt

"""One-time bootstrap for Console Product Mould Definition.

PMD is the superset / evolution of Console Mould Specification, keyed by mould.
This loader creates one PMD per Mould Specification:

  - moulding parameters + blank specifications are copied from the Mould Spec
  - the ordered finishing operations are attached from the product's BOM
    (passed in via an extracted product -> [ordered finishing ops] JSON map)

Idempotent: skips a mould that already has a definition; skips operations that
don't exist as Console Operation. Mould Specification is left untouched (the
live consumers still read it during the transition).
"""

import json

import frappe

# Mould Spec scalar fields copied verbatim into the PMD superset.
_PHYSICS_FIELDS = [
    "mould_ref", "spp_ref", "compound_code", "mould_status", "naming_id",
    "is_active", "noof_cavities", "cure_time", "no_of_piece",
    "no_of_cavity_per_blank", "shell_weight", "pot_residue",
    "avg_blank_wtproduct_gms", "wtpiece_avg_gms", "one_no_qty_equal_kgs",
    "wtlift_avg_gms",
]

_CHILD_STRIP = {
    "name", "parent", "parentfield", "parenttype", "idx", "creation",
    "modified", "modified_by", "owner", "docstatus",
}


def _load_ops_map(ops_json_path):
    """product -> [ordered finishing ops] from the extracted seed JSON."""
    if not ops_json_path:
        return {}
    with open(ops_json_path) as f:
        return {s["product"]: (s.get("operations") or [], s.get("source_bom"))
                for s in json.load(f)}


def load_from_mould_specs(ops_json_path=None):
    """Create one PMD per Console Mould Specification, copying physics + blank
    specs and attaching finishing operations from the BOM-ops map."""
    ops_map = _load_ops_map(ops_json_path)

    created = 0
    skipped_exists = 0
    with_ops = 0
    without_ops = 0

    for ms_name in frappe.get_all("Console Mould Specification", pluck="name"):
        ms = frappe.get_doc("Console Mould Specification", ms_name)
        if not ms.mould_ref:
            continue

        if frappe.db.get_value(
            "Console Product Mould Definition", {"mould_ref": ms.mould_ref}, "name"
        ):
            skipped_exists += 1
            continue

        pmd = frappe.new_doc("Console Product Mould Definition")
        for f in _PHYSICS_FIELDS:
            pmd.set(f, ms.get(f))

        # Copy blank specifications child rows verbatim
        for row in (ms.get("blank_specifications") or []):
            data = {k: v for k, v in row.as_dict().items() if k not in _CHILD_STRIP}
            pmd.append("blank_specifications", data)

        # Attach finishing operations from the product's BOM
        ops, source_bom = ops_map.get(ms.spp_ref, ([], None))
        ops = [op for op in ops if frappe.db.exists("Console Operation", op)]
        for op in ops:
            pmd.append("operations", {"operation": op, "is_mandatory": 1})
        if ops:
            pmd.seeded_from_bom = 1
            pmd.source_bom = source_bom
            with_ops += 1
        else:
            without_ops += 1

        pmd.insert(ignore_permissions=True)
        created += 1

    frappe.db.commit()
    summary = {
        "created": created,
        "skipped_exists": skipped_exists,
        "with_operations": with_ops,
        "without_operations": without_ops,
    }
    print(f"[finishing_pmd_seeder] {summary}")
    return summary
