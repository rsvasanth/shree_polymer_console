# Copyright (c) 2026, Shree Polymer Products and contributors
# For license information, please see license.txt

from frappe.model.document import Document


class ConsoleProductMouldOperation(Document):
    """Child row: one finishing operation in a Product Mould Definition.

    Order matters — the row idx is the sequence the operation is performed in.
    Only the VARIABLE finishing operations live here (Post Curing, ID/OD
    Trimming, Adhesive Coating, etc.). Final Visual Inspection and PDIR are
    fixed terminal steps appended by the finishing flow, never listed here.
    """

    pass
