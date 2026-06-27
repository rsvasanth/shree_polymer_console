# Copyright (c) 2026, Shree Polymer and Contributors
# License: MIT

import frappe
from frappe.model.document import Document
from frappe.utils import flt


class ConsoleDeflashReceivingEntry(Document):
    """Console-side audit trail for Deflash Receiving Entry.

    Process code: DEFLASH_RECEIVING
    Legacy doctype: shree_polymer_custom_app.Deflashing Receipt Entry (DRE-)
    Native Ops doctype: Stock Entry (Material Transfer, vendor -> U2-Store) +
                        a paired Scrap Stock Entry for scrap_weight.

    Variance tracking is the heart of this process. The variance fields
    (qty_despatched_nos, qty_received_nos, difference_nos*, expected_scrap,
    actual_scrap, scrap_difference*) are populated by the bridge from the
    legacy DRE compute result — Console keeps them visible but does NOT
    compute them in this PR (legacy retains that responsibility per the
    cockpit's legacy-downstream-pipeline-audit). Future Phase 2 can port the
    compute logic onto Console once cutover priorities allow.

    Validation invariants (light):
      1. lot_number is mandatory
      2. product_weight > 0
      3. scrap_weight >= 0
      4. flags.from_local_cache bypasses strict validate (audit-trail path)
    """

    def validate(self):
        if self.flags.get("from_local_cache"):
            return

        if not self.lot_number:
            frappe.throw("Lot Number is mandatory — scan the lot barcode before saving.")

        if flt(self.product_weight) <= 0:
            frappe.throw("Product Weight (Kg) must be greater than zero.")

        if flt(self.scrap_weight) < 0:
            frappe.throw("Scrap Weight (Kg) cannot be negative.")

    def before_insert(self):
        if not self.process_code:
            self.process_code = "DEFLASH_RECEIVING"
        if not self.submitted_by:
            self.submitted_by = frappe.session.user

    def on_submit(self):
        """Update Console Transaction Log with the local doctype reference."""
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
        """Standard 5-step race-safe saga callback. Identical to CDDE / BBIE."""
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

        self.reload()
        ops_st = self.get("ops_sync_status") or ""
        leg_st = self.get("legacy_sync_status") or ""

        if ops_st in ("", "Pending") and leg_st in ("", "Pending"):
            new_aggregate = "Pending"
        elif ops_st == "Success" and leg_st == "Success":
            new_aggregate = "Synced"
        elif ops_st == "Failed" and leg_st == "Failed":
            new_aggregate = "Failed"
        else:
            new_aggregate = "Partial"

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
                    title=f"Deflash Receiving auto-submit failed: {self.name}",
                    message=frappe.get_traceback(),
                )
