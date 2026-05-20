# Copyright (c) 2026, Shree Polymer Products and contributors
# For license information, please see license.txt
"""Bootstrap-seed the 5 stage-default Inspection Templates on a FRESH Console install.

Authoritative source is Ops (`shree_polymer_ops.api.get_spp_inspection_templates`).
This patch only runs when the Console template table is empty — for the
cold-start / offline-dev case. Once Ops sync populates the table, this is
a no-op.

Each seeded template has `item_code = NULL` (stage default — applies to every
item of that inspection type unless an override is added later).

Lookup priority in the controller (post-sync or post-bootstrap, same shape):
  1. (inspection_type, item_code = scanned_item) — specific item override
  2. (inspection_type, item_code = NULL)         — stage default
  3. None found → strict block

Idempotent: no-op when table is non-empty; safe to run repeatedly.

Depends on patches.seed_spp_defect_types having run (defects must exist).
"""

import frappe

# 13 defaults — Line / Patrol / Lot / Incoming
DEFAULT_MOULDING_DEFECTS = [
    "FLOW", "BUBBLE", "CUTMARK", "DEFLASH", "RIB", "FOREIGN_PARTICLE",
    "UNDER_FILL", "DEPRESSION", "UNDER_CURE", "SURFACE_DEFECT",
    "OVER_CURE", "BURST_TEAR", "BLACK_MARK",
]

# 13 defaults + 14 final-visual-specific
FINAL_VISUAL_DEFECTS = DEFAULT_MOULDING_DEFECTS + [
    "BONDING_FAILURE", "MOULD_DAMAGE", "OVER_TRIM", "PIN_HOLE", "BEND",
    "MOULD_RUST", "BACKRIND", "BONDING_BUBBLE", "STAIN", "STRETCH_TEST",
    "WELD_LINE", "THREAD", "PARTING_LINE_CUTMARK", "IMPRESSION_MARK",
]

STAGE_TEMPLATES = [
    ("Line Inspection — Default",          "Line Inspection",          DEFAULT_MOULDING_DEFECTS),
    ("Patrol Inspection — Default",        "Patrol Inspection",        DEFAULT_MOULDING_DEFECTS),
    ("Lot Inspection — Default",           "Lot Inspection",           DEFAULT_MOULDING_DEFECTS),
    ("Incoming Inspection — Default",      "Incoming Inspection",      DEFAULT_MOULDING_DEFECTS),
    ("Final Visual Inspection — Default",  "Final Visual Inspection",  FINAL_VISUAL_DEFECTS),
]


def execute():
    if not frappe.db.table_exists("Console SPP Inspection Template"):
        print("  [seed_spp_default_templates] DocType table missing — skipping.")
        return

    # Option-C bootstrap: only seed when the table is empty. Once Ops sync
    # populates this table, this patch becomes a no-op forever.
    existing = frappe.db.count("Console SPP Inspection Template")
    if existing:
        print(f"  [seed_spp_default_templates] {existing} templates already present — bootstrap skipped (Ops sync owns this master).")
        return

    if not frappe.db.count("Console SPP Defect Type"):
        print("  [seed_spp_default_templates] No defect types seeded yet — "
              "run seed_spp_defect_types first. Skipping.")
        return

    created = 0
    skipped = 0
    for template_name, inspection_type, defect_codes in STAGE_TEMPLATES:
        if frappe.db.exists("Console SPP Inspection Template", template_name):
            skipped += 1
            continue

        # Only seed defects that actually exist in the master
        existing = [
            d for d in defect_codes
            if frappe.db.exists("Console SPP Defect Type", d)
        ]
        missing = set(defect_codes) - set(existing)
        if missing:
            print(f"  [seed_spp_default_templates] WARN — template {template_name!r} "
                  f"missing defect types: {sorted(missing)} (will skip those rows)")

        doc = frappe.get_doc({
            "doctype": "Console SPP Inspection Template",
            "template_name": template_name,
            "inspection_type": inspection_type,
            "item_code": None,
            "is_active": 1,
            "is_default_for_inspection_type": 1,
            "defects": [
                {"defect_type": code} for code in existing
            ],
        })
        doc.insert(ignore_permissions=True)
        created += 1

    frappe.db.commit()
    print(f"  [seed_spp_default_templates] created={created} skipped={skipped}")
