# Copyright (c) 2026, Shree Polymer and contributors
# For license information, please see license.txt

from frappe.model.document import Document


class ConsoleFinalBatchItem(Document):
	"""Child table row — consumption item for a Console Final Batch Mixing.

	Mirrors a row from the Dash payload's stock_entry_data.consumption_items[]
	or stock_entry_data.items[] (raw materials side).
	"""

	pass
