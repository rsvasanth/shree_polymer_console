"""Seed per-process weight tolerance configuration for Console processes.

Only two processes physically weigh material against system qty and so can
trigger a Console Weight Mismatch Tracker:
  - DEFLASH_DISPATCH : operator weighs at U2 before sending to vendor
  - U1_RECEIVE       : operator weighs at U1 store on receipt from transit

DEFLASH_RECEIVING and U1_DISPATCH intentionally do NOT have a tolerance —
neither involves an operator-side physical weighing step that the system
can reconcile against (vendor-signed return / system-initiated in-transit).

Default tolerances:
  - DEFLASH_DISPATCH : 0.05 Kg  (50g — legacy convention)
  - U1_RECEIVE       : 0.10 Kg  (100g — longer transit, more variance)

The tolerance is stored in Console Process Template.custom_config as JSON:
  {"weight_tolerance_kg": 0.05, "weight_mismatch_enabled": true}

Idempotent: only writes when the value is absent or differs. Also
scrubs stale weight_tolerance_kg / weight_mismatch_enabled keys from
processes that should NOT have a tolerance (older runs of this patch
seeded DEFLASH_RECEIVING and U1_DISPATCH by mistake).
"""

import json

import frappe


TOLERANCE_CONFIG = {
    "DEFLASH_DISPATCH": {
        "weight_tolerance_kg": 0.05,
        "weight_mismatch_enabled": True,
        "description": "Deflash Dispatch — operator weighs at U2 before vendor handoff. 50g tolerance.",
    },
    "U1_RECEIVE": {
        "weight_tolerance_kg": 0.10,
        "weight_mismatch_enabled": True,
        "description": "U1 Receive — operator weighs at U1 store on receipt from transit. 100g tolerance.",
    },
}

# Processes that older runs of this patch erroneously seeded; scrub their
# tolerance keys so they do not appear in Console SPP Settings.
SCRUB_PROCESSES = ("DEFLASH_RECEIVING", "U1_DISPATCH")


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
    scrubbed = 0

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

    # Scrub stale tolerance keys from processes that should not have them
    for process_code in SCRUB_PROCESSES:
        if not frappe.db.exists("Console Process Template", process_code):
            continue
        doc = frappe.get_doc("Console Process Template", process_code)
        config = _load_config(doc.custom_config)
        if not any(k in config for k in ("weight_tolerance_kg", "weight_mismatch_enabled", "_weight_tolerance_note")):
            continue
        for k in ("weight_tolerance_kg", "weight_mismatch_enabled", "_weight_tolerance_note"):
            config.pop(k, None)
        _save_config(doc, config)
        print(f"  [seed_weight_mismatch_tolerance] {process_code}: stale tolerance keys scrubbed")
        scrubbed += 1

    frappe.db.commit()
    print(f"  [seed_weight_mismatch_tolerance] done — updated={updated} skipped={skipped} scrubbed={scrubbed}")
