# Copyright (c) 2026, Shree Polymer and Contributors
# License: MIT

import frappe
from frappe.model.document import Document
from frappe.utils import flt


class ConsoleDeflashDispatchEntry(Document):
    """Console-side audit trail for Deflash Dispatch Entry.

    Process code: DEFLASH_DISPATCH
    Legacy doctype: shree_polymer_custom_app.Deflashing Despatch Entry (DDE-)
    Native Ops doctype: Stock Entry (Material Transfer, U2-Store -> vendor)

    Console-as-brain pattern:
      - Operator scans on Dash; record persists locally first (audit-trail).
      - Bridge dispatches to Ops + Legacy in parallel via Process Template
        actions; both legs do their full creation (Ops creates the Stock
        Entry, Legacy creates Deflashing Despatch Entry with its 593 lines
        of validation/cascade).
      - apply_bridge_result aggregates the two callbacks. On both Success
        the local record auto-submits.

    Validation invariants (light — heavy lifting stays in legacy):
      1. lot_number is mandatory (scan output)
      2. qty (Nos) must be > 0
      3. operator_id is required (handled at JSON reqd)
      4. flags.from_local_cache bypasses strict validate (audit-trail path)
    """

    def validate(self):
        if self.flags.get("from_local_cache"):
            return

        if not self.lot_number:
            frappe.throw("Lot Number is mandatory — scan the lot barcode before saving.")

        if flt(self.qty) <= 0:
            frappe.throw("Quantity (Nos) must be greater than zero.")

    def before_insert(self):
        if not self.process_code:
            self.process_code = "DEFLASH_DISPATCH"
        if not self.submitted_by:
            self.submitted_by = frappe.session.user

    def on_submit(self):
        """Update Console Transaction Log with the local doctype reference so
        the cross-system audit chain stays intact. Pattern shared with BBI/BBIE."""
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

        Pattern identical to BBI / BBIE / WP / BDC.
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

        # ── Step 2: Re-read both legs ─────────────────────────────────────
        self.reload()
        ops_st = self.get("ops_sync_status") or ""
        leg_st = self.get("legacy_sync_status") or ""

        # ── Step 3: Aggregate ─────────────────────────────────────────────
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
        frappe.db.commit()

        # ── Step 5: Self-heal auto-submit on Ops leg Synced ──────────────────
        # Gate on Ops leg only — legacy failure must never block submission.
        # Legacy failures are captured in legacy_sync_status + legacy_error_message
        # for manual review; sync_status aggregate is kept for display only.
        if (
            self.ops_sync_status == "Success"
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
                    title=f"Deflash Dispatch auto-submit failed: {self.name}",
                    message=frappe.get_traceback(),
                )
