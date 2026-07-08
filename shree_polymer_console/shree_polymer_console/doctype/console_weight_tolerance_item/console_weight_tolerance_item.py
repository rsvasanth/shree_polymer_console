# Copyright (c) 2026, Shree Polymer Products and contributors
# For license information, please see license.txt

from frappe.model.document import Document


class ConsoleWeightToleranceItem(Document):
    """Child row: per-process weight-mismatch tolerance.

    Mirrors the `weight_tolerance_kg` / `weight_mismatch_enabled` keys held in
    each Console Process Template's custom_config. Editing here writes back to
    the template (see Console SPP Settings.on_update); runtime still reads the
    tolerance from the template, so there is a single source of truth.
    """

    pass
