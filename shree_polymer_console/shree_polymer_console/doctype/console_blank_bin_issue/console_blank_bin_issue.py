# Copyright (c) 2024, Shree Polymer Products and contributors
# For license information, please see license.txt

import frappe
from frappe.model.document import Document


class ConsoleBlankBinIssue(Document):
    """
    Console-native Blank Bin Issue controller.

    Validates shop-floor scan state and manages lifecycle for compound
    bin issuance against a Job Card linked via Work Planning.

    Key differences from legacy:
    - Inherits job_card, production_item, press, mould, bin, compound
      directly on the parent document (not copied to child rows)
    - Child table items track individual bin issuances per document
    - Links to Job Card via Console Work Plan Item.lot_number → job_card
    """

    def validate(self):
        """Validate scan state and data integrity before save."""
        # Ops-confirmed mirror / bridge audit-trail writes skip strict validation
        # (Ops is the system of record).
        if self.flags.get("from_local_cache"):
            return
        self._validate_scan_fields()
        self._sync_header_to_items()

    def _validate_scan_fields(self):
        """Ensure required scans have been performed."""
        if not self.scan_production_lot:
            frappe.throw("Please scan <b>Lot Number</b> before save.")
        if not self.scan_bin:
            frappe.throw("Please scan <b>Bin</b> before save.")

    def _sync_header_to_items(self):
        """
        Mirror legacy behavior: copy header fields to each child row.

        Legacy Blank Bin Issue copies job_card, production_item, press, mould,
        etc. into each Blank Bin Issue Item row. Console does the same so that
        the child table is self-contained and usable for stock logic.
        """
        if not self.items:
            return

        header_fields = {
            "job_card": getattr(self, "job_card", None),
            "production_item": getattr(self, "production_item", None),
            "qty_to_manufacture": getattr(self, "qty_to_manufacture", None),
            "press": getattr(self, "press", None),
            "mould": getattr(self, "mould", None),
            "bin": getattr(self, "bin", None),
            "asset_name": getattr(self, "asset_name", None),
            "bin_weight": getattr(self, "bin_weight", None),
            "compound": getattr(self, "compound", None),
            "spp_batch_number": getattr(self, "spp_batch_number", None),
            "qty": getattr(self, "qty", None),
        }

        for item in self.items:
            for field, value in header_fields.items():
                if field in item.as_dict():
                    item.set(field, value)

    def on_submit(self):
        """Validate items exist before submission."""
        if not self.items:
            frappe.throw("Please add at least one <b>Bin Issue Item</b> before submit.")

    def on_cancel(self):
        """Reset is_completed flag on child rows when cancelled."""
        if self.items:
            for item in self.items:
                item.is_completed = 0
                item.db_update()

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
            self.sync_status = 'Synced'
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
        self.flags.ignore_links = True  # Bin master may not exist on Console; don't block status write
        self.save(ignore_permissions=True)

        # AUTO-SUBMIT: Ops leg is the system of record; submit as soon as Ops succeeds,
        # regardless of legacy leg outcome (legacy failures are manual-review signals only).
        from shree_polymer_console.shree_polymer_console.bridge_utils import submit_ops_confirmed_mirror
        submit_ops_confirmed_mirror(self.doctype, self.name)
