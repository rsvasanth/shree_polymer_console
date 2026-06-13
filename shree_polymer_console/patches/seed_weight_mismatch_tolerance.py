"""Seed per-process weight tolerance configuration for Console processes.

Each process that handles physical weight (Deflash Dispatch, Deflash Receiving,
U1 Transit, etc.) has a tolerance_kg threshold. When the operator's observed
weight differs from the system weight by more than this tolerance, a
Console Weight Mismatch Tracker entry is created automatically.

Default tolerances:
  - DEFLASH_DISPATCH    : 0.05 Kg  (50g — legacy convention)
  - DEFLASH_RECEIVING   : 0.05 Kg  (50g)
  - U1_DISPATCH         : 0.10 Kg  (100g — longer transit, more variance)
  - U1_RECEIVE          : 0.10 Kg  (100g)

The tolerance is stored in Console Process Template.custom_config as JSON:
  {"weight_tolerance_kg": 0.05, "weight_mismatch_enabled": true}

Idempotent: only writes when the value is absent or differs.
"""

import json

import frappe


TOLERANCE_CONFIG = {
    "DEFLASH_DISPATCH": {
        "weight_tolerance_kg": 0.05,
        "weight_mismatch_enabled": True,
        "description": "Deflash Dispatch — U2-Store to vendor. Default 50g tolerance.",
    },
    "DEFLASH_RECEIVING": {
        "weight_tolerance_kg": 0.05,
        "weight_mismatch_enabled": True,
        "description": "Deflash Receiving — vendor back to U2-Store. Default 50g tolerance.",
    },
    "U1_DISPATCH": {
        "weight_tolerance_kg": 0.10,
        "weight_mismatch_enabled": True,
        "description": "U1 Dispatch — U2-Store to transit. Default 100g tolerance (longer transit).",
    },
    "U1_RECEIVE": {
        "weight_tolerance_kg": 0.10,
        "weight_mismatch_enabled": True,
        "description": "U1 Receive — transit to U1-Store. Default 100g tolerance (longer transit).",
    },
}


def _load_config(existing_config_str):
    """Parse existing custom_config JSON, returning a mutable dict."""
    if not existing_config_str:
        return {}
    try:
        val = json.loads(existing_config_str)
        return val if isinstance(val, dict) else {}
    except (json.JSONDecodeError, TypeError):
        return {}


def _save_config(doc, config):
    """Write config dict to custom_config and save (ignore_links + ignore_permissions)."""
    doc.custom_config = json.dumps(config, separators=(",", ":"))
    doc.flags.ignore_links = True
    doc.flags.ignore_mandatory = True
    doc.save(ignore_permissions=True)


def execute():
    updated = 0
    skipped = 0

    for process_code, tolerance_data in TOLERANCE_CONFIG.items():
        if not frappe.db.exists("Console Process Template", process_code):
            print(f"  [seed_weight_mismatch_tolerance] {process_code}: template not found — skipping")
            skipped += 1
            continue

        doc = frappe.get_doc("Console Process Template", process_code)
        config = _load_config(doc.custom_config)

        # Only update if the key is absent or the value changed
        current = config.get("weight_tolerance_kg")
        target = tolerance_data["weight_tolerance_kg"]
        if current == target and config.get("weight_mismatch_enabled") == tolerance_data["weight_mismatch_enabled"]:
            print(f"  [seed_weight_mismatch_tolerance] {process_code}: already configured — skipping")
            skipped += 1
            continue

        config["weight_tolerance_kg"] = target
        config["weight_mismatch_enabled"] = tolerance_data["weight_mismatch_enabled"]
        config["_weight_tolerance_note"] = tolerance_data["description"]

        _save_config(doc, config)
        print(f"  [seed_weight_mismatch_tolerance] {process_code}: tolerance = {target} Kg")
        updated += 1

    frappe.db.commit()
    print(f"  [seed_weight_mismatch_tolerance] done — updated={updated} skipped={skipped}")
