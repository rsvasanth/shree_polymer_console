# Copyright (c) 2026, Shree Polymer and contributors
# For license information, please see license.txt
"""Production traceback graph.

Materialises the production genealogy as `Console Trace Edge` rows
(input_identity -> output_identity per process step). Edges are written on
Ops-leg success (Ops is the real inventory and survives legacy retirement);
the legacy leg is patched on as an optional attribute, never structural.

Genealogy is walked both directions by trace_identity(); phase-2 analysis
(stuck-lot, divergence, qty-reconciliation, rejection roll-ups) reads the same
edges. See MEMORY: production-traceback-system.
"""

import json

import frappe
from frappe.utils import cint, flt

# ---------------------------------------------------------------------------
# Identity derivation
# ---------------------------------------------------------------------------

# Processes that transform identity carry a distinct produced identity; the rest
# are "touches" (inspection / pickup / resource-tag) recorded as self-edges so
# the timeline + defects + per-leg status are captured for stuck-detection.
_PASS_THROUGH = {
    "COMPOUND_INSPECTION", "LINE_INSPECTION", "PATROL_INSPECTION",
    "LOT_INSPECTION", "INCOMING_INSPECTION", "CUSTOMER_INSPECTION",
    "FINISHING_PICKUP", "FINISHING_PROCESS", "QUALITY_CONTROL",
    "DEFLASH_DISPATCH",
}

_VENDOR_KEYS = ("scan_deflashing_vendor", "vendor_warehouse", "vendor_warehouse_id")


def _identity(row):
    """The shared stage identity of an item row, most-specific first."""
    for k in ("spp_batch_number", "spp_batch_no", "mix_barcode", "batch_no"):
        v = row.get(k)
        if v:
            return str(v)
    return None


def _all_item_rows(ctx):
    """Collect every SE/consume/produce row from a payload context, wherever the
    process parks them (top-level items, *_se blocks, stock_entry_data,
    consumption_items)."""
    rows = []
    rows += list(ctx.get("items") or [])
    sed = ctx.get("stock_entry_data") or {}
    rows += list(sed.get("items") or [])
    rows += list(ctx.get("consumption_items") or [])
    for _, v in ctx.items():
        if isinstance(v, dict) and isinstance(v.get("items"), list):
            rows += v["items"]
    return rows


def _output_identity(process_code, ctx, log_fg, log_mix):
    if process_code == "PACKING":
        return ctx.get("packed_batch") or ctx.get("barcode_text") or log_mix
    if log_fg:
        return str(log_fg)
    for it in _all_item_rows(ctx):
        if cint(it.get("is_finished_item")):
            ident = _identity(it)
            if ident:
                return ident
    return str(log_mix) if log_mix else None


def _defect_rows(ctx):
    out = []
    for it in _all_item_rows(ctx):
        dt = it.get("defect_type") or it.get("type_of_defect")
        if not dt:
            continue
        out.append({
            "defect_type": dt,
            "rejected_qty": flt(it.get("rejected_nos") or it.get("rejected_qty") or 0),
            "rejected_qty_kg": flt(it.get("rejected_kg") or it.get("rejected_qty_kg") or 0),
        })
    return out


def derive_edges(process_code, ctx, log_fg, log_mix):
    """Return a list of edge dicts (no persistence, no remote refs)."""
    out_id = _output_identity(process_code, ctx, log_fg, log_mix)
    if not out_id:
        return []

    rows = _all_item_rows(ctx)
    produce = [r for r in rows if cint(r.get("is_finished_item"))]
    consume = [r for r in rows if not cint(r.get("is_finished_item"))]

    out_item = produce[0].get("item_code") if produce else (
        ctx.get("packed_item") or (ctx.get("metadata") or {}).get("produced_item"))
    qty_out = flt(produce[0].get("qty")) if produce else flt(
        (ctx.get("stock_entry_data") or {}).get("fg_qty") or ctx.get("total_qty_nos") or 0)
    uom = (produce[0].get("uom") if produce else None) or ctx.get("uom") or "Nos"
    wh_to = produce[0].get("t_warehouse") if produce else ctx.get("warehouse")

    defs = _defect_rows(ctx)
    # scrap_qty = bulk rejection with no defect breakdown (moulding / deflash /
    # trim scrap); when defect rows exist they ARE the rejection, so avoid double
    # counting by leaving scrap_qty 0 in that case.
    scrap = 0.0 if defs else flt(
        ctx.get("total_rejected_qty") or ctx.get("rejected_nos")
        or ctx.get("rejected_weight") or ctx.get("scrap_weight") or 0)

    common = {
        "process_code": process_code,
        "output_identity": out_id,
        "output_item": out_item,
        "qty_out": qty_out,
        "uom": uom,
        "warehouse_to": wh_to,
        "scrap_qty": scrap,
        "piece_kg": flt(ctx.get("one_no_qty_equal_kgs") or ctx.get("piece_kgs") or 0),
        "operator": ctx.get("operator_name") or ctx.get("run_as") or ctx.get("submitted_by"),
        "workstation": ctx.get("workstation"),
        "vendor": next((ctx.get(k) for k in _VENDOR_KEYS if ctx.get(k)), None),
        "defects": defs,
    }

    edges = []
    inputs = [(ident, r) for r in consume if (ident := _identity(r))]

    if inputs:
        for ident, r in inputs:
            e = dict(common)
            e.update({
                "input_identity": ident,
                "input_item": r.get("item_code"),
                "qty_in": flt(r.get("qty") or r.get("qty_nos")),
                "warehouse_from": r.get("s_warehouse"),
            })
            edges.append(e)
    else:
        # Pass-through touch (inspection / pickup): self-edge on the output id.
        e = dict(common)
        e.update({
            "input_identity": out_id,
            "input_item": out_item,
            "qty_in": qty_out,
            "warehouse_from": ctx.get("source_warehouse") or ctx.get("warehouse"),
        })
        edges.append(e)
    return edges


# ---------------------------------------------------------------------------
# Persistence — called on Ops-leg success, idempotent per reference_id
# ---------------------------------------------------------------------------

def _parse_ctx(log):
    try:
        payload = json.loads(log.request_payload) if log.request_payload else {}
    except Exception:
        return {}
    if isinstance(payload, dict) and isinstance(payload.get("payload"), str):
        try:
            payload = json.loads(payload["payload"])
        except Exception:
            pass
    if not isinstance(payload, dict):
        return {}
    ctx = payload.get("context", payload)
    return ctx if isinstance(ctx, dict) else {}


def record_trace_edges(reference_id):
    """Upsert trace edges for a transaction. Safe to call after either leg;
    edges are derived from the Ops leg (identity-authoritative) and the legacy
    leg is patched on. Never raises into the submit path."""
    try:
        legs = frappe.get_all(
            "Console Transaction Log",
            filters={"reference_id": reference_id},
            fields=["name", "target_system", "status", "process_code",
                    "remote_reference_doctype", "remote_reference_name",
                    "fg_item_batch_no", "mix_barcode", "request_payload"],
        )
        ops = next((l for l in legs if l.target_system == "Ops"), None)
        legacy = next((l for l in legs if l.target_system == "Legacy"), None)

        # No successful Ops leg -> no real stock movement -> no edge yet.
        if not ops or ops.status != "Success":
            return

        ctx = _parse_ctx(ops)
        edges = derive_edges(ops.process_code, ctx, ops.fg_item_batch_no, ops.mix_barcode)
        if not edges:
            return

        posting = frappe.utils.now_datetime()
        for e in edges:
            existing = frappe.db.get_value("Console Trace Edge", {
                "reference_id": reference_id,
                "process_code": e["process_code"],
                "input_identity": e["input_identity"],
                "output_identity": e["output_identity"],
            }, "name")
            doc = frappe.get_doc("Console Trace Edge", existing) if existing \
                else frappe.new_doc("Console Trace Edge")
            doc.update({k: v for k, v in e.items() if k != "defects"})
            doc.reference_id = reference_id
            doc.posting_datetime = doc.posting_datetime or posting
            doc.ops_doc_type = ops.remote_reference_doctype
            doc.ops_doc = ops.remote_reference_name
            doc.ops_status = "Success"
            doc.console_doc_type = "Console Transaction Log"
            doc.console_doc = ops.name
            if legacy:
                doc.legacy_doc_type = legacy.remote_reference_doctype
                doc.legacy_doc = legacy.remote_reference_name
                doc.legacy_status = legacy.status
            else:
                doc.legacy_status = "Not Applicable"
            if e.get("defects"):
                doc.set("defects", [])
                for d in e["defects"]:
                    doc.append("defects", d)
            doc.flags.ignore_permissions = True
            doc.save(ignore_permissions=True)
    except Exception:
        frappe.log_error(title="Trace edge write failed",
                         message=frappe.get_traceback())


# ---------------------------------------------------------------------------
# Graph traversal API — used by the dash trace screen and phase-2 analysis
# ---------------------------------------------------------------------------

_EDGE_FIELDS = [
    "name", "input_identity", "output_identity", "process_code", "reference_id",
    "input_item", "output_item", "posting_datetime", "qty_in", "qty_out", "uom",
    "piece_kg", "scrap_qty", "operator", "workstation", "vendor",
    "warehouse_from", "warehouse_to",
    "console_doc_type", "console_doc", "ops_doc_type", "ops_doc", "ops_status",
    "legacy_doc_type", "legacy_doc", "legacy_status",
]


def _walk(seed, direction, max_depth):
    """BFS over edges. direction 'up' follows output->input (what went IN),
    'down' follows input->output (what it BECAME). Returns (edges, depth)."""
    seen_edges, seen_ids = {}, set()
    frontier, depth = {seed}, 0
    src, dst = ("output_identity", "input_identity") if direction == "up" \
        else ("input_identity", "output_identity")
    while frontier and depth < max_depth:
        rows = frappe.get_all(
            "Console Trace Edge",
            filters={src: ["in", list(frontier)]},
            fields=_EDGE_FIELDS,
        )
        nxt = set()
        for r in rows:
            if r["name"] in seen_edges:
                continue
            seen_edges[r["name"]] = r
            r["direction"] = direction
            nid = r[dst]
            if nid and nid not in seen_ids:
                nxt.add(nid)
        seen_ids |= nxt
        frontier = nxt - {seed}
        depth += 1
    return list(seen_edges.values()), depth


@frappe.whitelist()
def trace_identity(identity, direction="both", max_depth=25):
    """Reconstruct the production genealogy of any identity.

    identity  : carton PK-*, F/P/T lot, sub-lot, C_ compound, MB code, raw batch.
    direction : 'up' (ancestry), 'down' (descendants), or 'both'.
    Returns the traversed sub-graph as edges + the distinct identity nodes.
    """
    identity = (identity or "").strip()
    max_depth = cint(max_depth) or 25
    if not identity:
        frappe.throw("identity is required")

    edges = {}
    up_d = down_d = 0
    if direction in ("up", "both"):
        rows, up_d = _walk(identity, "up", max_depth)
        for r in rows:
            edges[r["name"]] = r
    if direction in ("down", "both"):
        rows, down_d = _walk(identity, "down", max_depth)
        for r in rows:
            edges.setdefault(r["name"], r)

    nodes = {}
    for r in edges.values():
        for side in ("input", "output"):
            ident = r[f"{side}_identity"]
            if not ident:
                continue
            n = nodes.setdefault(ident, {"identity": ident, "item": None,
                                         "produced_by": None, "consumed_by": []})
            n["item"] = n["item"] or r[f"{side}_item"]
            if side == "output":
                n["produced_by"] = r["process_code"]
            elif r["process_code"] not in n["consumed_by"]:
                n["consumed_by"].append(r["process_code"])

    return {
        "root": identity,
        "found": bool(edges),
        "upstream_depth": up_d,
        "downstream_depth": down_d,
        "nodes": list(nodes.values()),
        "edges": sorted(edges.values(),
                        key=lambda r: str(r.get("posting_datetime") or "")),
    }
