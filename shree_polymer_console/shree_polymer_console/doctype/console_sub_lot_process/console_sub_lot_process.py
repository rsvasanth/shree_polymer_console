# Copyright (c) 2026, Shree Polymer and contributors
# For license information, please see license.txt

import frappe
from frappe.model.document import Document
from frappe.utils import flt


class ConsoleSubLotProcess(Document):
    def validate(self):
        # Audit-trail writes (_safe_local_create) skip strict checks so a
        # partial Dash payload still leaves a diagnostic record.
        if self.flags.get("from_local_cache"):
            return
        if not self.get("items"):
            frappe.throw("At least one Sub Lot item is mandatory")

    def before_insert(self):
        self.process_code = "SUB_LOT_PROCESS"
        if not self.submitted_by:
            self.submitted_by = frappe.session.user

    def on_submit(self):
        """Emits a log entry for the Bridge to track this transaction."""
        if not self.reference_id:
            return

        # Ensure a Transaction Log exists for this submission
        if not frappe.db.exists("Console Transaction Log", {"reference_id": self.reference_id}):
            try:
                frappe.get_doc({
                    "doctype": "Console Transaction Log",
                    "reference_id": self.reference_id,
                    "process_code": self.process_code,
                    "status": "Pending",
                    "target_system": self.target_system or "Both",
                }).insert(ignore_permissions=True)
            except Exception:
                frappe.log_error(
                    f"Console Transaction Log upsert failed for {self.reference_id}",
                    "ConsoleSubLotProcess.on_submit",
                )

    @frappe.whitelist()
    def apply_bridge_result(self, target, status, remote_name=None, error=None, *args, **kwargs):
        """Atomic per-leg update via frappe.db.set_value to avoid race when Ops + Legacy
        callbacks land near-simultaneously.

        Each call writes only its own leg's fields, then re-reads the aggregate state
        from DB (never from in-memory) to compute sync_status. Auto-submit fetches a
        fresh Document instance to avoid submitting on a stale memory state.

        Legacy failures are intentionally non-blocking: legacy_sync_status='Failed'
        is the manual-review signal; it must never gate submission.
        """
        field_prefix = "ops" if target == "Ops" else "legacy"
        leg_status = "Synced" if status == "Success" else "Failed"

        # 1. Atomic per-field write for THIS leg
        frappe.db.set_value(self.doctype, self.name, {
            f"{field_prefix}_sync_status": leg_status,
            f"{field_prefix}_reference": remote_name,
            f"{field_prefix}_error_message": error,
        }, update_modified=False)

        # 2. Re-read BOTH legs from DB (atomic snapshot)
        row = frappe.db.get_value(
            self.doctype, self.name,
            ["ops_sync_status", "legacy_sync_status"],
            as_dict=True,
        ) or {}
        ops_st = row.get("ops_sync_status")
        legacy_st = row.get("legacy_sync_status")

        # 3. Aggregate
        if ops_st == "Synced" and legacy_st == "Synced":
            new_sync = "Success"
        elif ops_st == "Failed" or legacy_st == "Failed":
            new_sync = "Failed"
        elif ops_st == "Synced" or legacy_st == "Synced":
            new_sync = "Partial"
        else:
            new_sync = "Pending"

        set_payload = {"sync_status": new_sync}
        if error:
            set_payload["error_log_summary"] = str(error).split("\n")[0][:140]
        frappe.db.set_value(self.doctype, self.name, set_payload, update_modified=False)

        # 4. Self-heal: re-read final state from DB. If a concurrent callback
        # regressed sync_status (e.g. wrote 'Partial' AFTER another caller wrote
        # 'Success'), correct it.
        final = frappe.db.get_value(
            self.doctype, self.name,
            ["ops_sync_status", "legacy_sync_status", "sync_status", "docstatus"],
            as_dict=True,
        ) or {}

        if (
            final.get("ops_sync_status") == "Synced"
            and final.get("legacy_sync_status") == "Synced"
            and final.get("sync_status") != "Success"
        ):
            frappe.db.set_value(
                self.doctype, self.name,
                "sync_status", "Success", update_modified=False,
            )
            final["sync_status"] = "Success"

        # 5. Auto-submit when Ops leg has Synced and doc is still Draft.
        # Fetch FRESH doc, never use self (stale memory state).
        # Legacy failures are intentionally non-blocking.
        if final.get("ops_sync_status") == "Synced" and final.get("docstatus") == 0:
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
