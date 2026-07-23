# Copyright (c) 2026, Shree Polymer and contributors
# For license information, please see license.txt
"""Production traceback — phase 2 (critical analysis) + phase 3 (analytics).

Reads the Console Trace Edge graph written by trace_graph.py. All functions are
read-only and whitelisted for the dash. See MEMORY: production-traceback-system.
"""

import frappe
from frappe.utils import flt, get_datetime, now_datetime

# ── Phase-2 config ─────────────────────────────────────────────────────────

# A non-terminal identity that hasn't advanced within this many hours of the
# step that PRODUCED it is "stuck". Keyed by that producing process_code.
_STUCK_THRESHOLDS = {
    "MASTER_BATCH_MIXING": 48,
    "FINAL_BATCH_MIXING": 48,
    "COMPOUND_INSPECTION": 48,
    "SHEETING_PROCESS": 72,
    "CUT_BIT_TRANSFER": 72,
    "BLANKING_DC_ENTRY": 72,
    "BLANK_BIN_INWARD": 72,
    "MOULDING_PRODUCTION_ENTRY": 72,
    "LINE_INSPECTION": 48,
    "PATROL_INSPECTION": 48,
    "LOT_INSPECTION": 72,
    "DEFLASH_DISPATCH": 120,     # vendor turnaround
    "DEFLASH_RECEIVING": 72,
    "INCOMING_INSPECTION": 72,
    "SUB_LOT_PROCESS": 48,
    "FINISHING_PICKUP": 24,
    "FINISHING_PROCESS": 24,
    "QUALITY_CONTROL": 168,      # FVI -> packing, 7 days
    "PDIR_ENTRY": 168,
}
_DEFAULT_THRESHOLD = 72
_TERMINAL = {"PACKING"}  # a carton is the end of the production chain

# group_by allowlist -> column (prevents SQL injection on the hotspot rollup)
_HOTSPOT_COLS = {
    "process_code": "process_code",
    "operator": "operator",
    "workstation": "workstation",
    "vendor": "vendor",
}


def _age_hours(ts, now_dt):
    if not ts:
        return 0.0
    return (now_dt - get_datetime(ts)).total_seconds() / 3600.0


# ── Phase 2.1 — stuck-lot detection ────────────────────────────────────────

@frappe.whitelist()
def find_stuck_lots(now=None):
    """Identities that entered the chain but haven't advanced to their next
    step within the per-process threshold. Excludes terminal cartons and
    identities already consumed forward into a new identity."""
    now_dt = get_datetime(now) if now else now_datetime()

    # Consumed *forward* = appears as an input to a real transform (input != output).
    consumed_forward = {
        r.input_identity for r in frappe.get_all(
            "Console Trace Edge",
            filters=[["input_identity", "!=", ""]],
            fields=["input_identity", "output_identity"],
        ) if r.input_identity != r.output_identity
    }

    # Latest edge per output identity.
    latest = {}
    for r in frappe.get_all(
        "Console Trace Edge",
        fields=["output_identity", "process_code", "posting_datetime",
                "reference_id", "output_item"],
        order_by="posting_datetime desc",
    ):
        latest.setdefault(r.output_identity, r)

    stuck = []
    for oid, r in latest.items():
        if not oid or r.process_code in _TERMINAL or oid in consumed_forward:
            continue
        thr = _STUCK_THRESHOLDS.get(r.process_code, _DEFAULT_THRESHOLD)
        age = _age_hours(r.posting_datetime, now_dt)
        if age >= thr:
            stuck.append({
                "identity": oid, "item": r.output_item, "last_step": r.process_code,
                "age_hours": round(age, 1), "threshold_hours": thr,
                "reference_id": r.reference_id,
                "since": str(r.posting_datetime) if r.posting_datetime else None,
            })
    return sorted(stuck, key=lambda x: -x["age_hours"])


# ── Phase 2.2 — Ops <-> Legacy divergence (retires with legacy) ────────────

@frappe.whitelist()
def find_divergence(limit=200):
    """Steps that succeeded on Ops but did NOT succeed on Legacy — the split-brain
    surface (today's packing / FVI failures). Retires when legacy retires."""
    return frappe.get_all(
        "Console Trace Edge",
        filters={"ops_status": "Success",
                 "legacy_status": ["in", ["Failed", "Pending"]]},
        fields=["reference_id", "process_code", "input_identity", "output_identity",
                "legacy_status", "legacy_doc", "ops_doc", "posting_datetime"],
        order_by="posting_datetime desc",
        limit_page_length=int(limit),
    )


# ── Phase 2.3 — qty reconciliation / loss accounting ───────────────────────

@frappe.whitelist()
def qty_anomalies(tolerance=0.03, limit=200):
    """Same-ITEM hops where output qty exceeds input qty beyond tolerance — a
    physically impossible gain (over-issue). Restricted to input_item ==
    output_item: item-changing transforms (compound->T, MB->compound, P->F,
    Kg->Nos) legitimately change qty/uom and are NOT flagged; splits (one input
    -> smaller same-item children) have out<=in per edge so never false-flag."""
    tol = flt(tolerance)
    rows = frappe.get_all(
        "Console Trace Edge",
        fields=["reference_id", "process_code", "input_identity", "output_identity",
                "input_item", "output_item", "qty_in", "qty_out", "uom", "posting_datetime"],
        order_by="posting_datetime desc",
        limit_page_length=int(limit) * 4,
    )
    out = []
    for r in rows:
        # Same physical item only — otherwise qty change is expected, not an anomaly.
        if not r.input_item or r.input_item != r.output_item:
            continue
        qi, qo = flt(r.qty_in), flt(r.qty_out)
        if qi <= 0 or qo <= 0 or qo <= qi * (1 + tol):
            continue
        out.append({
            "reference_id": r.reference_id, "process_code": r.process_code,
            "input_identity": r.input_identity, "output_identity": r.output_identity,
            "item": r.input_item, "qty_in": qi, "qty_out": qo, "uom": r.uom,
            "gain_pct": round((qo / qi - 1) * 100, 1),
            "since": str(r.posting_datetime) if r.posting_datetime else None,
        })
        if len(out) >= int(limit):
            break
    return out


# ── Phase 2.4 — rejection hot-spot rollup ──────────────────────────────────

@frappe.whitelist()
def rejection_hotspots(group_by="process_code", since=None, limit=100):
    """Aggregate rejection qty + defect types from inspection/FVI edges,
    grouped by process / operator / workstation / vendor."""
    col = _HOTSPOT_COLS.get(group_by, "process_code")
    conds = ["d.parent = e.name"]
    params = {}
    if since:
        conds.append("e.posting_datetime >= %(since)s")
        params["since"] = since
    rows = frappe.db.sql(
        f"""
        SELECT COALESCE(e.`{col}`, '(none)') AS bucket,
               d.defect_type              AS defect_type,
               SUM(d.rejected_qty)        AS rejected_nos,
               SUM(d.rejected_qty_kg)     AS rejected_kg,
               COUNT(*)                   AS occurrences
        FROM `tabConsole Trace Defect` d
        JOIN `tabConsole Trace Edge`  e ON {" AND ".join(conds)}
        GROUP BY bucket, d.defect_type
        ORDER BY rejected_nos DESC
        LIMIT {int(limit)}
        """, params, as_dict=True)
    return rows


# ── Phase 3 — analytics: stage yield + cycle time ──────────────────────────

@frappe.whitelist()
def stage_yield(since=None):
    """First-pass yield per process from rejections (same-item, uom-safe):
    FPY = 1 - rejected / inspected, where rejected = scrap_qty + summed defect
    rows. Meaningful at moulding + inspection + FVI stages; cross-item transform
    'yield' (Kg->Nos) is intentionally NOT computed here (needs per-item weights)."""
    conds, params = ["e.qty_in > 0"], {}
    if since:
        conds.append("e.posting_datetime >= %(since)s")
        params["since"] = since
    where = " AND ".join(conds)
    base = frappe.db.sql(
        f"""SELECT process_code, SUM(qty_in) AS inspected,
                   SUM(COALESCE(scrap_qty,0)) AS scrap
            FROM `tabConsole Trace Edge` e WHERE {where}
            GROUP BY process_code""", params, as_dict=True)
    defs = frappe.db.sql(
        f"""SELECT e.process_code AS process_code, SUM(d.rejected_qty) AS rej
            FROM `tabConsole Trace Defect` d
            JOIN `tabConsole Trace Edge` e ON d.parent = e.name
            WHERE {where} GROUP BY e.process_code""", params, as_dict=True)
    rej_by = {r["process_code"]: flt(r["rej"]) for r in defs}
    out = []
    for r in base:
        inspected = flt(r["inspected"])
        rejected = flt(r["scrap"]) + rej_by.get(r["process_code"], 0.0)
        if inspected <= 0 or rejected <= 0:
            continue        # no rejection signal -> not a yield stage
        out.append({
            "process_code": r["process_code"],
            "inspected": round(inspected, 1),
            "rejected": round(rejected, 1),
            "fpy_pct": round((1 - rejected / inspected) * 100, 1),
        })
    return sorted(out, key=lambda x: x["fpy_pct"])


@frappe.whitelist()
def cycle_times(since=None):
    """Average lead time (hours) between consecutive steps along the chain,
    keyed by the step transition (prev_process -> process)."""
    from shree_polymer_console.shree_polymer_console.trace_graph import _EDGE_FIELDS  # noqa
    conds, params = ["1=1"], {}
    if since:
        conds.append("posting_datetime >= %(since)s")
        params["since"] = since
    rows = frappe.db.sql(
        f"""SELECT input_identity, output_identity, process_code, posting_datetime
            FROM `tabConsole Trace Edge`
            WHERE {" AND ".join(conds)} AND posting_datetime IS NOT NULL
            ORDER BY posting_datetime ASC""", params, as_dict=True)
    # produced_at[identity] = (process, ts) it was produced; when consumed later,
    # the gap is the lead time of that transition.
    produced_at = {}
    trans = {}
    for r in rows:
        oi, oo = r["input_identity"], r["output_identity"]
        prev = produced_at.get(oi)
        if prev and oi != oo:
            gap = _age_hours(prev[1], get_datetime(r["posting_datetime"]))
            key = f"{prev[0]} -> {r['process_code']}"
            t = trans.setdefault(key, {"transition": key, "total_h": 0.0, "n": 0})
            t["total_h"] += max(gap, 0.0)
            t["n"] += 1
        if oi != oo:
            produced_at[oo] = (r["process_code"], get_datetime(r["posting_datetime"]))
    out = []
    for t in trans.values():
        out.append({"transition": t["transition"], "avg_hours": round(t["total_h"] / t["n"], 1),
                    "samples": t["n"]})
    return sorted(out, key=lambda x: -x["avg_hours"])
