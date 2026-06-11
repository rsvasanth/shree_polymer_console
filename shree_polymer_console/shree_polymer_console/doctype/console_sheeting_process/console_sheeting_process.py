# Copyright (c) 2026, Shree Polymer and contributors
# For license information, please see license.txt

import frappe
from frappe.model.document import Document
from frappe.utils import flt

class ConsoleSheetingProcess(Document):
    def validate(self):
        # Audit-trail writes (api._safe_local_create) skip strict checks so a
        # partial Dash payload still leaves a diagnostic record.
        if self.flags.get("from_local_cache"):
            return
        if not self.item_code:
            frappe.throw("Item Code is mandatory")
        if flt(self.qty) <= 0:
            frappe.throw("Produced Quantity must be greater than zero")
        if not self.get("items"):
            frappe.throw("At least one Sheeting Clip/Item is mandatory")

    def before_insert(self):
        self.process_code = "SHEETING_PROCESS"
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
        """Atomic per-leg update via frappe.db.set_value to avoid race when Ops + Legacy
        callbacks land near-simultaneously.

        Each call writes only its own leg's fields, then re-reads the aggregate state
        from DB (never from in-memory) to compute sync_status. Auto-submit fetches a
        fresh Document instance to avoid submitting on a stale memory state.
        """
        field_prefix = 'ops' if target == 'Ops' else 'legacy'
        leg_status = 'Synced' if status == 'Success' else 'Failed'

        # 1. Atomic per-field write for THIS leg
        payload = {
            f'{field_prefix}_sync_status': leg_status,
            f'{field_prefix}_reference': remote_name,
            f'{field_prefix}_error_message': error,
        }
        
        if target == 'Legacy' and kwargs.get('legacy_spp_batch_no'):
            payload['legacy_spp_batch_no'] = kwargs.get('legacy_spp_batch_no')

        # BCR-1: Backfill clip mappings if this is Ops success
        if target == 'Ops' and status == 'Success' and kwargs.get('impacted_clips'):
            from shree_polymer_console.shree_polymer_console.api import _backfill_ops_reference_for_clips
            _backfill_ops_reference_for_clips(self.reference_id, kwargs.get('impacted_clips'))

        # GAP-4 FIX: When Legacy confirms success and returns the new suffixed batch,
        # update Console Item Clip Mapping to use the same post-sheeting batch identity.
        # Without this, Console clips show the pre-sheeting spp_batch_number while
        # legacy Item Clip Mapping uses the suffixed one (e.g. C_26D28X6-1), causing
        # lookup mismatches on downstream Cut Bit / Blanking scans.
        if target == 'Legacy' and status == 'Success' and kwargs.get('legacy_spp_batch_no'):
            legacy_batch = kwargs.get('legacy_spp_batch_no')
            try:
                frappe.db.sql(
                    """
                    UPDATE `tabConsole Item Clip Mapping`
                    SET legacy_spp_batch_number = %s
                    WHERE reference_id = %s
                    """,
                    (legacy_batch, self.reference_id),
                )
            except Exception:
                # Non-critical: field may not exist yet — log and continue
                frappe.log_error(
                    title='apply_bridge_result: legacy_spp_batch_number update failed',
                    message=frappe.get_traceback()
                )


        frappe.db.set_value(self.doctype, self.name, payload, update_modified=False)


        # 2. Re-read BOTH legs from DB (atomic snapshot)
        row = frappe.db.get_value(
            self.doctype, self.name,
            ['ops_sync_status', 'legacy_sync_status'],
            as_dict=True
        ) or {}
        ops_st = row.get('ops_sync_status')
        legacy_st = row.get('legacy_sync_status')

        # 3. Aggregate
        if ops_st == 'Synced' and legacy_st == 'Synced':
            new_sync = 'Success'
        elif ops_st == 'Failed' or legacy_st == 'Failed':
            new_sync = 'Failed'
        elif ops_st == 'Synced' or legacy_st == 'Synced':
            new_sync = 'Partial'
        else:
            new_sync = 'Pending'

        set_payload = {'sync_status': new_sync}
        if error:
            set_payload['error_log_summary'] = str(error).split('\n')[0][:140]
        frappe.db.set_value(self.doctype, self.name, set_payload, update_modified=False)

        # 4. Self-heal: re-read final state from DB. If a concurrent callback
        # regressed sync_status (e.g. wrote 'Partial' AFTER another caller wrote
        # 'Success'), correct it. This closes the residual race in step 3-4
        # where the aggregate computation isn't locked.
        final = frappe.db.get_value(
            self.doctype, self.name,
            ['ops_sync_status', 'legacy_sync_status', 'sync_status', 'docstatus'],
            as_dict=True
        ) or {}

        if (final.get('ops_sync_status') == 'Synced'
                and final.get('legacy_sync_status') == 'Synced'
                and final.get('sync_status') != 'Success'):
            frappe.db.set_value(
                self.doctype, self.name,
                'sync_status', 'Success', update_modified=False
            )
            final['sync_status'] = 'Success'

        # 5. Auto-submit when the Ops leg succeeds and doc is still Draft —
        # gate on ops_sync_status alone; a legacy failure must never block
        # submission (it is recorded for manual review only).
        # fetch FRESH doc, never use self (which has stale memory state).
        if final.get('ops_sync_status') == 'Synced' and final.get('docstatus') == 0:
            fresh = frappe.get_doc(self.doctype, self.name)
            if fresh.docstatus == 0:
                try:
                    fresh.submit()
                except Exception as e:
                    frappe.log_error(
                        f'Auto-submit failed for {fresh.name}: {e}',
                        f'apply_bridge_result.{self.doctype}'
                    )

        frappe.db.commit()
