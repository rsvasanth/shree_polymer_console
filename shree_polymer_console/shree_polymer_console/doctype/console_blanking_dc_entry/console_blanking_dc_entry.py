# Copyright (c) 2026, Shree Polymer and Contributors
# See license.txt

import json
import frappe
from frappe.model.document import Document
from frappe.utils import flt, nowdate, now_datetime


class ConsoleBlankingDCEntry(Document):
    # ------------------------------------------------------------------
    # Standard hooks
    # ------------------------------------------------------------------

    def before_insert(self):
        self.process_code = "BLANKING_DC_ENTRY"
        if not self.entry_date:
            self.entry_date = nowdate()
        if not self.submitted_by:
            user = frappe.session.user
            if frappe.db.exists("Console User", {"username": user}):
                self.submitted_by = user

    def validate(self):
        if not self.items:
            frappe.throw("Please scan and add at least one clip-bin pair.")
        for row in self.items:
            if not flt(row.gross_weight) > 0:
                frappe.throw(f"Enter Gross Weight for row {row.idx}.")
            row.net_weight = flt(row.gross_weight) - flt(row.bin_weight)

    def on_submit(self):
        self._write_bin_mappings()
        self._emit_transaction_log()

    def apply_bridge_result(self, target, status, remote_name=None, error=None, *args, **kwargs):
        """
        Standard 5-arg callback — called by Bridge after each leg completes.
        Updates ops_sync_status / legacy_sync_status and backfills references.
        """
        field_prefix = 'ops' if target == 'Ops' else 'legacy'
        leg_status = 'Success' if status == 'Success' else 'Failed'

        frappe.db.set_value(self.doctype, self.name, {
            f'{field_prefix}_sync_status': leg_status,
            f'{field_prefix}_reference': remote_name,
            f'{field_prefix}_error_message': error,
        }, update_modified=False)

        # Re-read both legs for aggregate
        row = frappe.db.get_value(
            self.doctype, self.name,
            ['ops_sync_status', 'legacy_sync_status'],
            as_dict=True
        ) or {}
        ops_st = row.get('ops_sync_status')
        legacy_st = row.get('legacy_sync_status')

        if ops_st == 'Success' and legacy_st == 'Success':
            new_sync = 'Success'
        elif ops_st == 'Failed' or legacy_st == 'Failed':
            new_sync = 'Failed'
        elif ops_st == 'Success' or legacy_st == 'Success':
            new_sync = 'Partial'
        else:
            new_sync = 'Pending'

        set_payload = {}
        if self.meta.has_field('sync_status'):
            set_payload['sync_status'] = new_sync
        if error:
            set_payload['error_log_summary'] = str(error).split('\n')[0][:140]
        if set_payload:
            frappe.db.set_value(self.doctype, self.name, set_payload, update_modified=False)

        # Step 4 — self-heal residual race: re-read final state and correct
        # if a concurrent callback raced the aggregate write.
        final = frappe.db.get_value(
            self.doctype, self.name,
            ['ops_sync_status', 'legacy_sync_status', 'sync_status', 'docstatus'],
            as_dict=True,
        ) or {}
        if (final.get('ops_sync_status') == 'Success'
                and final.get('legacy_sync_status') == 'Success'
                and final.get('sync_status') != 'Success'):
            frappe.db.set_value(self.doctype, self.name, 'sync_status', 'Success', update_modified=False)
            final['sync_status'] = 'Success'

        # Step 5 — auto-submit as soon as the Ops leg succeeds; legacy
        # failures are recorded for manual review but must NOT block submission.
        if final.get('ops_sync_status') == 'Success' and final.get('docstatus') == 0:
            fresh = frappe.get_doc(self.doctype, self.name)
            if fresh.docstatus == 0:
                try:
                    fresh.submit()
                except Exception as e:
                    frappe.log_error(
                        f'Auto-submit failed for {fresh.name}: {e}',
                        f'apply_bridge_result.{self.doctype}',
                    )

        frappe.db.commit()

    # ------------------------------------------------------------------
    # Internal helpers
    # ------------------------------------------------------------------

    def _write_bin_mappings(self):
        """Write Console Item Bin Mapping rows immediately on submit."""
        for row in self.items:
            if not row.blanking_bin or not row.spp_batch_number:
                continue
            compound = row.compound or (
                frappe.db.get_value("Console Item Clip Mapping",
                                    {"sheeting_clip": row.sheeting_clip, "is_retired": 0},
                                    "compound") if row.sheeting_clip else None
            )
            if not compound:
                continue
            existing = frappe.db.get_value(
                "Console Item Bin Mapping",
                {"blanking__bin": row.blanking_bin, "is_retired": 0},
                "name",
            )
            if existing:
                # Already mapped (idempotency on retry)
                continue
            doc = frappe.get_doc({
                "doctype": "Console Item Bin Mapping",
                "compound": compound,
                "spp_batch_number": row.spp_batch_number,
                "blanking__bin": row.blanking_bin,
                "qty": flt(row.net_weight),
                "is_retired": 0,
                "ops_reference": None,
            })
            doc.insert(ignore_permissions=True, ignore_links=True)

    def _emit_transaction_log(self):
        """Emit a pending Console Transaction Log for Bridge fan-out."""
        log = frappe.get_doc({
            "doctype": "Console Transaction Log",
            "reference_doctype": self.doctype,
            "reference_name": self.name,
            "process_code": self.process_code,
            "reference_id": self.reference_id or self.name,
            "status": "Pending",
            "payload": self.payload_snapshot or "{}",
        })
        log.insert(ignore_permissions=True)
        frappe.db.commit()
