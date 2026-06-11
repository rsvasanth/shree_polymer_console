# -*- coding: utf-8 -*-
# Copyright (c) 2026, Shree Polymer Products and contributors
# For license information, please see license.txt
"""Console SPP QC Inspection — legacy-aligned controller.

Replaces the old tolerance-band-reading controller. New mental model matches
legacy `Inspection Entry` on spp15.local:

  - Defect-row child table (NOT parameter/tolerance readings)
  - Template-driven defect set per (inspection_type, item_code) with stage default
  - Bidirectional UoM (Nos ↔ Kgs) carried on the parent
  - Specifications (id/od/hardness/thickness) captured per-inspection
  - PDIR variance fields preserved for Final Visual flow

Bridge integration follows the existing pattern: build_transaction_payload →
initialize_submission → execute_submission_step → apply_bridge_result.
"""

from __future__ import unicode_literals

import uuid

import frappe
from frappe.model.document import Document
from frappe.utils import cint, flt, nowtime, today


PROCESS_CODE = "QUALITY_CONTROL"
MOULDING_TYPES = ("Line Inspection", "Patrol Inspection", "Lot Inspection")
NOS_ONLY_TYPES = ("Incoming Inspection", "Final Visual Inspection")


class ConsoleSPPQCInspection(Document):

    # ---------------------------------------------------------------------
    # Lifecycle
    # ---------------------------------------------------------------------

    def validate(self):
        # Bridge audit-trail writes use _safe_local_create and skip strict
        # validation so a partial Dash payload still leaves a diagnostic row.
        if self.flags.get("from_local_cache"):
            return

        self._init_sync_fields()
        self._validate_identity()
        self._resolve_template()
        self._validate_and_aggregate_defects()
        self._compute_uom_conversions()
        self._compute_rejection_percentage()
        self._validate_totals()

    def on_submit(self):
        if not self.reference_id:
            return
        if not frappe.db.exists("Console Transaction Log", {"reference_id": self.reference_id}):
            frappe.get_doc({
                "doctype": "Console Transaction Log",
                "reference_id": self.reference_id,
                "process_code": self.process_code or PROCESS_CODE,
                "status": "Pending",
                "target_system": "Both",
            }).insert(ignore_permissions=True)

    def on_cancel(self):
        """Atomic rollback: Ops Stock Entry first, then local status flip.

        If Ops cannot cancel the SE (stock consumed downstream), this raises
        and the local cancellation aborts — we never half-cancel.
        """
        se_ref = self.stock_entry_reference
        if se_ref:
            if "shree_polymer_ops" in frappe.get_installed_apps():
                try:
                    se_doc = frappe.get_doc("Stock Entry", se_ref)
                    if se_doc.docstatus == 1:
                        se_doc.cancel()
                except Exception as e:
                    frappe.throw(
                        f"Cannot cancel: failed to cancel linked Stock Entry "
                        f"<b>{se_ref}</b> on Ops. Error: {e}"
                    )
            else:
                from shree_polymer_console.shree_polymer_console.stock_sync import call_ops_api
                try:
                    call_ops_api(
                        "frappe.client.cancel",
                        doctype="Stock Entry",
                        name=se_ref,
                    )
                except Exception as e:
                    frappe.throw(
                        f"Cannot cancel: failed to cancel Stock Entry "
                        f"<b>{se_ref}</b> on Ops. Error: {e}"
                    )

        # Mark transaction log if present
        if self.reference_id:
            log_name = frappe.db.get_value(
                "Console Transaction Log",
                {"reference_id": self.reference_id},
                "name",
            )
            if log_name:
                frappe.db.set_value(
                    "Console Transaction Log",
                    log_name,
                    "status",
                    "Cancelled",
                )

    # ---------------------------------------------------------------------
    # Validation helpers (private)
    # ---------------------------------------------------------------------

    def _init_sync_fields(self):
        self.process_code = self.process_code or PROCESS_CODE
        if not self.reference_id:
            self.reference_id = str(uuid.uuid4())
        if not self.submitted_by:
            self.submitted_by = frappe.session.user
        if not self.posting_date:
            self.posting_date = today()
        if not self.posting_time:
            self.posting_time = nowtime()

    def _validate_identity(self):
        if not self.inspector_code:
            frappe.throw("Inspector ID is mandatory.")
        if not frappe.db.exists("Console Employee", self.inspector_code):
            frappe.throw(f"Inspector <b>{self.inspector_code}</b> not found in Console Employee master.")

        if not self.product_ref_no:
            frappe.throw("Product Ref No (Item) is mandatory.")
        if not frappe.db.exists("Console Item", self.product_ref_no):
            frappe.throw(f"Item <b>{self.product_ref_no}</b> not found in Console Item master.")

        if self.machine_no and not frappe.db.exists("Console Workstation", self.machine_no):
            frappe.throw(f"Workstation <b>{self.machine_no}</b> not found in Console Workstation master.")

        if self.batch_no and not frappe.db.exists("Console Batch", self.batch_no):
            frappe.throw(f"Batch <b>{self.batch_no}</b> not found in Console Batch master.")

        # Backfill inspector_name if missing
        if not self.inspector_name and self.inspector_code:
            self.inspector_name = (
                frappe.db.get_value("Console Employee", self.inspector_code, "employee_name")
                or self.inspector_code
            )

    def _resolve_template(self):
        """Look up template by (inspection_type, item) with stage-default fallback.

        Strict gate: if neither a per-item template nor a stage default exists,
        block submission with a clear escalation message.
        """
        if not self.inspection_type:
            frappe.throw("Inspection Type is mandatory.")

        # 1. Per-item override
        template = frappe.db.get_value(
            "Console SPP Inspection Template",
            {
                "inspection_type": self.inspection_type,
                "item_code": self.product_ref_no,
                "is_active": 1,
            },
            "name",
        )

        # 2. Stage default (item_code IS NULL)
        if not template:
            stage_default = frappe.db.sql(
                """SELECT name FROM `tabConsole SPP Inspection Template`
                   WHERE inspection_type = %(it)s
                     AND (item_code IS NULL OR item_code = '')
                     AND is_active = 1
                   LIMIT 1""",
                {"it": self.inspection_type},
                as_dict=True,
            )
            template = stage_default[0]["name"] if stage_default else None

        if not template:
            frappe.throw(
                f"No active inspection template found for "
                f"<b>{self.inspection_type}</b> on item <b>{self.product_ref_no}</b>. "
                f"Configure a stage-default or per-item template on the Ops site first."
            )

        self.template_used = template

    def _validate_and_aggregate_defects(self):
        """Validate every defect_type against the resolved template and aggregate.

        Empty `items` is allowed (zero-defect inspection — clean run). When
        rows are present, each defect_type must be permitted by the template
        and traceability fields are backfilled from the parent.
        """
        if not self.items:
            self.total_rejected_qty = 0
            return

        template = frappe.get_doc("Console SPP Inspection Template", self.template_used)
        allowed = {row.defect_type for row in (template.defects or [])}
        if not allowed:
            frappe.throw(
                f"Template <b>{self.template_used}</b> has no defect types configured. "
                f"Add at least one defect type before submitting an inspection."
            )

        total_rejected = 0
        for row in self.items:
            if not row.defect_type:
                frappe.throw(f"Defect Type is mandatory on every row (row {row.idx}).")
            if row.defect_type not in allowed:
                frappe.throw(
                    f"Defect <b>{row.defect_type}</b> on row {row.idx} is not part of "
                    f"the <b>{self.inspection_type}</b> template for item "
                    f"<b>{self.product_ref_no}</b>. Add it to the template first."
                )

            # Auto-fill display label from master
            if not row.defect_label:
                row.defect_label = (
                    frappe.db.get_value("Console SPP Defect Type", row.defect_type, "defect_label")
                    or row.defect_type
                )

            # Carry traceability from parent (legacy mirror behaviour)
            row.machine_no = row.machine_no or (self.machine_no or "")
            row.inspector_code = row.inspector_code or self.inspector_code
            row.inspector_name = row.inspector_name or self.inspector_name
            row.operator_name = row.operator_name or self.operator_name
            row.product_ref_no = row.product_ref_no or self.product_ref_no
            row.batch_no = row.batch_no or (str(self.batch_no) if self.batch_no else "")
            row.lot_no = row.lot_no or self.lot_no

            qty = cint(row.rejected_qty) or 0
            if qty < 0:
                frappe.throw(f"Rejected Qty cannot be negative (row {row.idx}).")
            total_rejected += qty

            # Per-row weight (only meaningful for moulding inspections)
            if self.inspection_type in MOULDING_TYPES and self.one_no_qty_equal_kgs:
                row.rejected_qty_kg = qty * flt(self.one_no_qty_equal_kgs)
            else:
                row.rejected_qty_kg = 0.0

        # Parent total is authoritative — sum of child rows overrides any UI value
        self.total_rejected_qty = total_rejected

    def _compute_uom_conversions(self):
        """Bidirectional Nos ↔ Kgs conversion for moulding inspections."""
        if self.inspection_type not in MOULDING_TYPES:
            # Incoming / Final Visual: Nos only, no conversion
            self.one_no_qty_equal_kgs = 0.0
            self.one_kg_equal_nos = 0.0
            self.total_inspected_qty_nos = flt(self.total_inspected_qty)
            self.total_inspected_qty_kgs = 0.0
            self.total_rejected_qty_kg = 0.0
            return

        # Resolve piece weight from mould spec if not already populated.
        # Mirror validate_lot_number: resolve the Console Mould Specification and
        # compute (avg_blank_wtproduct_gms + shell_weight)/1000 when the stored
        # one_no_qty_equal_kgs is absent/zero (legacy parity).
        if self.mould_reference and not self.one_no_qty_equal_kgs:
            from shree_polymer_console.shree_polymer_console.api import (
                _resolve_work_planning_mould_spec,
                _piece_weight_kgs,
            )
            spec = _resolve_work_planning_mould_spec(self.mould_reference, self.product_ref_no)
            piece_weight = _piece_weight_kgs(spec.name) if spec else None
            if piece_weight:
                self.one_no_qty_equal_kgs = flt(piece_weight)

        ppw = flt(self.one_no_qty_equal_kgs)
        if ppw > 0:
            self.one_kg_equal_nos = 1.0 / ppw
            self.total_rejected_qty_kg = flt(self.total_rejected_qty) * ppw
        else:
            self.one_kg_equal_nos = 0.0
            self.total_rejected_qty_kg = 0.0

        # Bidirectional inspected totals
        inspected_nos = flt(self.total_inspected_qty_nos) or flt(self.total_inspected_qty)
        self.total_inspected_qty_nos = inspected_nos
        if ppw > 0:
            self.total_inspected_qty_kgs = inspected_nos * ppw

    def _compute_rejection_percentage(self):
        if flt(self.total_inspected_qty) > 0:
            self.total_rejected_qty_in_percentage = (
                flt(self.total_rejected_qty) / flt(self.total_inspected_qty)
            ) * 100.0
        else:
            self.total_rejected_qty_in_percentage = 0.0

    def _validate_totals(self):
        inspected = flt(self.total_inspected_qty)
        rejected = flt(self.total_rejected_qty)
        if inspected < 0:
            frappe.throw("Total Inspected Qty cannot be negative.")
        if rejected < 0:
            frappe.throw("Total Rejected Qty cannot be negative.")
        if rejected > inspected:
            frappe.throw(
                f"Total Rejected Qty ({rejected}) cannot exceed Total Inspected Qty "
                f"({inspected})."
            )

    # ---------------------------------------------------------------------
    # Bridge callback
    # ---------------------------------------------------------------------

    @frappe.whitelist()
    def apply_bridge_result(self, target, status, remote_name=None, error=None, *args, **kwargs):
        """Per-leg callback. Updates ops_/legacy_ fields atomically.

        Note: there is no aggregate `sync_status` field on this doctype
        (intentional simplification vs. Console Inspection — supervisors look
        at the two leg-status fields directly).
        """
        field_prefix = "ops" if target == "Ops" else "legacy"
        leg_status = "Success" if status == "Success" else "Failed"

        # Extract Stock Entry name from Ops result if present
        stock_entry_ref = None
        if target == "Ops" and args:
            captured_msg = args[0]
            if isinstance(captured_msg, dict):
                results = captured_msg.get("results") or {}
                se_res = results.get("ops_rejection_stock_entry") or {}
                if isinstance(se_res, dict) and se_res.get("name"):
                    stock_entry_ref = se_res.get("name")

        payload = {
            f"{field_prefix}_sync_status": leg_status,
            f"{field_prefix}_name": remote_name,
            f"{field_prefix}_error_message": (str(error) if error else None),
        }
        if stock_entry_ref:
            payload["stock_entry_reference"] = stock_entry_ref

        frappe.db.set_value(self.doctype, self.name, payload, update_modified=False)

        # Auto-submit when the Ops leg succeeds and doc is still Draft.
        # Legacy failures are recorded for manual review but must NOT block submission;
        # Ops is the system of record.
        snapshot = frappe.db.get_value(
            self.doctype, self.name,
            ["ops_sync_status", "legacy_sync_status", "docstatus"],
            as_dict=True,
        ) or {}
        if snapshot.get("ops_sync_status") == "Success" and snapshot.get("docstatus") == 0:
            try:
                fresh = frappe.get_doc(self.doctype, self.name)
                fresh.submit()
            except Exception as e:
                frappe.log_error(
                    f"Auto-submit failed for {self.name}: {e}",
                    f"apply_bridge_result.{self.doctype}",
                )

        frappe.db.commit()
