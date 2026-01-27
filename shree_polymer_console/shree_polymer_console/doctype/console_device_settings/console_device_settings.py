# Copyright (c) 2026, Shree Polymer and contributors
# For license information, please see license.txt

import frappe
from frappe.model.document import Document

class ConsoleDeviceSettings(Document):
    def validate(self):
        # Prevent saving masked values from UI
        self._prevent_masked_save("ops_api_key")
        self._prevent_masked_save("ops_api_secret")

    def _prevent_masked_save(self, fieldname):
        value = self.get(fieldname)
        if value and all(c == "*" for c in value):
            # If it's all stars, revert to the previously saved value (if any)
            # or clear it if there was no previous value.
            # Using db_get instead of get_doc to avoid recursion.
            prev_value = frappe.db.get_single_value(self.doctype, fieldname)
            self.set(fieldname, prev_value)
