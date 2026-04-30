# Copyright (c) 2026, Shree Polymer and contributors
# For license information, please see license.txt

from frappe.model.document import Document


class ConsoleInspectionReading(Document):
	"""Polymorphic child row for any Console Inspection.

	One shape covers measurement (hardness, sg, ts2, tc 90), defect count
	(bubble, flow, cut), visual check (surface finish), and dimensional
	(ID/OD min/max, thickness) readings.

	The `numeric` flag distinguishes whether `reading_value` should be
	parsed as a number for min/max comparison.
	"""

	pass
