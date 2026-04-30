# Copyright (c) 2026, Shree Polymer and contributors
# For license information, please see license.txt

from frappe.model.document import Document


class ConsoleInspectionReadingSpec(Document):
	"""Master data row defining an expected reading for an inspection type.

	Lives on Console Process Template's `inspection_reading_specs` table.
	When a new Console Inspection is opened in Dash, the form reads these
	specs and pre-populates the readings child table with empty rows so
	the operator/inspector knows exactly what to measure.

	Examples (per inspection_type):

	    COMPOUND_INSPECTION:
	      Hardness        | Measurement | min=60 | max=64 | unit=Shore A
	      Specific Gravity| Measurement | min=1.4| max=1.45| unit=g/cm³
	      TS2             | Measurement | min=0.6| max=4   | unit=min
	      TC 90           | Measurement | min=4  | max=8   | unit=min

	    LINE_INSPECTION:
	      Bubble Count    | Defect Count| min=0  | max=999 | unit=Nos
	      Flow Defect     | Defect Count| min=0  | max=999 | unit=Nos
	"""

	pass
