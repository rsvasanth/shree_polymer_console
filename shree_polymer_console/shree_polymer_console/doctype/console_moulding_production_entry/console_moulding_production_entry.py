# Copyright (c) 2026, Shree Polymer and Contributors
# License: MIT

import frappe
from frappe.model.document import Document
from frappe.utils import flt, cint


class ConsoleMouldingProductionEntry(Document):
    """Console-side audit trail for Moulding Production Entry (MPE).

    Process code: MOULDING_PRODUCTION_ENTRY
    Terminal production booking in the manufacturing chain.
    Creates Manufacturing Stock Entry + Job Card update + Work Order update.
    Cascades to Inspection Entry batch updates (Line/Patrol/Lot).

    Key fields:
      - scan_lot_number: Primary barcode scanned by operator
      - job_card: Linked Job Card for this production run
      - weight: Total produced weight (Kg)
      - compound: Compound/consumable used
      - balance_bins: Child table of bins with remaining balance
      - is_injection_moulding: Toggle for injection vs compression moulding

    Sync: Both (Parallel) — Legacy Bridge + Ops in parallel.
    Legacy leg is audit trail + idempotency (SE created by Legacy MPE on_submit).
    Ops leg fires MES Transaction Engine for manufacturing SE.
    """

    def validate(self):
        if self.flags.get("from_local_cache"):
            return

        if not self.scan_lot_number:
            frappe.throw("Scan Lot Number is mandatory")

        if not self.job_card:
            frappe.throw("Job Card is mandatory")

        if flt(self.weight) <= 0:
            frappe.throw("Produced Weight must be greater than zero")

        if not self.operator:
            frappe.throw("Operator is mandatory")

        # Auto-compute weight without shell if shell compound is tracked
        # (shell consumption is separate in injection moulding)
        if not self.get("weight_without_shell") and self.get("is_injection_moulding"):
            self.weight_without_shell = self.weight

    def before_insert(self):
        self.process_code = "MOULDING_PRODUCTION_ENTRY"
        if not self.submitted_by:
            self.submitted_by = frappe.session.user

    def on_submit(self):
        """Transaction Log upsert + bin lifecycle.

        The record auto-submits once its legs succeed (apply_bridge_result
        Step 5), so on_submit is the submit-SUCCESS point — the right place to
        run the bin lifecycle, mirroring legacy MPE.update_bins on on_submit
        (NOT at the audit-mirror create, which would fire before confirmation).
        """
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

        # Bin lifecycle (legacy update_bins parity): retire normal bins, keep
        # is_balance_bin at its remaining balance, register newly scanned
        # balance bins. Idempotent. Reads the staged bin data from the snapshot.
        try:
            import json

            from shree_polymer_console.shree_polymer_console.api import (
                _apply_moulding_bin_balances,
            )

            snap = json.loads(self.payload_snapshot or "{}")
            _apply_moulding_bin_balances(snap.get("context", snap), self.reference_id)
        except Exception:
            frappe.log_error(
                title="MPE bin lifecycle on_submit failed",
                message=frappe.get_traceback(),
            )

    @frappe.whitelist()
    def apply_bridge_result(
        self, target, status, remote_name=None, error=None, *args, **kwargs
    ):
        """Standard 5-step race-safe saga callback.

        Pattern identical to MB Mixing, Sheeting, CutBit, BlankingDC, BCR, BBIE.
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
            new_aggregate = "Success"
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

        # ── Step 5: Self-heal auto-submit once Ops leg succeeds ──────────
        # Gate on Ops leg only — legacy failures are manual-review signals,
        # never submission blockers (project architecture: Ops is system of record).
        ops_sync_status_fresh = frappe.db.get_value(
            self.doctype, self.name, "ops_sync_status"
        )
        if (
            ops_sync_status_fresh == "Success"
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
                    title=f"MPE auto-submit failed: {self.name}",
                    message=frappe.get_traceback(),
                )