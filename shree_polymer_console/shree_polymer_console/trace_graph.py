# Copyright (c) 2026, Shree Polymer and contributors
# For license information, please see license.txt
"""Production traceback graph — instance-anchored, two-regime, item-indexed.

DESIGN (see also MEMORY: production-traceback-system)
=====================================================
The graph traces PHYSICAL INSTANCES, never item classes. An `item` (C_6122,
T5003, ...) is a *class* with thousands of batches; making it a graph node would
falsely merge every batch of that item. So:

  * NODES  = the stage IDENTITY (the stable, scannable, cross-system key):
      - compound regime → mix_barcode          (e.g. C_26G22X1)
      - lot regime      → lot / T<lot> / P<lot> / P<lot>-N / F<lot>-N / carton
    NOT the ERPNext batch (differs per system) and NOT the item.
  * EDGES  = instance → instance, TYPED:
      transform (1→1 new identity), split (1→N), merge (N→1),
      bridge (compound → lot, the regime hand-off), inspection (pass-through QC touch).
  * ITEM   = an INDEXED DIMENSION on every edge (input_item / output_item), used
    only to ENTER the graph ("trace 6122" → resolve to its instances → walk).
    It is a facet, never a node.

TWO REGIMES, ONE BRIDGE
  compound regime : Mixing → Compound Inspection → Sheeting → Cut-Bit → Blanking
                    (keyed on mix_barcode)
  BRIDGE          : Blank Bin Issue — a blank bin (carrying a compound batch's
                    identity) is scanned against a production lot. This is the ONE
                    place compound identity and lot number meet on one record.
                    → bridge edge  mix_barcode → lot
  lot regime      : Moulding → inspections → Deflash → Sub-Lot → FVI → PDIR → Packing
                    (keyed on lot → T/P/F<lot> → carton)

WRITE PATH  : edges are written on Ops-leg success (Ops = real inventory), keyed
              per stage on the RIGHT identity (not batch_no). Never blocks submit.
QUERY PATH  : trace_identity(anchor, stage=None) — anchor may be an item (entry
              dimension) or any instance identity; the walk crosses bridge edges
              so a compound reaches its cartons and a carton reaches its compound.
"""

import json

import frappe
from frappe.utils import cint, flt


# ── Per-process spec: (stage, regime, default edge_type) ────────────────────
# edge_type is the DEFAULT; derive_edges upgrades transform→merge when a step
# has multiple inputs, and honours declared split (SUB_LOT) / bridge.
PROCESS_SPEC = {
    # compound regime — keyed on mix_barcode
    "MASTER_BATCH_MIXING":       ("mixing", "compound", "transform"),
    "FINAL_BATCH_MIXING":        ("mixing", "compound", "merge"),
    "COMPOUND_INSPECTION":       ("inspection", "compound", "inspection"),
    "COMPOUND_DEVIATION":        ("inspection", "compound", "inspection"),
    "SHEETING_PROCESS":          ("sheeting", "compound", "transform"),
    "CUT_BIT_TRANSFER":          ("sheeting", "compound", "transform"),
    "BLANKING_DC_ENTRY":         ("blanking", "compound", "transform"),
    "BLANK_BIN_INWARD":          ("blanking", "compound", "transform"),
    # the bridge — compound → lot
    "BLANK_BIN_ISSUE":           ("workplanning", "bridge", "bridge"),
    # lot regime — keyed on lot / T / P / F / carton
    "MOULDING_PRODUCTION_ENTRY": ("moulding", "lot", "transform"),
    "LINE_INSPECTION":           ("inspection", "lot", "inspection"),
    "PATROL_INSPECTION":         ("inspection", "lot", "inspection"),
    "LOT_INSPECTION":            ("inspection", "lot", "inspection"),
    "DEFLASH_DISPATCH":          ("deflash", "lot", "inspection"),
    "DEFLASH_RECEIVING":         ("deflash", "lot", "transform"),
    "INCOMING_INSPECTION":       ("inspection", "lot", "inspection"),
    "SUB_LOT_PROCESS":           ("finishing", "lot", "split"),
    "FINISHING_PICKUP":          ("finishing", "lot", "inspection"),
    "FINISHING_PROCESS":         ("finishing", "lot", "inspection"),
    "QUALITY_CONTROL":           ("finishing", "lot", "transform"),
    "PDIR_ENTRY":                ("finishing", "lot", "transform"),
    "PACKING":                   ("packing", "lot", "merge"),
}

_VENDOR_KEYS = ("scan_deflashing_vendor", "vendor_warehouse", "vendor_warehouse_id")


# ── Identity extraction helpers ─────────────────────────────────────────────

def _norm_id(ident):
    """Canonical identity case. Lot / batch / mix / cut-bit codes are
    case-insensitive by convention but appear in mixed case across systems
    (cb_c_6122 vs CB_C_6122, F26g18x23 vs F26G18X23). Without folding, one
    physical thing splits into several graph nodes and chains break."""
    return str(ident).upper() if ident else ident


def _is_pool_identity(ident):
    """A recycled cut-bit (CB_C_6122, CB_C_4910, ...) is a per-ITEM shared pool —
    trimmed scrap fed back into future sheeting — not a batch instance. It links
    every batch of an item, so the walk treats it as a BOUNDARY (records the edge
    into it but never traverses THROUGH it) and the UI dims it."""
    return bool(ident) and str(ident).upper().startswith("CB_")


def _identity(row):
    """Stage identity of an item row, most-specific first (never batch_no alone
    unless nothing else — batch_no is the system-specific ERPNext id)."""
    for k in ("spp_batch_number", "spp_batch_no", "mix_barcode", "lot_no",
              "lot_number", "batch_no"):
        v = row.get(k)
        if v:
            return str(v)
    return None


def _all_item_rows(ctx):
    """Every SE / consume / produce row, wherever a process parks them. The dict
    loop already catches any nested `{...: {items: [...]}}` block (stock_entry_data,
    *_se, ...), so only the top-level lists are added explicitly — no double-count."""
    rows = list(ctx.get("items") or [])
    rows += list(ctx.get("consumption_items") or [])
    for _, v in ctx.items():
        if isinstance(v, dict) and isinstance(v.get("items"), list):
            rows += v["items"]
    return rows


def _produce_identity(ctx):
    for it in _all_item_rows(ctx):
        if cint(it.get("is_finished_item")):
            ident = _identity(it)
            if ident:
                return ident, it.get("item_code")
    return None, None


def _consume_rows(ctx):
    return [r for r in _all_item_rows(ctx) if not cint(r.get("is_finished_item"))]


def _defect_rows(ctx):
    out = []
    for it in _all_item_rows(ctx):
        dt = it.get("defect_type") or it.get("type_of_defect")
        if dt:
            out.append({
                "defect_type": dt,
                "rejected_qty": flt(it.get("rejected_nos") or it.get("rejected_qty") or 0),
                "rejected_qty_kg": flt(it.get("rejected_kg") or it.get("rejected_qty_kg") or 0),
            })
    return out


def _edge(inp, out, process_code, stage, regime, edge_type, ctx,
          in_item=None, out_item=None, qty_in=0, qty_out=0, wh_from=None, wh_to=None,
          defects=None):
    """Build one edge dict with the common context attributes."""
    inp, out = _norm_id(inp), _norm_id(out)
    return {
        "input_identity": inp, "output_identity": out,
        "process_code": process_code, "stage": stage, "regime": regime,
        "edge_type": edge_type,
        "is_pool": 1 if (_is_pool_identity(inp) or _is_pool_identity(out)) else 0,
        "input_item": in_item, "output_item": out_item,
        "qty_in": flt(qty_in), "qty_out": flt(qty_out),
        "uom": ctx.get("uom") or "Nos",
        "piece_kg": flt(ctx.get("one_no_qty_equal_kgs") or ctx.get("piece_kgs") or 0),
        "operator": ctx.get("operator_name") or ctx.get("run_as") or ctx.get("submitted_by"),
        "workstation": ctx.get("workstation") or ctx.get("press"),
        "vendor": next((ctx.get(k) for k in _VENDOR_KEYS if ctx.get(k)), None),
        "warehouse_from": wh_from, "warehouse_to": wh_to,
        "scrap_qty": (0.0 if defects else flt(
            ctx.get("total_rejected_qty") or ctx.get("rejected_nos")
            or ctx.get("rejected_weight") or ctx.get("scrap_weight") or 0)),
        "defects": defects or [],
    }


def derive_edges(process_code, ctx, log_fg, log_mix):
    """Return typed instance→instance edges for one transaction. Keyed on the
    STAGE IDENTITY per regime; item rides along as an indexed attribute."""
    spec = PROCESS_SPEC.get(process_code)
    if not spec:
        return []
    stage, regime, edge_type = spec
    defs = _defect_rows(ctx)

    # ── BRIDGE: Blank Bin Issue — compound batch (via its bin) → production lot ──
    if process_code == "BLANK_BIN_ISSUE":
        lot = ctx.get("scan_production_lot") or log_fg
        if not lot:
            return []
        rows = _all_item_rows(ctx) or [ctx]
        edges, seen = [], set()
        for r in rows:
            cid = (r.get("spp_batch_number") or r.get("mix_barcode")
                   or ctx.get("spp_batch_number") or ctx.get("mix_barcode"))
            if not cid or cid in seen:
                continue
            seen.add(cid)
            edges.append(_edge(cid, str(lot), process_code, stage, regime, "bridge", ctx,
                               in_item=r.get("compound") or ctx.get("compound"),
                               out_item=r.get("production_item") or ctx.get("production_item"),
                               qty_in=flt(r.get("qty")), qty_out=flt(r.get("qty"))))
        return edges

    # ── output identity of this step ──
    if regime == "compound":
        out_id = log_mix or _produce_identity(ctx)[0]
    elif process_code == "PACKING":
        out_id = ctx.get("packed_batch") or ctx.get("barcode_text") or log_mix
    else:
        out_id = log_fg or _produce_identity(ctx)[0]
    if not out_id:
        return []
    out_id = str(out_id)

    _, out_item = _produce_identity(ctx)
    out_item = out_item or ctx.get("packed_item") or (ctx.get("metadata") or {}).get("produced_item")
    produce = [r for r in _all_item_rows(ctx) if cint(r.get("is_finished_item"))]
    qty_out = flt(produce[0].get("qty")) if produce else flt(
        (ctx.get("stock_entry_data") or {}).get("fg_qty") or ctx.get("total_qty_nos") or 0)
    wh_to = produce[0].get("t_warehouse") if produce else ctx.get("warehouse")

    # ── MOULDING: bare lot → T<lot>, the canonical lot-regime identity ──
    # (compound → lot is already the bridge edge; moulding starts the lot regime.)
    # The log's fg_item_batch_no is an Ops compound-style batch (C_6122/26/07/23/002)
    # that NOTHING downstream consumes — deflash / sub-lot / packing all key off
    # T<lot> (see _resolve_fg_batch_for_lot). Emit T<lot> so the chain stays whole.
    if process_code == "MOULDING_PRODUCTION_ENTRY":
        lot = ctx.get("scan_lot_number") or ctx.get("lot_number")
        if lot:
            t_batch = "T" + str(lot)
            return [_edge(str(lot), t_batch, process_code, stage, regime, "transform", ctx,
                          in_item=None, out_item=out_item, qty_out=qty_out, wh_to=wh_to,
                          defects=defs)]

    # ── standard: consume rows → output ──
    # A single logical consume row is mirrored across containers (ctx.items,
    # stock_entry_data.items, legacy_payload.items, ...), so dedup by identity.
    # Drop self-loops (input == output): e.g. sheeting folds a cut-bit back into
    # its own sheet batch, so the sheet is both an input and the output — the
    # batch simply continues and is already a node via its own upstream edge.
    inputs, seen_in = [], set()
    for r in _consume_rows(ctx):
        cid = _identity(r)
        if not cid or cid == out_id or cid in seen_in:
            continue
        seen_in.add(cid)
        inputs.append((cid, r))
    if inputs:
        et = "split" if edge_type == "split" else ("merge" if len(inputs) > 1 else "transform")
        # inspection steps that happen to carry a consume row stay pass-through
        if edge_type == "inspection":
            et = "inspection"
        return [_edge(cid, out_id, process_code, stage, regime, et, ctx,
                      in_item=r.get("item_code"), out_item=out_item,
                      qty_in=flt(r.get("qty") or r.get("qty_nos")), qty_out=qty_out,
                      wh_from=r.get("s_warehouse"), wh_to=wh_to, defects=defs)
                for cid, r in inputs]

    # ── pass-through touch (inspection / pickup / resource-tag): self-edge ──
    return [_edge(out_id, out_id, process_code, stage, regime, "inspection", ctx,
                  in_item=out_item, out_item=out_item,
                  qty_in=qty_out, qty_out=qty_out,
                  wh_from=ctx.get("source_warehouse") or ctx.get("warehouse"),
                  wh_to=wh_to, defects=defs)]


# ── Persistence — on Ops-leg success, idempotent per reference_id ───────────

# Keys that only ever appear on a step ENVELOPE, never as real process fields.
# Used to tell a wrapper dict apart from the payload that carries process data.
_ENVELOPE_KEYS = {"config", "context", "metadata", "run_as", "submitted_by",
                  "target_system", "reference_id", "sequence"}


def _unwrap_context(node, _depth=0):
    """Descend through step-envelope wrappers to the dict that actually carries
    process fields. Nesting is inconsistent across legs: most single-wrap
    ({context:{...fields...}}), but some (e.g. BLANK_BIN_ISSUE) double-wrap
    ({context:{context:{...fields...}}}). Stop as soon as a node carries any
    non-envelope (real) field, so we never over-descend past the payload."""
    if not isinstance(node, dict) or _depth > 5:
        return node if isinstance(node, dict) else {}
    inner = node.get("context")
    if isinstance(inner, dict) and set(node.keys()) <= _ENVELOPE_KEYS:
        return _unwrap_context(inner, _depth + 1)
    return node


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
    return _unwrap_context(payload)


def record_trace_edges(reference_id):
    """Upsert trace edges for a transaction. Derived from the Ops leg (real
    inventory); legacy leg patched on as an optional attribute. Never raises
    into the submit path."""
    try:
        legs = frappe.get_all(
            "Console Transaction Log", filters={"reference_id": reference_id},
            fields=["name", "target_system", "status", "process_code",
                    "remote_reference_doctype", "remote_reference_name",
                    "fg_item_batch_no", "mix_barcode", "request_payload"])
        ops = next((l for l in legs if l.target_system == "Ops"), None)
        legacy = next((l for l in legs if l.target_system == "Legacy"), None)
        if not ops or ops.status != "Success":
            return
        edges = derive_edges(ops.process_code, _parse_ctx(ops),
                             ops.fg_item_batch_no, ops.mix_barcode)
        if not edges:
            return
        posting = frappe.utils.now_datetime()
        for e in edges:
            existing = frappe.db.get_value("Console Trace Edge", {
                "reference_id": reference_id, "process_code": e["process_code"],
                "input_identity": e["input_identity"],
                "output_identity": e["output_identity"]}, "name")
            doc = frappe.get_doc("Console Trace Edge", existing) if existing \
                else frappe.new_doc("Console Trace Edge")
            doc.update({k: v for k, v in e.items() if k != "defects"})
            doc.reference_id = reference_id
            doc.posting_datetime = doc.posting_datetime or posting
            doc.ops_doc_type, doc.ops_doc, doc.ops_status = \
                ops.remote_reference_doctype, ops.remote_reference_name, "Success"
            doc.console_doc_type, doc.console_doc = "Console Transaction Log", ops.name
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
        frappe.log_error(title="Trace edge write failed", message=frappe.get_traceback())


# ── Traversal — item-first entry, instance genealogy, bridge-aware ──────────

_EDGE_FIELDS = [
    "name", "input_identity", "output_identity", "process_code", "reference_id",
    "edge_type", "stage", "regime", "is_pool", "input_item", "output_item",
    "posting_datetime", "qty_in", "qty_out", "uom", "piece_kg", "scrap_qty",
    "operator", "workstation", "vendor", "warehouse_from", "warehouse_to",
    "console_doc", "ops_doc", "ops_status", "legacy_doc", "legacy_status",
]


def _walk(seeds, direction, max_depth, stop_at_pool=True):
    """BFS over edges from seed identities. 'up' follows output→input,
    'down' follows input→output. Crosses ALL edge types incl. bridge.
    stop_at_pool: record edges INTO a cut-bit pool but don't traverse THROUGH it,
    so one lot's trace doesn't bleed into every batch of its item via the pool."""
    seen_edges, seen_ids = {}, set(seeds)
    frontier, depth = set(seeds), 0
    src, dst = ("output_identity", "input_identity") if direction == "up" \
        else ("input_identity", "output_identity")
    while frontier and depth < max_depth:
        rows = frappe.get_all("Console Trace Edge",
                              filters={src: ["in", list(frontier)]}, fields=_EDGE_FIELDS)
        nxt = set()
        for r in rows:
            if r["name"] not in seen_edges:
                seen_edges[r["name"]] = r
                nid = r[dst]
                if nid and nid not in seen_ids and not (stop_at_pool and _is_pool_identity(nid)):
                    nxt.add(nid)
        seen_ids |= nxt
        frontier = nxt
        depth += 1
    return list(seen_edges.values())


@frappe.whitelist()
def trace_identity(anchor=None, identity=None, stage=None, direction="both",
                   max_depth=40, expand_pools=0):
    """Reconstruct the production genealogy from any anchor.

    anchor    : an INSTANCE identity (mix_barcode, lot, sub-lot, T/P/F, carton)
                OR an ITEM (C_6122, T5003, ...). If it's an item, it is treated
                as an ENTRY DIMENSION — the walk seeds from every instance of
                that item (optionally scoped to `stage`). `identity` is accepted
                as a backward-compatible alias for `anchor`.
    stage      : optional — for an item anchor, only seed instances produced at
                 this stage (mixing/sheeting/blanking/moulding/deflash/finishing/
                 packing); ignored for an instance anchor.
    expand_pools : by default the walk stops AT a cut-bit pool (records the edge
                 into it, doesn't traverse through). Set truthy to walk through
                 pools (shows every batch of the item linked via recycled scrap).
    Crosses bridge edges, so a compound reaches its cartons and vice-versa.
    """
    anchor = (anchor or identity or "").strip()
    max_depth = cint(max_depth) or 40
    stop_at_pool = not cint(expand_pools)
    if not anchor:
        frappe.throw("anchor is required")

    # Instance identity takes precedence; only fall back to item-dimension if the
    # anchor is not itself a node. (Identities are stored upper-cased; fold the
    # anchor so any-case scans resolve.)
    is_instance = bool(
        frappe.db.exists("Console Trace Edge", {"output_identity": anchor})
        or frappe.db.exists("Console Trace Edge", {"input_identity": anchor}))

    instances = []
    if is_instance:
        seeds, anchor_kind = {_norm_id(anchor)}, "identity"
    else:
        # ITEM anchor: resolve to its instance identities (its output nodes).
        filt = {"output_item": anchor}
        if stage:
            filt["stage"] = stage
        rows = frappe.get_all("Console Trace Edge", filters=filt,
                              fields=["output_identity", "stage", "regime"])
        instances = sorted({r["output_identity"] for r in rows if r["output_identity"]})
        seeds, anchor_kind = set(instances), "item"
        if not seeds:
            return {"root": anchor, "found": False, "anchor_kind": "item",
                    "instances": [], "nodes": [], "edges": []}

    edges = {}
    if direction in ("up", "both"):
        for r in _walk(seeds, "up", max_depth, stop_at_pool):
            edges[r["name"]] = r
    if direction in ("down", "both"):
        for r in _walk(seeds, "down", max_depth, stop_at_pool):
            edges.setdefault(r["name"], r)

    # Distinct instance nodes with item + producing/consuming stages.
    nodes = {}
    for r in edges.values():
        for side in ("input", "output"):
            ident = r[f"{side}_identity"]
            if not ident:
                continue
            n = nodes.setdefault(ident, {"identity": ident, "item": None,
                                         "regime": r["regime"], "stages": [],
                                         "is_pool": 1 if _is_pool_identity(ident) else 0})
            n["item"] = n["item"] or r[f"{side}_item"]
            if r["stage"] and r["stage"] not in n["stages"]:
                n["stages"].append(r["stage"])

    return {
        "root": anchor, "anchor_kind": anchor_kind, "found": bool(edges),
        "instances": instances,
        "nodes": list(nodes.values()),
        "edges": sorted(edges.values(), key=lambda r: str(r.get("posting_datetime") or "")),
    }


# ── Backfill — re-derive history through the current writer ──────────────────

@frappe.whitelist()
def backfill_trace_edges(from_date=None, process_codes=None, limit=20000,
                         replace=True, dry_run=False):
    """Replay historical Console Transaction Logs through the current writer so
    existing history becomes traceable in the new (instance / two-regime / bridge)
    shape. Capture is forward-only, and edges written by an older writer are
    keyed on batch_no rather than the stage identity — so pre-existing edges must
    be REPLACED, not merged. Idempotent: safe to re-run.

    from_date      : ISO date/datetime; only logs on/after it (None = all history).
    process_codes  : optional list (or comma string) of process codes to limit to.
    replace        : delete existing edges per reference_id before re-deriving.
    dry_run        : count what WOULD be processed; write nothing.
    """
    if isinstance(process_codes, str):
        process_codes = [p.strip() for p in process_codes.split(",") if p.strip()]

    filters = {"target_system": "Ops", "status": "Success"}
    if process_codes:
        filters["process_code"] = ["in", process_codes]
    if from_date:
        filters["submission_time"] = [">=", from_date]

    logs = frappe.get_all("Console Transaction Log", filters=filters,
                          fields=["reference_id"], order_by="submission_time asc",
                          limit_page_length=cint(limit))
    ref_ids, seen = [], set()
    for l in logs:
        rid = l.get("reference_id")
        if rid and rid not in seen:
            seen.add(rid)
            ref_ids.append(rid)

    if dry_run:
        return {"dry_run": True, "reference_ids": len(ref_ids),
                "edges_before": frappe.db.count("Console Trace Edge")}

    before = frappe.db.count("Console Trace Edge")
    processed, failed = 0, []
    for rid in ref_ids:
        try:
            if replace:
                frappe.db.delete("Console Trace Edge", {"reference_id": rid})
            record_trace_edges(rid)
            processed += 1
            if processed % 200 == 0:
                frappe.db.commit()
        except Exception:
            failed.append(rid)
            frappe.log_error(title="Trace backfill failed", message=frappe.get_traceback())
    frappe.db.commit()

    after = frappe.db.count("Console Trace Edge")
    bridge = frappe.db.count("Console Trace Edge", {"edge_type": "bridge"})
    return {
        "reference_ids_processed": processed,
        "reference_ids_failed": len(failed),
        "edges_before": before, "edges_after": after,
        "bridge_edges": bridge,
        "failed_sample": failed[:10],
    }
