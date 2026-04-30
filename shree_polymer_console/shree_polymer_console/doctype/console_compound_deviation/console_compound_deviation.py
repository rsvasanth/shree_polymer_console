# Copyright (c) 2026, Shree Polymer and contributors
# For license information, please see license.txt

import frappe
from frappe.model.document import Document
from frappe.utils import flt

class ConsoleCompoundDeviation(Document):
    def validate(self):
        if not self.item_code:
            frappe.throw("Item Code is mandatory")
        if flt(self.qty) <= 0:
            frappe.throw("Deviation Quantity must be greater than zero")
        if not self.deviation_reason or len(self.deviation_reason.strip()) < 5:
            frappe.throw("A valid Deviation Reason (min 5 chars) is mandatory")

    def before_insert(self):
        self.process_code = "COMPOUND_DEVIATION"
        if not self.submitted_by:
            self.submitted_by = frappe.session.user
            
    def on_submit(self):
        """
        Emits a log entry for the Bridge to track this transaction.
        """
        if not self.reference_id:
            return

        # Ensure a Transaction Log exists for this submission
        if not frappe.db.exists("Console Transaction Log", {"reference_id": self.reference_id}):
            frappe.get_doc({
                "doctype": "Console Transaction Log",
                "reference_id": self.reference_id,
                "process_code": self.process_code,
                "status": "Pending",
                "target_system": self.target_system or "Both"
            }).insert(ignore_permissions=True)

    @frappe.whitelist()
    def apply_bridge_result(self, target, status, remote_name=None, error=None):
        """
        Callback used by the Bridge to update sync status and references.
        """
        if target == "Ops":
            self.ops_sync_status = "Synced" if status == "Success" else "Failed"
            self.ops_reference = remote_name
            self.ops_error_message = error
        else:
            self.legacy_sync_status = "Synced" if status == "Success" else "Failed"
            self.legacy_reference = remote_name
            self.legacy_error_message = error
            
        # Unified status summary
        if self.ops_sync_status == "Synced" and self.legacy_sync_status == "Synced":
            self.sync_status = "Success"
        elif self.ops_sync_status == "Failed" or self.legacy_sync_status == "Failed":
            self.sync_status = "Failed"
        elif self.ops_sync_status == "Synced" or self.legacy_sync_status == "Synced":
            self.sync_status = "Partial"
        else:
            self.sync_status = "Pending"
            
        if error:
            self.error_log_summary = str(error).split("\n")[0][:140]
            
        self.save(ignore_permissions=True)
