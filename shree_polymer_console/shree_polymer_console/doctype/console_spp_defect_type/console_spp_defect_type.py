# Copyright (c) 2026, Shree Polymer Products and contributors
# For license information, please see license.txt

from frappe.model.document import Document


class ConsoleSPPDefectType(Document):
	"""Master list of defect categories used across SPP QC inspections.

	Acts as the authoritative source of truth replacing the free-text
	`type_of_defect` strings used on legacy Inspection Entry / FV
	Inspection Entry Item — eliminating data quality drift (typos,
	casing variants, abbreviations) going forward.
	"""

	pass
