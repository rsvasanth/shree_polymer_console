# Copyright (c) 2026, Shree Polymer Products and contributors
# For license information, please see license.txt

import json

import frappe
from frappe.model.document import Document
from frappe.utils import flt


class ConsoleSPPSettings(Document):
    """Thin global configuration for the Console layer.

    Console deliberately keeps process-specific config (warehouses, tolerances)
    inside each Console Process Template rather than a legacy-style kitchen-sink
    settings dump. This Single holds only genuinely-global values, plus a
    friendly editor for the per-process weight-mismatch tolerances that live in
    Console Process Template.custom_config.

    Single source of truth: runtime reads the tolerance from the template's
    custom_config. This page is an editor over those same keys — refreshing
    pulls from the templates, saving writes back.
    """

    CONFIG_KEY = "weight_tolerance_kg"
    ENABLED_KEY = "weight_mismatch_enabled"

    def on_update(self):
        """Persist edited tolerances back into each Process Template's config."""
        for row in (self.weight_tolerances or []):
            if not row.process_code:
                continue
            self._write_tolerance_to_template(
                row.process_code,
                flt(row.weight_tolerance_kg, 3),
                bool(row.enabled) and bool(self.weight_mismatch_enabled),
            )

    def _write_tolerance_to_template(self, process_code, tolerance_kg, enabled):
        """Merge tolerance keys into a template's custom_config (preserve others)."""
        if not frappe.db.exists("Console Process Template", process_code):
            return

        raw = frappe.db.get_value("Console Process Template", process_code, "custom_config")
        config = self._parse_config(raw)

        if config.get(self.CONFIG_KEY) == tolerance_kg and config.get(self.ENABLED_KEY) == enabled:
            return  # idempotent — nothing changed

        config[self.CONFIG_KEY] = tolerance_kg
        config[self.ENABLED_KEY] = enabled

        frappe.db.set_value(
            "Console Process Template",
            process_code,
            "custom_config",
            json.dumps(config, separators=(",", ":")),
            update_modified=False,
        )

    @frappe.whitelist()
    def refresh_tolerances(self):
        """Rebuild the tolerance table from every template that defines one."""
        templates = frappe.get_all(
            "Console Process Template",
            fields=["name", "template_name", "custom_config"],
            order_by="name asc",
        )

        rows = []
        for tpl in templates:
            config = self._parse_config(tpl.custom_config)
            if self.CONFIG_KEY not in config:
                continue
            rows.append({
                "process_code": tpl.name,
                "process_label": config.get("_weight_tolerance_note") or tpl.template_name or tpl.name,
                "weight_tolerance_kg": flt(config.get(self.CONFIG_KEY), 3),
                "enabled": 1 if config.get(self.ENABLED_KEY, True) else 0,
            })

        self.set("weight_tolerances", rows)
        self.save(ignore_permissions=True)
        return len(rows)

    @staticmethod
    def _parse_config(raw):
        if not raw:
            return {}
        try:
            val = json.loads(raw) if isinstance(raw, str) else raw
            return val if isinstance(val, dict) else {}
        except (json.JSONDecodeError, TypeError):
            return {}
