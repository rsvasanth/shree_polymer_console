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
        Uses the Document API to ensure all hooks and validations are respected.
        Automatically submits the document if all targets are Synced.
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
        elif self.ops_sync_status == 'Failed' or self.legacy_sync_status == 'Failed':
            self.sync_status = 'Failed'
        elif self.ops_sync_status == 'Synced' or self.legacy_sync_status == 'Synced':
            self.sync_status = 'Partial'
        else:
            self.sync_status = 'Pending'
            
        if error:
            self.error_log_summary = str(error).split('

        # Use Document API for persistence
        # We set this flag to allow updating sync fields even if the doc was manually submitted
        self.flags.ignore_validate_update_after_submit = True
        self.save(ignore_permissions=True)

        # AUTO-SUBMIT: If verified success across all targets, transition from Draft to Submitted
        if self.sync_status == 'Success' and self.docstatus == 0:
            try:
                self.submit()
            except Exception as e:
                frappe.log_error(f'Auto-submit failed for {self.name}: {str(e)}', 'apply_bridge_result')
        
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
        elif self.ops_sync_status == 'Failed' or self.legacy_sync_status == 'Failed':
            self.sync_status = 'Failed'
        elif self.ops_sync_status == 'Synced' or self.legacy_sync_status == 'Synced':
            self.sync_status = 'Partial'
        else:
            self.sync_status = 'Pending'
            
        if error:
            self.error_log_summary = str(error).split('

        # Use db_set for atomic persistence
        self.db_set({
            'ops_sync_status': self.ops_sync_status,
            'ops_reference': self.ops_reference,
            'ops_error_message': self.ops_error_message,
            'legacy_sync_status': self.legacy_sync_status,
            'legacy_reference': self.legacy_reference,
            'legacy_error_message': self.legacy_error_message,
            'sync_status': self.sync_status,
            'error_log_summary': self.error_log_summary
        })

        # AUTO-SUBMIT: If verified success across all targets, transition from Draft to Submitted
        if self.sync_status == 'Success' and self.docstatus == 0:
            try:
                self.submit()
            except Exception as e:
                frappe.log_error(f'Auto-submit failed for {self.name}: {str(e)}', 'apply_bridge_result')
        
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
        elif self.ops_sync_status == 'Failed' or self.legacy_sync_status == 'Failed':
            self.sync_status = 'Failed'
        elif self.ops_sync_status == 'Synced' or self.legacy_sync_status == 'Synced':
            self.sync_status = 'Partial'
        else:
            self.sync_status = 'Pending'
            
        if error:
            self.error_log_summary = str(error).split('

        # Use db_set for atomic persistence
        self.db_set({
            'ops_sync_status': self.ops_sync_status,
            'ops_reference': self.ops_reference,
            'ops_error_message': self.ops_error_message,
            'legacy_sync_status': self.legacy_sync_status,
            'legacy_reference': self.legacy_reference,
            'legacy_error_message': self.legacy_error_message,
            'sync_status': self.sync_status,
            'error_log_summary': self.error_log_summary
        })

        # AUTO-SUBMIT: If verified success across all targets, transition from Draft to Submitted
        if self.sync_status == 'Success' and self.docstatus == 0:
            try:
                self.submit()
            except Exception as e:
                frappe.log_error(f'Auto-submit failed for {self.name}: {str(e)}', 'apply_bridge_result')