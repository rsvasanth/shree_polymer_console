import json

import frappe


def execute():
    """Force the Blanking DC Ops asset-movement locations onto existing installs.

    The earlier `update_blanking_dc_asset_movement_action` patch has already run
    on existing sites (Patch Log), so editing it does not re-apply. Ops has no
    `U3/U2 - Ambattur` locations (those are Legacy-only); the Ops Asset Movement
    must use the real Ops locations: source `Blanking`, target `Moulding`.

    Idempotent: only writes when the values differ.
    """
    if not frappe.db.exists("Console Process Template", "BLANKING_DC_ENTRY"):
        return

    custom_config = frappe.db.get_value(
        "Console Process Template", "BLANKING_DC_ENTRY", "custom_config"
    )
    try:
        config = json.loads(custom_config) if custom_config else {}
    except (json.JSONDecodeError, TypeError):
        config = {}
    if not isinstance(config, dict):
        config = {}

    if (
        config.get("asset_source_location") == "Blanking"
        and config.get("asset_target_location") == "Moulding"
    ):
        return

    config["asset_source_location"] = "Blanking"
    config["asset_target_location"] = "Moulding"
    frappe.db.set_value(
        "Console Process Template",
        "BLANKING_DC_ENTRY",
        "custom_config",
        json.dumps(config),
    )
