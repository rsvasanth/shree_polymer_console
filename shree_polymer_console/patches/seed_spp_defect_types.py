# Copyright (c) 2026, Shree Polymer Products and contributors
# For license information, please see license.txt
"""Bootstrap-seed the canonical SPP defect type master on a FRESH Console install.

Authoritative source is Ops (`shree_polymer_ops.api.get_spp_defect_types`).
On a normal site, sync_handler will pull defect types from Ops and populate
`Console SPP Defect Type` directly — this patch is NOT required for that
flow to work.

This patch exists for the offline / cold-start case (dev bench without Ops
connectivity, or a fresh staging site). It only seeds when the Console
table is empty — once Ops sync has populated it, this patch is a no-op.

Source list: smart_screens/quality_inspection_entry/quality_inspection_entry.js,
13 default + 24 additional defect categories. Two known typos in legacy
enums are corrected here (DIPRESSION → DEPRESSION, BONDING FALUIRE →
BONDING FAILURE).

Idempotent: no-op when table is non-empty; safe to run repeatedly.
"""

import frappe

# (defect_code, defect_label, defect_alias, defect_category, is_default)
# - defect_code: stable identifier (used as primary key via autoname=field)
# - defect_label: human-readable label shown on the shop-floor screen
# - defect_alias: short tag preserved for continuity with legacy labels
# - is_default: 1 = part of the 13-defect set used by Line/Patrol/Lot/Incoming
#               by default; 0 = available only via per-item override or Final
#               Visual templates.

DEFECT_TYPES = [
    # The 13 defaults — apply to all moulding-stage inspections
    ("FLOW",                "Flow Mark",              "FL",   "Visual",      1),
    ("BUBBLE",              "Bubble / Blister",       "BU/BL","Visual",      1),
    ("CUTMARK",             "Cut Mark",               "CU",   "Visual",      1),
    ("DEFLASH",             "Deflash",                "DF",   "Visual",      1),
    ("RIB",                 "Rib",                    "",     "Visual",      1),
    ("FOREIGN_PARTICLE",    "Foreign Particle",       "FP",   "Visual",      1),
    ("UNDER_FILL",          "Under Fill",             "UF",   "Visual",      1),
    ("DEPRESSION",          "Depression",             "DP",   "Visual",      1),
    ("UNDER_CURE",          "Under Cure",             "UC",   "Functional",  1),
    ("SURFACE_DEFECT",      "Surface Defect",         "SD",   "Visual",      1),
    ("OVER_CURE",           "Over Cure / Fast Cure",  "OC",   "Functional",  1),
    ("BURST_TEAR",          "Burst / Tear",           "",     "Visual",      1),
    ("BLACK_MARK",          "Black Mark",             "",     "Visual",      1),

    # 24 additional — Final Visual + per-item override use
    ("TOOL_MARK",           "Tool Mark",              "TL",   "Visual",      0),
    ("BONDING_FAILURE",     "Bonding Failure",        "BF",   "Functional",  0),
    ("THREAD",              "Thread",                 "",     "Material",    0),
    ("OVER_TRIM",           "Over Trim",              "OT",   "Visual",      0),
    ("MOULD_DAMAGE",        "Mould Damage",           "MD",   "Material",    0),
    ("WOOD_PARTICLE",       "Wood Particle",          "",     "Material",    0),
    ("WASHER_VISIBLE",      "Washer Visible",         "WV",   "Visual",      0),
    ("DISPERS_PROBLEM",     "Dispersion Problem",     "DP2",  "Material",    0),
    ("THK_UNDERSIZE",       "Thickness Undersize",    "",     "Dimensional", 0),
    ("THK_OVERSIZE",        "Thickness Oversize",     "",     "Dimensional", 0),
    ("ID_UNDERSIZE",        "ID Undersize",           "",     "Dimensional", 0),
    ("ID_OVERSIZE",         "ID Oversize",            "",     "Dimensional", 0),
    ("OD_UNDERSIZE",        "OD Undersize",           "",     "Dimensional", 0),
    ("OD_OVERSIZE",         "OD Oversize",            "",     "Dimensional", 0),
    ("IMPRESSION_MARK",     "Impression Mark",        "IM",   "Visual",      0),
    ("WELD_LINE",           "Weld Line",              "",     "Visual",      0),
    ("BEND",                "Bend",                   "",     "Dimensional", 0),
    ("PIN_HOLE",            "Pin Hole",               "",     "Visual",      0),
    ("BACKRIND",            "Backrind",               "",     "Visual",      0),
    ("BONDING_BUBBLE",      "Bonding Bubble",         "",     "Functional",  0),
    ("PARTING_LINE_CUTMARK","Parting Line Cut Mark",  "",     "Visual",      0),
    ("MOULD_RUST",          "Mould Rust",             "",     "Material",    0),
    ("STAIN",               "Stain Issue",            "",     "Visual",      0),
    ("STRETCH_TEST",        "Stretch Test",           "",     "Functional",  0),
]


def execute():
    if not frappe.db.table_exists("Console SPP Defect Type"):
        print("  [seed_spp_defect_types] DocType table missing — skipping (run after pass-1 migration).")
        return

    # Option-C bootstrap: only seed when the table is empty. Once Ops sync
    # populates this table, this patch becomes a no-op forever.
    existing = frappe.db.count("Console SPP Defect Type")
    if existing:
        print(f"  [seed_spp_defect_types] {existing} rows already present — bootstrap skipped (Ops sync owns this master).")
        return

    created = 0
    skipped = 0
    for code, label, alias, category, is_default in DEFECT_TYPES:
        if frappe.db.exists("Console SPP Defect Type", code):
            skipped += 1
            continue

        doc = frappe.get_doc({
            "doctype": "Console SPP Defect Type",
            "defect_code": code,
            "defect_label": label,
            "defect_alias": alias,
            "defect_category": category,
            "is_active": 1,
        })
        doc.insert(ignore_permissions=True)
        created += 1

    frappe.db.commit()
    print(f"  [seed_spp_defect_types] created={created} skipped={skipped} total={len(DEFECT_TYPES)}")
