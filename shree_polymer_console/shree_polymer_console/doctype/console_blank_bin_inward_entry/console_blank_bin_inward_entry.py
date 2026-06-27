# Copyright (c) 2026, Shree Polymer and Contributors
# License: MIT

import frappe
from frappe.model.document import Document
from frappe.utils import flt, cint


class ConsoleBlankBinInwardEntry(Document):
    """Console-side audit trail for Blank Bin Inward Entry (BBIE).

    Process code: BLANK_BIN_INWARD
    Two paths:
      - Bin movement (default): Asset Movement → Moulding Unit warehouse
      - Cut-bit repack: Stock Entry (Repack) → Cut-Bit warehouse with Cutbit_<item> batch

    Validation invariants (per spec 03-console-backend.md):
      1. bin_code is mandatory
      2. net_weight_kgs > 0
      3. cut_bit_batch required if move_to_cut_bit_warehouse == 1
      4. from_local_cache bypass preserves audit-trail invariant
    """

    def validate(self):
        if self.flags.get("from_local_cache"):
            return

        if not self.bin_code:
            frappe.throw("Bin Code is mandatory")

        if flt(self.net_weight_kgs) <= 0:
            frappe.throw("Net Weight must be greater than zero")

        if self.move_to_cut_bit_warehouse and not self.cut_bit_batch:
            frappe.throw(
                "Cut-bit batch is required when repacking to cut-bit warehouse"
            )

    def before_insert(self):
        self.process_code = "BLANK_BIN_INWARD"
        if not self.submitted_by:
            self.submitted_by = frappe.session.user

    def on_submit(self):
        """Standard Transaction Log upsert."""
        try:
            log = frappe.get_last_doc(
                "Console Transaction Log",
                filters={"reference_id": self.reference_id},
                order_by="modified desc",
            )
            if log:
                frappe.db.set_value(
                    "Console Transaction Log",
                    log.name,
                    {
                        "local_docname": self.name,
                        "local_docstatus": self.docstatus,
                    },
                    update_modified=False,
                )
        except frappe.DoesNotExistError:
            pass

    @frappe.whitelist()
    def apply_bridge_result(
        self, target, status, remote_name=None, error=None, *args, **kwargs
    ):
        """Standard 5-step race-safe saga callback.

        Pattern identical to MB Mixing, Sheeting, CutBit, BlankingDC, BCR.
        """
        # ── Step 1: Atomic per-leg write ──────────────────────────────────
        field_prefix = "ops" if target == "Ops" else "legacy"
        leg_status = "Success" if status == "Success" else "Failed"

        frappe.db.set_value(
            self.doctype,
            self.name,
            {
                f"{field_prefix}_sync_status": leg_status,
                f"{field_prefix}_reference": remote_name or "",
                f"{field_prefix}_error_message": error or "",
            },
            update_modified=False,
        )

        # ── Step 2: Re-read both legs for aggregate ───────────────────────
        self.reload()
        ops_st = self.get("ops_sync_status") or ""
        leg_st = self.get("legacy_sync_status") or ""

        # ── Step 3: Compute aggregate sync_status ────────────────────────
        if ops_st in ("", "Pending") and leg_st in ("", "Pending"):
            new_aggregate = "Pending"
        elif ops_st == "Success" and leg_st == "Success":
            new_aggregate = "Synced"
        elif ops_st == "Failed" and leg_st == "Failed":
            new_aggregate = "Failed"
        else:
            new_aggregate = "Partial"

        # ── Step 4: Write aggregate + error log ───────────────────────────
        err_parts = []
        if self.get("ops_error_message"):
            err_parts.append(f"[Ops] {self.ops_error_message}")
        if self.get("legacy_error_message"):
            err_parts.append(f"[Legacy] {self.legacy_error_message}")

        frappe.db.set_value(
            self.doctype,
            self.name,
            {
                "sync_status": new_aggregate,
                "error_log_summary": "; ".join(err_parts) if err_parts else "",
            },
            update_modified=False,
        )

        # ── Step 5: Self-heal auto-submit once the Ops leg succeeds ─────
        # Gate on the Ops leg only; a legacy failure must never block
        # submission — it is recorded above as legacy_sync_status='Failed'
        # and surfaces in error_log_summary for manual review.
        if (
            ops_st == "Success"
            and self.docstatus == 0
            and not self.get("amended_from")
        ):
            try:
                self.reload()
                if self.docstatus == 0:
                    self.submit()
                    frappe.db.commit()
            except Exception:
                frappe.db.rollback()
                frappe.log_error(
                    title=f"BBIE auto-submit failed: {self.name}",
                    message=frappe.get_traceback(),
                )