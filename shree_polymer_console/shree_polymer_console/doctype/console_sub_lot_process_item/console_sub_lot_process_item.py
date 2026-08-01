# Copyright (c) 2026, Shree Polymer and contributors
# For license information, please see license.txt

from frappe.model.document import Document


class ConsoleSubLotProcessItem(Document):
    """Child table row — one SE item leg for a Console Sub Lot Process.

    Each row represents a single item in the sub-lot Repack Stock Entry:
    either the source leg (parent batch consumed from warehouse) or the
    target leg (sub-lot batch received into the same warehouse).
    """

    pass
