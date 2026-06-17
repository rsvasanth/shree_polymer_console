# Copyright (c) 2026, Shree Polymer Products and contributors
# For license information, please see license.txt

import frappe
from frappe.model.document import Document


class ConsoleFinishingPickupEntry(Document):
    """Product Pickup — issue P-material into finishing.

    First pickup moves stock F1-Store -> F1-Finishing and tags the operation.
    Later pickups for the same lot only re-tag the operation dimension (the
    flow sets is_first_pickup = 0); no warehouse move. The actual stock action
    is performed on Ops via the FINISHING_PICKUP process template.
    """

    @frappe.whitelist()
    def apply_bridge_result(self, target, status, remote_name=None, error=None, *args, **kwargs):
        """Bridge callback — record per-leg sync result, auto-submit when Ops succeeds."""
        update_fields = {}
        if target == "Ops":
            update_fields["ops_sync_status"] = "Success" if status == "Success" else "Failed"
            update_fields["ops_reference"] = remote_name
            update_fields["ops_error_message"] = error
        else:
            update_fields["legacy_sync_status"] = "Success" if status == "Success" else "Failed"
            update_fields["legacy_reference"] = remote_name
            update_fields["legacy_error_message"] = error

        self.reload()
        for k, v in update_fields.items():
            setattr(self, k, v)

        if self.ops_sync_status == "Success" and self.legacy_sync_status == "Success":
            self.sync_status = "Synced"
        elif self.ops_sync_status == "Failed" or self.legacy_sync_status == "Failed":
            self.sync_status = "Failed"
        elif self.ops_sync_status == "Success" or self.legacy_sync_status == "Success":
            self.sync_status = "Partial"
        else:
            self.sync_status = "Pending"

        if error:
            self.error_log_summary = str(error).split("\n")[0][:140]

        self.flags.ignore_validate_update_after_submit = True
        self.flags.ignore_links = True
        self.save(ignore_permissions=True)

        # Ops is the system of record: submit as soon as Ops succeeds.
        if self.ops_sync_status == "Success" and self.docstatus == 0:
            try:
                self.submit()
            except Exception as e:
                frappe.log_error(f"Auto-submit failed for {self.name}: {e}", "apply_bridge_result")
