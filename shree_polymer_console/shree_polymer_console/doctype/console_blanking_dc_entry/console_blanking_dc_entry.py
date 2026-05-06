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

    def apply_bridge_result(self, intent, target, status, payload):
        """
        Standard intent-aware aggregator — called by the Bridge callback.
        Updates ops_sync_status / legacy_sync_status and backfills references.
        """
        if target == "Ops":
            self.ops_sync_status = status
            if status == "Success":
                self.ops_reference = payload.get("doc_name") or payload.get("name", "")
            else:
                self.ops_error_message = str(payload.get("message", ""))[:200]
        elif target == "Legacy":
            self.legacy_sync_status = status
            if status == "Success":
                self.legacy_reference = payload.get("doc_name") or payload.get("name", "")
            else:
                self.legacy_error_message = str(payload.get("message", ""))[:200]

        self.save(ignore_permissions=True)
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
