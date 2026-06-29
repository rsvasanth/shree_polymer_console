# Copyright (c) 2026, Shree Polymer and contributors
# For license information, please see license.txt

import frappe
from frappe.model.document import Document
from frappe.utils import flt

class ConsoleCompoundInspection(Document):
    def validate(self):
        # Ops-confirmed mirror / bridge audit-trail writes skip strict validation
        # (Ops is the system of record).
        if self.flags.get("from_local_cache"):
            return
        if not self.item_code:
            frappe.throw("Item Code is mandatory")
        if flt(self.qty) <= 0:
            frappe.throw("Inspection Quantity must be greater than zero")
        if not self.get("readings"):
            frappe.throw("At least one Inspection Reading is mandatory")

    def before_insert(self):
        self.process_code = "COMPOUND_INSPECTION"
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
    def apply_bridge_result(self, target, status, remote_name=None, error=None, *args, **kwargs):
        """
        Callback used by the Bridge to update sync status and references.
        """
        update_fields = {}
        
        if target == 'Ops':
            update_fields['ops_sync_status'] = 'Synced' if status == 'Success' else 'Failed'
            update_fields['ops_reference'] = remote_name
            update_fields['ops_error_message'] = error
        else:
            update_fields['legacy_sync_status'] = 'Synced' if status == 'Success' else 'Failed'
            update_fields['legacy_reference'] = remote_name
            update_fields['legacy_error_message'] = error
            
        # Refresh from DB to avoid overwriting a previous leg's success
        self.reload()
        
        # Merge memory updates into refreshed state
        for k, v in update_fields.items():
            setattr(self, k, v)

        # Unified status summary
        if self.ops_sync_status == 'Synced' and self.legacy_sync_status == 'Synced':
            self.sync_status = 'Success'
        elif self.ops_sync_status == 'Failed':
            self.sync_status = 'Failed'
        elif self.ops_sync_status == 'Synced' or self.legacy_sync_status == 'Synced':
            self.sync_status = 'Partial'
        else:
            self.sync_status = 'Pending'
            
        if error:
            self.error_log_summary = str(error).split('\n')[0][:140]

        # Use Document API for persistence
        self.flags.ignore_validate_update_after_submit = True
        self.save(ignore_permissions=True)

        # AUTO-SUBMIT: Ops leg alone gates submission; legacy failure is a manual-review signal only
        from shree_polymer_console.shree_polymer_console.bridge_utils import submit_ops_confirmed_mirror
        submit_ops_confirmed_mirror(self.doctype, self.name)