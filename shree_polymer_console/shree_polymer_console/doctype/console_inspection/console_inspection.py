# Copyright (c) 2026, Shree Polymer and contributors
# For license information, please see license.txt
#
# ╔══════════════════════════════════════════════════════════════════════════╗
# ║  DECOMMISSIONED — Console Inspection (Unified)                          ║
# ║                                                                          ║
# ║  The unified Console Inspection design has been abandoned.               ║
# ║  All inspection types now write to their dedicated doctypes:             ║
# ║    COMPOUND_INSPECTION → Console Compound Inspection                     ║
# ║    COMPOUND_DEVIATION  → Console Compound Deviation                      ║
# ║    LINE/PATROL/LOT     → Console SPP QC Inspection                       ║
# ║                                                                          ║
# ║  This controller and the DB table are retained to avoid migration        ║
# ║  errors from any orphaned rows. No new code should reference this.       ║
# ╚══════════════════════════════════════════════════════════════════════════╝

import frappe
from frappe.model.document import Document
from frappe.utils import flt


class ConsoleInspection(Document):

    """Unified Console-side inspection record.

    Replaces the per-type doctypes (Console Compound Inspection, Console
    Compound Deviation, Console Quality Inspection). Discriminated by
    `inspection_type` (Link → Console Process Template) — the family
    (Compound / Production) drives identity field selection (mix_barcode
    vs lot_no), Bridge sequence dispatch, and per-type validation.

    Each inspection_type has its own:
      • Process Template (declares Bridge sequence, reading specs, UI component)
      • React component (Dash UI with type-specific UX)
      • Validation function (registered via Process Template.validation_dispatch_method)

    All types share:
      • Common header fields (inspector, posting date/time, qty, status)
      • Polymorphic readings child table (measurements / defect counts /
        visual / dimensional all fit one shape via reading_type discriminator)
      • Sync metadata (Bridge orchestration → QI + SE on Ops + per-family
        legacy doctype on Legacy)
      • Race-free apply_bridge_result with self-heal (Wave 1.5 pattern)
    """

    # ───────────────────────────────────────────────────────────────────
    #  Lifecycle hooks
    # ───────────────────────────────────────────────────────────────────

    def before_insert(self):
        """Auto-fetch process_code and inspection_family from the linked
        Process Template, and stamp submitted_by with the current user."""
        if self.inspection_type:
            tmpl = frappe.db.get_value(
                "Console Process Template",
                self.inspection_type,
                ["process_code", "inspection_family"],
                as_dict=True,
            )
            if tmpl:
                if not self.process_code:
                    self.process_code = tmpl.process_code
                if not self.inspection_family:
                    self.inspection_family = tmpl.inspection_family

        if not self.submitted_by:
            self.submitted_by = frappe.session.user

    def validate(self):
        """Schema-level invariants + type-specific dispatch.

        The audit-trail write path (api._safe_local_create) sets
        flags.from_local_cache=True to bypass strict checks — partial
        Dash payloads still leave a diagnostic record. Desk-UI path
        runs validate strictly.
        """
        if self.flags.get("from_local_cache"):
            return

        # Common required field checks
        if not self.inspection_type:
            frappe.throw("Inspection Type is mandatory")

        if self.inspection_family == "Compound" and not self.mix_barcode:
            frappe.throw("Mix Barcode is mandatory for Compound family inspections")
        if self.inspection_family == "Production" and not self.lot_no:
            frappe.throw("Lot No is mandatory for Production family inspections")

        # Type-specific dispatch — every inspection_type can register a
        # custom validation function in Console Process Template.
        # validation_dispatch_method. This stays Frappe-native: function
        # is named, lives in shree_polymer_console.api, and gets called
        # with the doc as its argument.
        dispatch = frappe.db.get_value(
            "Console Process Template",
            self.inspection_type,
            "validation_dispatch_method",
        )
        if dispatch:
            self._dispatch_type_validate(dispatch)

    def _dispatch_type_validate(self, fn_name):
        """Resolve and call the named validation function from api.py."""
        try:
            from shree_polymer_console.shree_polymer_console import api as console_api
            fn = getattr(console_api, fn_name, None)
            if callable(fn):
                fn(self)
        except Exception as e:
            frappe.log_error(
                title=f"Console Inspection validation dispatch error: {fn_name}",
                message=frappe.get_traceback(),
            )
            # Re-raise validation errors so they block submit; swallow others
            # (e.g. genuine bugs in dispatch fn — logged, but don't block ops)
            if isinstance(e, frappe.ValidationError):
                raise

    def on_submit(self):
        """Emit a Console Transaction Log Pending entry for the Bridge to track.

        Idempotent: if a log already exists for this reference_id, refresh
        its status to Pending. Otherwise create a fresh log.
        """
        if not self.reference_id:
            return

        log_name = frappe.db.get_value(
            "Console Transaction Log", {"reference_id": self.reference_id}, "name"
        )
        if log_name:
            try:
                log = frappe.get_doc("Console Transaction Log", log_name)
                log.process_code = self.process_code
                log.status = "Pending"
                log.save(ignore_permissions=True)
            except Exception:
                pass
        else:
            try:
                frappe.get_doc({
                    "doctype": "Console Transaction Log",
                    "reference_id": self.reference_id,
                    "process_code": self.process_code,
                    "status": "Pending",
                    "target_system": self.target_system or "Both",
                }).insert(ignore_permissions=True)
            except Exception:
                pass

    # ───────────────────────────────────────────────────────────────────
    #  Bridge callback — atomic, race-free, self-healing
    #  (Same pattern as Wave 1.5 — see console_master_batch_mixing.py)
    # ───────────────────────────────────────────────────────────────────

    @frappe.whitelist()
    def apply_bridge_result(self, target, status, remote_name=None, error=None, *args, **kwargs):
        """Atomic per-leg update via frappe.db.set_value to avoid race when
        Ops + Legacy callbacks land near-simultaneously.

        Each call writes only its own leg's fields, then re-reads the
        aggregate state from DB (never from in-memory) to compute sync_status.
        Self-heal step at the end corrects any concurrent-callback drift.
        Auto-submit fetches a fresh Document instance to avoid submitting
        on a stale memory state.
        """
        field_prefix = "ops" if target == "Ops" else "legacy"
        leg_status = "Synced" if status == "Success" else "Failed"

        # 1. Atomic per-field write for THIS leg
        frappe.db.set_value(
            self.doctype, self.name, {
                f"{field_prefix}_sync_status":  leg_status,
                f"{field_prefix}_reference":    remote_name,
                f"{field_prefix}_error_message": error,
            }, update_modified=False,
        )

        # 2. Re-read BOTH legs + target_system intent from DB (atomic snapshot)
        row = frappe.db.get_value(
            self.doctype, self.name,
            ["ops_sync_status", "legacy_sync_status", "target_system"],
            as_dict=True,
        ) or {}
        ops_st    = row.get("ops_sync_status")
        legacy_st = row.get("legacy_sync_status")
        intent    = row.get("target_system") or "Both"

        # 3. Intent-aware aggregate
        # Only consider legs that were actually attempted per target_system.
        # For Rejected CIs, target_system="Ops" — Legacy was intentionally
        # skipped, so its Pending state shouldn't block Success.
        ops_required    = intent in ("Both", "Ops")
        legacy_required = intent in ("Both", "Legacy")

        ops_done    = (ops_st    == "Synced") if ops_required    else True
        legacy_done = (legacy_st == "Synced") if legacy_required else True

        ops_failed    = ops_required    and ops_st    == "Failed"
        legacy_failed = legacy_required and legacy_st == "Failed"

        ops_partial    = ops_required    and ops_st    == "Synced"
        legacy_partial = legacy_required and legacy_st == "Synced"

        if ops_done and legacy_done:
            new_sync = "Success"
        elif ops_failed or legacy_failed:
            new_sync = "Failed"
        elif ops_partial or legacy_partial:
            new_sync = "Partial"
        else:
            new_sync = "Pending"

        set_payload = {"sync_status": new_sync}
        if error:
            set_payload["error_log_summary"] = str(error).split("\n")[0][:140]
        frappe.db.set_value(self.doctype, self.name, set_payload, update_modified=False)

        # 4. Self-heal: re-read final state from DB. If a concurrent callback
        # regressed sync_status (e.g. wrote 'Partial' AFTER another caller wrote
        # 'Success'), correct it. Uses the same intent-aware computation so
        # Ops-only / Legacy-only intents heal correctly too.
        final = frappe.db.get_value(
            self.doctype, self.name,
            ["ops_sync_status", "legacy_sync_status", "sync_status",
             "docstatus", "target_system"],
            as_dict=True,
        ) or {}

        intent_f = final.get("target_system") or "Both"
        ops_f    = final.get("ops_sync_status")
        legacy_f = final.get("legacy_sync_status")
        ops_ok    = (ops_f    == "Synced") if intent_f in ("Both", "Ops")    else True
        legacy_ok = (legacy_f == "Synced") if intent_f in ("Both", "Legacy") else True

        if ops_ok and legacy_ok and final.get("sync_status") != "Success":
            frappe.db.set_value(
                self.doctype, self.name,
                "sync_status", "Success", update_modified=False,
            )
            final["sync_status"] = "Success"

        # 5. Auto-submit when sync_status is Success and doc is still Draft —
        # fetch FRESH doc, never use self (which has stale memory state).
        if final.get("sync_status") == "Success" and final.get("docstatus") == 0:
            fresh = frappe.get_doc(self.doctype, self.name)
            if fresh.docstatus == 0:
                try:
                    fresh.submit()
                except Exception as e:
                    frappe.log_error(
                        f"Auto-submit failed for {fresh.name}: {e}",
                        f"apply_bridge_result.{self.doctype}",
                    )

        frappe.db.commit()
