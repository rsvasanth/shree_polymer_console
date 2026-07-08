# Copyright (c) 2026, Shree Polymer Products and contributors
# For license information, please see license.txt

import frappe
from frappe.model.document import Document


class ConsoleSPPInspectionTemplate(Document):
	"""Per-stage defect template binding inspection_type + (optional) item_code to a defect set.

	Lookup priority at scan time:
	  1. (inspection_type, item_code) — specific item override
	  2. (inspection_type, item_code = NULL) — stage default
	  3. None found → strict block.
	"""

	def validate(self):
		# Auto-flag templates without item_code as the stage default.
		self.is_default_for_inspection_type = 1 if not self.item_code else 0

		# Enforce: at most one active stage-default per inspection_type.
		if self.is_default_for_inspection_type and self.is_active:
			existing = frappe.db.exists(
				"Console SPP Inspection Template",
				{
					"inspection_type": self.inspection_type,
					"is_default_for_inspection_type": 1,
					"is_active": 1,
					"name": ["!=", self.name],
				},
			)
			if existing:
				frappe.throw(
					f"An active stage-default template already exists for "
					f"'{self.inspection_type}': {existing}. Deactivate it before "
					f"creating a new one, or assign an item_code to scope this template."
				)
