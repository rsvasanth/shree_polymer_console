# Copyright (c) 2026, Shree Polymer Products and contributors
# For license information, please see license.txt

import frappe
from frappe.model.document import Document


class ConsoleFinishingProcessEntry(Document):
    """Material Processing — record completion of one finishing operation.

    The good portion needs no stock move (it stays in F1-Finishing tagged the
    operation; the next pickup re-tags it; the weight loss is reconciled at
    PDIR). Only two outcomes move stock:
      - rejection  -> F1-Rejection (P, current operation depleted)
      - return-without-processing -> Repack to a NEW sub-lot, back to the prior
        operation (or F1-Store if this was the first operation)
    Performed on Ops via the FINISHING_PROCESS process template.
    """

    @frappe.whitelist()
    def apply_bridge_result(self, target, status, remote_name=None, error=None, *args, **kwargs):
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

        if self.ops_sync_status == "Success" and self.docstatus == 0:
            try:
                self.submit()
            except Exception as e:
                frappe.log_error(f"Auto-submit failed for {self.name}: {e}", "apply_bridge_result")
