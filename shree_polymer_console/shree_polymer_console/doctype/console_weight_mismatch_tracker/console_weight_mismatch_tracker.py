# Copyright (c) 2026, Shree Polymer and Contributors
# License: MIT

import frappe
from frappe.model.document import Document
from frappe.utils import flt, now


class ConsoleWeightMismatchTracker(Document):
    """Generic weight mismatch audit trail for Console processes.

    Links to any Console process entry (Deflash Dispatch, Deflash Receiving,
    U1 Transit, etc.) and tracks observed vs system weight discrepancies.

    Lifecycle:
      - Created by Dash UI when observed weight differs from system weight
        by more than tolerance_kg (default 50g / 0.05Kg).
      - Status flows: Open → Pending Approval → Resolved / Rejected.
      - Resolution sends a payload to Ops via initialize_submission →
        execute_submission_step (same pipeline as every other Console process).
        Ops creates the Stock Reconciliation or Stock Entry natively.
      - apply_bridge_result sets resolution_reference from the Ops doc name
        and auto-submits when Ops leg succeeds.
      - Rejection (no stock action) is Console-local only; no Ops leg needed.

    Process-agnostic: source_doctype + source_docname + process_code link
    to any Console entry. Each process type carries its own weight context.
    """

    def validate(self):
        self._compute_difference()
        self._compute_exceeds_tolerance()
        self._validate_required_for_resolution()

    def before_insert(self):
        self._compute_difference()
        self._compute_exceeds_tolerance()
        if not self.observed_by:
            self.observed_by = frappe.session.user
        if not self.created_by:
            self.created_by = frappe.session.user
        if not self.status:
            self.status = "Open"
        # Duplicate guard: one open/pending mismatch per lot per process is enough.
        if self.lot_number and self.process_code:
            existing = frappe.db.get_value(
                "Console Weight Mismatch Tracker",
                {
                    "lot_number": self.lot_number,
                    "process_code": self.process_code,
                    "status": ["in", ["Open", "Pending Approval"]],
                },
                "name",
            )
            if existing:
                frappe.throw(
                    "An unresolved Weight Mismatch Tracker ({0}) already exists "
                    "for lot {1} / process {2}. Resolve it before creating another.".format(
                        existing, self.lot_number, self.process_code
                    )
                )

    def before_submit(self):
        if self.status not in ("Resolved", "Rejected"):
            frappe.throw(
                "Weight Mismatch Tracker can only be submitted when status is "
                "'Resolved' or 'Rejected'. Current status: {0}".format(self.status)
            )

    def _compute_difference(self):
        if self.observed_weight is not None and self.system_weight is not None:
            self.difference_in_weight = flt(self.observed_weight, 3) - flt(
                self.system_weight, 3
            )
        else:
            self.difference_in_weight = 0.0

    def _compute_exceeds_tolerance(self):
        tolerance = flt(self.tolerance_kg or 0.05, 3)
        diff = abs(flt(self.difference_in_weight or 0, 3))
        self.exceeds_tolerance = 1 if diff > tolerance else 0

    def _validate_required_for_resolution(self):
        if self.status in ("Resolved", "Rejected"):
            if not self.reason_code:
                frappe.throw("Reason Code is required before resolving.")
            if self.resolution_type == "Stock Reconciliation" and not self.approved_weight:
                frappe.throw("Approved Weight is required for Stock Reconciliation.")

    @frappe.whitelist()
    def submit_for_approval(self):
        """Move from Open → Pending Approval."""
        if self.status != "Open":
            frappe.throw(
                "Can only submit for approval when status is 'Open'. "
                "Current status: {0}".format(self.status)
            )
        self.status = "Pending Approval"
        self.save()
        frappe.db.commit()
        return {"ok": True, "status": self.status}

    @frappe.whitelist()
    def resolve_with_reconciliation(self, approved_weight, reason_code, notes=None):
        """Route a Stock Reconciliation to Ops via the Console process pipeline.

        Ops creates the Stock Reconciliation natively and calls back via
        apply_bridge_result, which sets resolution_reference and auto-submits.
        """
        if self.status != "Pending Approval":
            return {
                "ok": False,
                "error": "Mismatch must be Pending Approval to resolve. "
                "Current: {0}".format(self.status),
            }
        if not flt(approved_weight) > 0:
            return {"ok": False, "error": "approved_weight must be a positive number."}
        if not reason_code:
            return {"ok": False, "error": "reason_code is required."}
        if not self.item_code:
            return {"ok": False, "error": "Item Code is not set on this mismatch."}

        warehouse = self.source_warehouse or self.target_warehouse
        if not warehouse:
            return {
                "ok": False,
                "error": "Neither source_warehouse nor target_warehouse is set.",
            }

        # Persist resolution intent before dispatch so apply_bridge_result
        # can read reason_code + resolution_type on the callback.
        self.approved_weight = flt(approved_weight, 3)
        self.reason_code = reason_code
        self.resolution_type = "Stock Reconciliation"
        self.resolution_notes = notes or ""
        self.flags.ignore_validate_update_after_submit = True
        self.save(ignore_permissions=True)

        payload = {
            "reference_id": self.name,
            "metadata": {"process_code": "WEIGHT_MISMATCH_RECONCILE"},
            "item_code": self.item_code,
            "batch_number": self.batch_number or "",
            "approved_weight": flt(approved_weight, 3),
            "warehouse": warehouse,
            "reason_code": reason_code,
            "notes": notes or "",
            "posting_date": frappe.utils.today(),
        }

        try:
            from shree_polymer_console.shree_polymer_console.api import (
                initialize_submission,
                execute_submission_step,
            )

            init_res = initialize_submission(payload)
            if init_res.get("status") != "Success":
                return {
                    "ok": False,
                    "error": init_res.get("message", "Submission init failed"),
                }

            results = []
            for log_info in init_res.get("target_logs", []):
                step_res = execute_submission_step(log_info["log_name"], log_info)
                results.append(step_res)

            frappe.db.commit()
            self.reload()
            return {"ok": True, "status": self.status, "results": results}

        except Exception as e:
            frappe.db.rollback()
            return {"ok": False, "error": str(e)}

    @frappe.whitelist()
    def resolve_with_transfer(self, reason_code, notes=None):
        """Route a Material Transfer SE to Ops via the Console process pipeline.

        Transfers the weight difference to the appropriate Ops warehouse based
        on reason_code. Ops creates the Stock Entry natively and calls back.
        """
        if self.status != "Pending Approval":
            return {
                "ok": False,
                "error": "Mismatch must be Pending Approval to resolve. "
                "Current: {0}".format(self.status),
            }
        if not reason_code:
            return {"ok": False, "error": "reason_code is required."}

        valid_reasons = {"Spillage", "Inspection Entry Wrong"}
        if reason_code not in valid_reasons:
            return {
                "ok": False,
                "error": "resolve_with_transfer only supports 'Spillage' and "
                "'Inspection Entry Wrong'. Got: {0}".format(reason_code),
            }

        if not self.item_code:
            return {"ok": False, "error": "Item Code is not set on this mismatch."}
        if not self.source_warehouse:
            return {"ok": False, "error": "source_warehouse is not set."}

        diff_weight = abs(flt(self.difference_in_weight, 3))
        if diff_weight <= 0:
            return {
                "ok": False,
                "error": "difference_in_weight is zero; nothing to transfer.",
            }

        self.reason_code = reason_code
        self.resolution_type = "Stock Transfer"
        self.resolution_notes = notes or ""
        self.flags.ignore_validate_update_after_submit = True
        self.save(ignore_permissions=True)

        payload = {
            "reference_id": self.name,
            "metadata": {"process_code": "WEIGHT_MISMATCH_TRANSFER"},
            "item_code": self.item_code,
            "batch_number": self.batch_number or "",
            "difference_weight": diff_weight,
            "source_warehouse": self.source_warehouse,
            "reason_code": reason_code,
            "notes": notes or "",
            "posting_date": frappe.utils.today(),
        }

        try:
            from shree_polymer_console.shree_polymer_console.api import (
                initialize_submission,
                execute_submission_step,
            )

            init_res = initialize_submission(payload)
            if init_res.get("status") != "Success":
                return {
                    "ok": False,
                    "error": init_res.get("message", "Submission init failed"),
                }

            results = []
            for log_info in init_res.get("target_logs", []):
                step_res = execute_submission_step(log_info["log_name"], log_info)
                results.append(step_res)

            frappe.db.commit()
            self.reload()
            return {"ok": True, "status": self.status, "results": results}

        except Exception as e:
            frappe.db.rollback()
            return {"ok": False, "error": str(e)}

    @frappe.whitelist()
    def reject_mismatch(self, reason_code, notes=None):
        """Reject — no stock action; Console-local only (no Ops leg needed)."""
        if self.status != "Pending Approval":
            return {
                "ok": False,
                "error": "Mismatch must be Pending Approval to reject. "
                "Current: {0}".format(self.status),
            }
        if not reason_code:
            return {"ok": False, "error": "reason_code is required."}

        self.reason_code = reason_code
        self.resolution_type = "Manual Approval"
        self.resolution_notes = notes or ""
        self.status = "Rejected"
        self.save()
        self.submit()
        frappe.db.commit()
        return {"ok": True, "status": self.status}

    @frappe.whitelist()
    def apply_bridge_result(self, target, status, remote_name=None, error=None, *args, **kwargs):
        """Called by update_local_domain_record after Ops returns the SR/SE name."""
        if target == "Ops" and status == "Success":
            frappe.db.set_value(
                self.doctype,
                self.name,
                {"resolution_reference": remote_name or "", "status": "Resolved"},
                update_modified=False,
            )
            self.reload()
            if self.docstatus == 0:
                try:
                    self.submit()
                    frappe.db.commit()
                except Exception:
                    frappe.log_error(
                        title="WMT auto-submit failed",
                        message="Console Weight Mismatch Tracker {0}".format(self.name),
                    )
        elif target == "Ops" and status != "Success":
            frappe.log_error(
                title="WMT Ops sync failed",
                message="WMT {0}: {1}".format(self.name, error or "Unknown error"),
            )


@frappe.whitelist()
def create_weight_mismatch(
    process_code,
    source_doctype,
    source_docname,
    lot_number,
    item_code,
    system_weight,
    observed_weight,
    batch_number=None,
    deflashing_vendor=None,
    source_warehouse=None,
    target_warehouse=None,
    tolerance_kg=0.05,
    observed_by=None,
):
    """Factory: create a Console Weight Mismatch Tracker entry.

    Called by Dash UI when observed_weight deviates from system_weight by more
    than tolerance_kg. Can also be called programmatically.
    """
    try:
        if not process_code or not source_doctype or not source_docname:
            return {
                "ok": False,
                "error": "process_code, source_doctype, and source_docname are required.",
            }

        if system_weight is None or observed_weight is None:
            return {"ok": False, "error": "system_weight and observed_weight are required."}

        if flt(observed_weight, 3) == flt(system_weight, 3):
            return {
                "ok": False,
                "error": "observed_weight equals system_weight; no mismatch to log.",
            }

        diff = abs(flt(observed_weight, 3) - flt(system_weight, 3))
        if diff <= flt(tolerance_kg, 3):
            return {
                "ok": False,
                "error": "Weight difference {0} Kg is within tolerance {1} Kg.".format(
                    diff, tolerance_kg
                ),
            }

        doc = frappe.get_doc(
            {
                "doctype": "Console Weight Mismatch Tracker",
                "process_code": process_code,
                "source_doctype": source_doctype,
                "source_docname": source_docname,
                "lot_number": lot_number,
                "item_code": item_code,
                "batch_number": batch_number or "",
                "system_weight": flt(system_weight, 3),
                "observed_weight": flt(observed_weight, 3),
                "difference_in_weight": flt(observed_weight, 3) - flt(system_weight, 3),
                "tolerance_kg": flt(tolerance_kg, 3),
                "exceeds_tolerance": 1 if diff > flt(tolerance_kg, 3) else 0,
                "deflashing_vendor": deflashing_vendor or "",
                "source_warehouse": source_warehouse or "",
                "target_warehouse": target_warehouse or "",
                "observed_by": observed_by or frappe.session.user,
                "status": "Open",
            }
        )
        doc.insert()
        frappe.db.commit()

        return {
            "ok": True,
            "name": doc.name,
            "status": doc.status,
            "difference_in_weight": doc.difference_in_weight,
            "exceeds_tolerance": doc.exceeds_tolerance,
        }

    except Exception as e:
        frappe.db.rollback()
        return {"ok": False, "error": str(e)}
