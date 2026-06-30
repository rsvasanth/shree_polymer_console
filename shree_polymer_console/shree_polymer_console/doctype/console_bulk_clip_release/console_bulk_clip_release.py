# Copyright (c) 2026, Shree Polymer and contributors
# For license information, please see license.txt

import frappe
from frappe.model.document import Document
from frappe.utils import flt


class ConsoleBulkClipRelease(Document):
    """Console-side audit row for the Bulk Clip Release ceremony.

    Records the moment a Mixing Operator releases a batch of physical clips
    (produced by Sheeting) into the Blanking pool. Each released clip
    references a Console Item Clip Mapping row; on Legacy ack we flip
    is_retired=1 on the local mirror so subsequent scans can't double-release.

    Sync strategy: Both (Parallel)
      - Legacy leg (cautious until Legacy retires): synchronous Bridge call
        creates legacy `Bulk Clip Release` doc; its on_submit runs the legacy
        UPDATE Item Clip Mapping SET is_retired=1.
      - Ops leg (eager): async Bridge call writes only the Stock Entry. Per
        the new Three-Layer Architecture, Ops is NOT sent any process-state
        payload (no Item Clip Mapping write on Ops).

    See Obsidian: SPP Console / Wave 2 — Blanking Chain / 01 Bulk Clip Release.
    """

    PROCESS_CODE = "BULK_CLIP_RELEASE"

    # ───────────────────────────────────────────────────────────────────
    #  Lifecycle hooks
    # ───────────────────────────────────────────────────────────────────

    def before_insert(self):
        """Stamp process_code + submitted_by. Posting date/time fall back to today/now."""
        if not self.process_code:
            self.process_code = self.PROCESS_CODE
        if not self.submitted_by:
            self.submitted_by = frappe.session.user
        if not self.posting_date:
            self.posting_date = frappe.utils.today()
        if not self.posting_time:
            self.posting_time = frappe.utils.nowtime()

    def validate(self):
        """Schema-level invariants. Audit-trail writes via api._safe_local_create
        set flags.from_local_cache=True to bypass strict checks."""
        if self.flags.get("from_local_cache"):
            # Still recompute total_qty — it's a denormalised view and the
            # audit trail wants it correct even on partial payloads.
            self._recompute_total_qty()
            return

        # 1. Non-empty
        if not self.released_clips:
            frappe.throw("Please scan some clips before saving.")

        # 2. Per-row validation: barcode must resolve, mapping must be active,
        #    no duplicates within this release.
        seen_barcodes = set()
        for row in self.released_clips:
            if not row.clip_barcode:
                frappe.throw("Each released clip row needs a clip_barcode.")

            if row.clip_barcode in seen_barcodes:
                frappe.throw(
                    f"Clip {row.clip_barcode} scanned twice in this release."
                )
            seen_barcodes.add(row.clip_barcode)

            # Resolve to a Console Sheeting Clip if not already set
            if not row.source_clip:
                sc_name = frappe.db.get_value(
                    "Console Sheeting Clip",
                    {"barcode_text": row.clip_barcode},
                    "name",
                )
                if not sc_name:
                    frappe.throw(f"Invalid clip barcode: {row.clip_barcode}")
                row.source_clip = sc_name

            # Mapping must be active (is_retired=0) on the Console mirror
            if not row.mapping_name:
                # Look it up by source_clip — submit-path safety net for
                # payloads that didn't go through the per-scan helper.
                mapping = frappe.db.get_value(
                    "Console Item Clip Mapping",
                    {"sheeting_clip": row.source_clip, "is_retired": 0},
                    "name",
                )
                if not mapping:
                    frappe.throw(
                        f"Clip {row.clip_barcode} is already released or has no active mapping."
                    )
                row.mapping_name = mapping
            else:
                # Trust-but-verify the mapping is still active.
                # Skip when Ops has already accepted the record — Legacy ack may
                # have already retired the mappings via _retire_clip_mappings()
                # before auto-submit fires, so this check would spuriously block
                # a valid Ops-accepted submission.
                ops_already_synced = frappe.db.get_value(
                    self.doctype, self.name, "ops_sync_status"
                ) == "Synced" if self.name else False
                if not ops_already_synced:
                    is_retired = frappe.db.get_value(
                        "Console Item Clip Mapping", row.mapping_name, "is_retired"
                    )
                    if is_retired:
                        frappe.throw(
                            f"Clip {row.clip_barcode} (mapping {row.mapping_name}) is already released."
                        )

        # 3. Recompute total_qty
        self._recompute_total_qty()

    def _recompute_total_qty(self):
        self.total_qty = sum(flt(r.qty) for r in (self.released_clips or []))

    def on_submit(self):
        """Emit a Console Transaction Log Pending entry so the Bridge tracks
        this submission. Idempotent on re-submit."""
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
    #  Bridge callback — atomic, intent-aware, BCR-specific mirror flip
    #  (Same pattern as console_inspection.apply_bridge_result, with the
    #  added Item Clip Mapping retirement on Legacy ack.)
    # ───────────────────────────────────────────────────────────────────

    @frappe.whitelist()
    def apply_bridge_result(self, target, status, remote_name=None, error=None, *args, **kwargs):
        """Atomic per-leg update; aggregator is intent-aware (target_system
        decides which legs are required). BCR-specific: when Legacy ack lands
        Synced, flip is_retired=1 on each released clip's Console Item Clip
        Mapping row so subsequent scans correctly see them as released.

        Per the new Three-Layer Architecture, the mirror flip happens AFTER
        Legacy ack (cautious until Legacy is retired). Once Legacy retires,
        the flip can move to on_submit so the experience becomes eager.
        """
        field_prefix = "ops" if target == "Ops" else "legacy"
        leg_status = "Synced" if status == "Success" else "Failed"

        # 1. Atomic per-leg field write
        frappe.db.set_value(
            self.doctype, self.name, {
                f"{field_prefix}_sync_status":  leg_status,
                f"{field_prefix}_reference":    remote_name,
                f"{field_prefix}_error_message": error,
            }, update_modified=False,
        )

        # 2. Retiring the Item Clip Mapping is CONSOLE-LAYER business logic and is
        # done at record creation (create_local_bulk_clip_release), NOT here in the
        # Bridge sync callback and NOT gated on any remote (Ops/Legacy) ack. The
        # callback only records the per-leg sync status for the audit trail.

        # 3. Re-read both legs + intent from DB (snapshot)
        row = frappe.db.get_value(
            self.doctype, self.name,
            ["ops_sync_status", "legacy_sync_status", "target_system"],
            as_dict=True,
        ) or {}
        ops_st    = row.get("ops_sync_status")
        legacy_st = row.get("legacy_sync_status")
        intent    = row.get("target_system") or "Both"

        # 4. Intent-aware aggregator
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

        # 5. Self-heal — re-read final state and correct any concurrent-callback drift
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

        # 6. Auto-submit as soon as the Ops leg succeeds — regardless of the
        #    legacy leg (Ops is the system of record; legacy failures are
        #    captured for manual review but must NOT block submission).
        from shree_polymer_console.shree_polymer_console.bridge_utils import submit_ops_confirmed_mirror
        submit_ops_confirmed_mirror(self.doctype, self.name)

        frappe.db.commit()

    @frappe.whitelist()
    def _retire_clip_mappings(self):
        """Flip is_retired=1 on each released clip's Console Item Clip Mapping.

        CONSOLE-LAYER business logic: releasing a clip frees its active mapping.
        Called from create_local_bulk_clip_release at record creation (Ops-
        confirmed) — NOT from the Bridge callback and NOT gated on Legacy.

        Idempotent — re-running is a no-op (rows already retired stay retired).
        Failures are logged but never block the caller.
        """
        for row in self.released_clips or []:
            # Resolve the mapping from whatever the row carries: stored
            # mapping_name, else the active mapping for source_clip, else the
            # clip's barcode (barcode_text -> Console Sheeting Clip -> mapping).
            # create_local rows carry only clip_barcode, so the barcode path is
            # what actually fires there.
            mapping = row.mapping_name
            if not mapping and row.source_clip:
                mapping = frappe.db.get_value(
                    "Console Item Clip Mapping",
                    {"sheeting_clip": row.source_clip, "is_retired": 0},
                    "name",
                )
            if not mapping and row.clip_barcode:
                sc = frappe.db.get_value(
                    "Console Sheeting Clip", {"barcode_text": row.clip_barcode}, "name"
                ) or row.clip_barcode
                mapping = frappe.db.get_value(
                    "Console Item Clip Mapping",
                    {"sheeting_clip": sc, "is_retired": 0},
                    "name",
                )
            if not mapping:
                continue
            try:
                frappe.db.set_value(
                    "Console Item Clip Mapping", mapping,
                    "is_retired", 1, update_modified=False,
                )
            except Exception:
                frappe.log_error(
                    f"Failed to retire Console Item Clip Mapping {mapping} "
                    f"on Bulk Clip Release {self.name}",
                    "ConsoleBulkClipRelease._retire_clip_mappings",
                )
