# Copyright (c) 2026, Shree Polymer and contributors
# For license information, please see license.txt

from frappe.model.document import Document


class ConsoleSheetingItem(Document):
	"""Child table row — produced item from a Console Sheeting Process.

	Each row is a sheet/clip output (or a cut bit when is_cut_bit_item=1).
	Mirrors a row from the Dash payload's items[] array.
	"""

	pass
