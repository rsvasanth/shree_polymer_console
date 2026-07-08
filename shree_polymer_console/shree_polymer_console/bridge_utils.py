# -*- coding: utf-8 -*-
# Copyright (c) 2026, Shree Polymer Products and contributors
# For license information, please see license.txt
"""Shared Bridge-callback helpers.

One place for the "submit an Ops-confirmed mirror" logic that every Console
process doctype's ``apply_bridge_result`` needs. Previously each of ~24
doctypes hand-rolled this auto-submit block, with three recurring defects:

  1. A bare ``except`` swallowed the submit failure silently, so a doc whose
     Ops leg had already committed got stranded at ``docstatus=0`` forever
     (the dual-brain "warning treated as failure" bug).
  2. The mirror submit re-ran Console-side ``validate()`` and core link
     validation, which transiently fail while reference masters (e.g. Console
     Batch) are still catching up via stock-sync ("Could not find Batch No: X")
     — even though Ops, the system of record, already validated the business
     transaction.
  3. Inconsistent gating — some variants let an aggregate status that folds in
     the *Legacy* leg influence behaviour. Legacy is a parallel capture/fallback
     system and must never gate Console record submission.

This helper fixes all three uniformly: it gates ONLY on the Ops leg, skips the
Console-side re-validation that Ops already owns, and SURFACES any residual
failure instead of swallowing it.
"""

from __future__ import unicode_literals

import json

import frappe


def submit_ops_confirmed_mirror(doctype, name, error_field="submit_error"):
    """Auto-submit a Console mirror doc once its Ops leg is confirmed Success.

    Ops is the system of record. We skip the Console controller ``validate()``
    (``from_local_cache``) and core link validation (``ignore_links``) so the
    mirror is not stranded at ``docstatus=0`` by local state that is still
    catching up via stock-sync, or by a Console rule re-litigating what Ops
    already validated. Any residual failure is surfaced on ``error_field`` (when
    the doctype defines it) and logged — never swallowed, never propagated (this
    runs inside the Bridge callback, where an exception would break the reply).

    Gates strictly on ``ops_sync_status`` — never Legacy, never an aggregate that
    folds Legacy in.

    Returns True if the doc is at ``docstatus=1`` after the call, else False.
    """
    snapshot = frappe.db.get_value(
        doctype, name, ["ops_sync_status", "docstatus"], as_dict=True
    ) or {}

    if snapshot.get("docstatus") == 1:
        return True
    # Never bridge-auto-submit an amendment: amended docs are manual corrections
    # and must be submitted by a human after review. Only SOME submittable
    # doctypes carry an `amended_from` column — read it ONLY when the field
    # exists. Selecting it unconditionally errors with "Unknown column
    # 'amended_from'" for doctypes that lack it (e.g. Master Batch Mixing,
    # Sheeting, Compound Inspection), which strands the mirror at docstatus=0.
    if frappe.get_meta(doctype).has_field("amended_from") and frappe.db.get_value(
        doctype, name, "amended_from"
    ):
        return False
    # Ops-success sentinel differs across doctypes: some write "Success", others
    # "Synced" at the leg level. Both mean the Ops leg committed — accept either.
    ops_ok = snapshot.get("ops_sync_status") in ("Success", "Synced")
    if not (ops_ok and snapshot.get("docstatus") == 0):
        return False

    fresh = frappe.get_doc(doctype, name)
    has_error_field = fresh.meta.has_field(error_field)

    try:
        fresh.flags.from_local_cache = True   # skip controller validate()
        fresh.flags.ignore_links = True       # skip core link validation (sync-lag masters)
        fresh.submit()
        # Healed: clear any previously-surfaced auto-submit error.
        if has_error_field and frappe.db.get_value(doctype, name, error_field):
            frappe.db.set_value(doctype, name, error_field, None, update_modified=False)
        return True
    except Exception as e:
        # Surface, do NOT swallow.
        if has_error_field:
            frappe.db.set_value(doctype, name, error_field, str(e)[:500], update_modified=False)
        frappe.log_error(
            f"Auto-submit failed for {name}: {e}",
            f"apply_bridge_result.{doctype}",
        )
        return False


@frappe.whitelist()
def heal_stuck_mirrors(doctypes=None, limit=1000):
    """One-shot recovery for mirrors stranded at docstatus=0 by the old swallow bug.

    Finds Console process docs whose Ops leg succeeded (ops_sync_status in
    Success/Synced) but that are still Draft because the previous auto-submit
    failed silently, and re-runs the now-fixed submit via
    ``submit_ops_confirmed_mirror``. Safe to run repeatedly; idempotent. Read it
    as: "submit everything Ops already committed but Console never finished."

    Returns a per-doctype {stuck, healed} tally. Run after deploy+migrate:
        bench --site <site> execute \
          shree_polymer_console.shree_polymer_console.bridge_utils.heal_stuck_mirrors
    """
    if isinstance(doctypes, str):
        doctypes = json.loads(doctypes) if doctypes.strip().startswith("[") else [doctypes]

    if not doctypes:
        doctypes = [
            d.name
            for d in frappe.get_all(
                "DocType", filters={"is_submittable": 1, "name": ["like", "Console %"]},
                fields=["name"],
            )
            if frappe.get_meta(d.name).has_field("ops_sync_status")
        ]

    report = {}
    for dt in doctypes:
        if not frappe.get_meta(dt).has_field("ops_sync_status"):
            continue
        stuck = frappe.get_all(
            dt,
            filters={"ops_sync_status": ["in", ["Success", "Synced"]], "docstatus": 0},
            pluck="name",
            limit_page_length=int(limit),
        )
        healed = sum(1 for name in stuck if submit_ops_confirmed_mirror(dt, name))
        if stuck:
            report[dt] = {"stuck": len(stuck), "healed": healed}
        frappe.db.commit()
    return report
