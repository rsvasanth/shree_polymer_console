# Copyright (c) 2026, Shree Polymer and contributors
# For license information, please see license.txt

from frappe.model.document import Document


class ConsoleCutBitItem(Document):
	"""Child table row — transferred asset (clip/bin) for a Console Cut Bit Transfer.

	Mirrors a row from the Dash payload's items[] array; each row is one
	scanned asset (clip or bin) being moved between warehouses.
	"""

	pass
