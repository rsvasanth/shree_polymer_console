# Copyright (c) 2026, Shree Polymer Products and contributors
# For license information, please see license.txt

from frappe.model.document import Document


class ConsoleCustomerInspectionEntry(Document):
    """Customer pre-pickup inspection — Console-local (no stock movement).

    When the Product Mould Definition requires it, a passed customer inspection
    must exist before material can be issued into finishing. The Product Pickup
    gate (get_finishing_pickup_context) checks for a submitted Pass here.
    """

    pass
