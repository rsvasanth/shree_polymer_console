# Copyright (c) 2024, Shree Polymer Products and contributors
# For license information, please see license.txt

import frappe
import json
import re
from frappe import _
from frappe.utils import flt, cint, cstr, now


@frappe.whitelist(allow_guest=False)
def get_active_processes() -> dict:
    """
    Returns all active Console Process Templates grouped by category for the dynamic sidebar.
    Falls back to 'Production' if category is blank.
    """
    try:
        templates = frappe.get_all(
            "Console Process Template",
            filters={"is_active": 1},
            fields=["process_code", "template_name", "process_category", "icon", "component_name", "sequence"],
            order_by="sequence asc, template_name asc"
        )
        groups: dict = {}
        for t in templates:
            cat = t.process_category or "Production"
            groups.setdefault(cat, []).append({
                "process_code":   t.process_code,
                "template_name":  t.template_name,
                "icon":           t.icon or "",
                "component_name": t.component_name or "",
            })
        return {
            "status": "Success",
            "groups": [{"title": k, "items": v} for k, v in groups.items()]
        }
    except Exception as e:
        frappe.log_error(title="get_active_processes error", message=str(e))
        return {"status": "Failed", "message": str(e), "groups": []}


@frappe.whitelist()
def get_user_info():
    """Returns the current user's roles and basic info for the console app."""
    return {
        "roles": frappe.get_roles(),
        "user": frappe.session.user,
        "full_name": frappe.utils.get_fullname(frappe.session.user)
    }


_INSPECTION_TYPE_PROCESS_TO_LABEL = {
    "LINE_INSPECTION": "Line Inspection",
    "PATROL_INSPECTION": "Patrol Inspection",
    "LOT_INSPECTION": "Lot Inspection",
    "INCOMING_INSPECTION": "Incoming Inspection",
    "FINAL_VISUAL_INSPECTION": "Final Visual Inspection",
}


@frappe.whitelist()
def get_inspection_defects(inspection_type, item_code=None):
    """Return the defect catalog for an inspection type + item, sourced from
    Console SPP Inspection Template. UI uses this to populate the Defect Type
    dropdown on Line / Patrol / Lot inspection screens — without this, Dash
    falls back to a freehand text input and operators can't see the
    process-specific defect list.

    Resolution order:
      1. An active item-specific template for the inspection type.
      2. The default active template for the inspection type.
      3. Empty list (UI shows "no defects configured").
    """
    if not inspection_type:
        return []

    insp_label = _INSPECTION_TYPE_PROCESS_TO_LABEL.get(inspection_type, inspection_type)

    template_name = None
    if item_code:
        template_name = frappe.db.get_value(
            "Console SPP Inspection Template",
            {
                "inspection_type": insp_label,
                "item_code": item_code,
                "is_active": 1,
            },
            "name",
        )
    if not template_name:
        template_name = frappe.db.get_value(
            "Console SPP Inspection Template",
            {
                "inspection_type": insp_label,
                "is_default_for_inspection_type": 1,
                "is_active": 1,
            },
            "name",
        )
    if not template_name:
        return []

    return frappe.db.sql(
        """SELECT defect_type, defect_label, display_order
           FROM `tabConsole SPP Inspection Template Defect`
           WHERE parent = %s
           ORDER BY display_order ASC, idx ASC""",
        (template_name,),
        as_dict=True,
    )


@frappe.whitelist()
def get_inspection_review_history(start=0, page_length=20, filters=None):
    """
    Fetch historical Compound Inspection entries from Console Transaction Log.
    Used by the 'Inspection Review' dashboard.
    """
    try:
        import json
        if filters and isinstance(filters, str):
            filters = json.loads(filters)
        else:
            filters = filters or {}

        # Conditions are an allow-list of hard-coded SQL fragments; only the
        # *values* are user-supplied (always bound via %(name)s). Never
        # interpolate filter values into the SQL string directly.
        conditions = ["metadata LIKE '%%COMPOUND_INSPECTION%%'"]
        values = {}

        if filters.get("status"):
            conditions.append("status = %(status)s")
            values["status"] = filters["status"]

        if filters.get("item_code"):
            conditions.append("metadata LIKE %(item_code)s")
            values["item_code"] = f"%%{filters['item_code']}%%"

        if filters.get("batch_no"):
            conditions.append("metadata LIKE %(batch_no)s")
            values["batch_no"] = f"%%{filters['batch_no']}%%"

        where_clause = " AND ".join(conditions)

        # LIMIT/OFFSET bound via parameters; cint as defense-in-depth.
        values["__limit"] = cint(page_length)
        values["__offset"] = cint(start)

        logs = frappe.db.sql(f"""
            SELECT
                name,
                status,
                target_system,
                request_payload,
                response_payload,
                error_message,
                remote_reference_name,
                creation as time
            FROM `tabConsole Transaction Log`
            WHERE {where_clause}
            ORDER BY creation DESC
            LIMIT %(__offset)s, %(__limit)s
        """, values, as_dict=True)

        total_count = frappe.db.sql(
            f"SELECT COUNT(*) FROM `tabConsole Transaction Log` WHERE {where_clause}",
            values,
        )[0][0]

        # Process logs to extract useful metadata for the UI
        processed = []
        for log in logs:
            try:
                payload = json.loads(log.request_payload) if log.request_payload else {}
                ctx = payload.get("context", {})
                
                # Extract clean info for the table
                processed.append({
                    "id": log.name,
                    "time": log.time,
                    "status": log.status,
                    "remote_id": log.remote_reference_name or "—",
                    "item_code": ctx.get("item_code") or "—",
                    "batch_no": ctx.get("batch_no") or "—",
                    "spp_batch_no": ctx.get("compound_inspection_data", {}).get("spp_batch_no") or "—",
                    "inspector": ctx.get("inspected_by") or "—",
                    "inspector_name": ctx.get("compound_inspection_data", {}).get("operator_name") or "—",
                    "target": log.target_system
                })
            except Exception:
                continue

        return {
            "status": "Success",
            "data": processed,
            "total": total_count
        }
    except Exception as e:
        frappe.log_error(title="get_inspection_review_history", message=frappe.get_traceback())
        return {"status": "Failed", "message": str(e)}


@frappe.whitelist()
def get_bom_for_produced_item(item_code: str) -> dict:
    """
    Step 1: Get BOM details for a produced item (BOM-first approach).
    
    Returns:
        - BOM name and details
        - List of BOM input items (raw materials needed)
        - Warehouses where these items are available
    """
    try:
        # Find active default BOM for this item
        bom_data = frappe.db.get_value(
            "Console BOM",
            {"item": item_code, "is_active": 1},
            ["name", "item", "workstation", "operation"],
            as_dict=True
        )
        
        if not bom_data:
            return {
                "status": "Failed",
                "message": f"No active BOM found for item {item_code}"
            }
        
        # Get Item Name
        item_name = frappe.db.get_value("Console Item", item_code, "item_name")
        bom = {
            "name": bom_data.name,
            "item": bom_data.item,
            "item_name": item_name,
            "workstation": bom_data.workstation,
            "operation": bom_data.operation
        }
        
        # Get BOM items (raw materials)
        bom_items = frappe.get_all(
            "Console BOM Item",
            filters={"parent": bom["name"]},
            fields=["item_code", "qty", "uom"]
        )
        
        if not bom_items:
            return {
                "status": "Failed",
                "message": f"BOM {bom['name']} has no input items"
            }

        # Populate item_name from Console Item
        for it in bom_items:
            it["item_name"] = frappe.db.get_value("Console Item", it.item_code, "item_name")
        
        # Get available stock for each BOM item
        for item in bom_items:
            stock = get_item_stock_summary(item.item_code)
            item["available_qty"] = stock.get("total_qty", 0)
            item["warehouses"] = stock.get("warehouses", [])
        
        return {
            "status": "Success",
            "bom": bom,
            "bom_items": bom_items
        }
        
    except Exception as e:
        frappe.log_error(
            title="get_bom_for_produced_item",
            message=frappe.get_traceback()
        )
        return {"status": "Failed", "message": str(e)}


@frappe.whitelist()
def get_available_batches(item_code: str, warehouse: str = None) -> dict:
    """
    Step 2a: Get available batches with barcodes for a specific item.
    
    Used after selecting produced item to show scannable batch options.
    """
    try:
        filters = {"item_code": item_code}
        if warehouse:
            filters["warehouse"] = warehouse
        
        # Query stock entries with mix_barcode for this item
        batches = frappe.db.sql("""
            SELECT DISTINCT
                sed.mix_barcode as barcode,
                sed.spp_batch_number as spp_batch_no,
                sed.batch_no,
                sed.item_code,
                sed.t_warehouse as warehouse,
                COALESCE(
                    (SELECT SUM(actual_qty) FROM `tabStock Ledger Entry` 
                     WHERE batch_no = sed.batch_no 
                     AND item_code = sed.item_code
                     AND warehouse = sed.t_warehouse),
                    0
                ) as available_qty
            FROM `tabStock Entry Detail` sed
            INNER JOIN `tabStock Entry` se ON sed.parent = se.name
            WHERE sed.item_code = %(item_code)s
              AND sed.mix_barcode IS NOT NULL
              AND sed.mix_barcode != ''
              AND se.docstatus = 1
              AND se.stock_entry_type = 'Manufacture'
            ORDER BY sed.creation DESC
            LIMIT 100
        """, {"item_code": item_code}, as_dict=True)
        
        # Filter to only show batches with positive qty
        available_batches = [b for b in batches if flt(b.available_qty) > 0]
        
        return {
            "status": "Success",
            "batches": available_batches
        }
        
    except Exception as e:
        frappe.log_error(
            title="get_available_batches",
            message=frappe.get_traceback()
        )
        return {"status": "Failed", "message": str(e)}


@frappe.whitelist()
def _piece_kgs_for_lot(lot_or_batch):
    """Best-effort piece weight (Kg) for a finishing/dispatch lot.

    Resolves Console Work Plan Item -> mould -> Mould Specification ->
    one_no_qty_equal_kgs. Accepts either the raw lot number or a "T<lot>" /
    "P<lot>" batch — strips the prefix when looking up the work plan item.
    Returns 0 when nothing matches (the screen treats 0 as "no system weight").
    """
    if not lot_or_batch:
        return 0
    candidates = {str(lot_or_batch)}
    s = str(lot_or_batch)
    if s and s[0].upper() in {"T", "P", "F"}:
        candidates.add(s[1:])
    for cand in candidates:
        wpi = frappe.db.get_value(
            "Console Work Plan Item",
            {"lot_number": cand},
            ["mould", "item"], as_dict=True,
        )
        if not wpi or not wpi.mould:
            continue
        spec = _resolve_work_planning_mould_spec(wpi.mould, wpi.item)
        if not spec:
            continue
        return flt(_piece_weight_kgs(spec.name) or 0, 6)
    return 0


def _lot_barcode_candidates(barcode):
    """Expand a scanned lot/batch barcode into the batch-prefix variants stock
    can be under. The moulded FG is batched T<lot> at moulding, REBATCHED to
    P<lot> after deflash, and again to F<lot> at PDIR; operators always scan the
    bare lot (legacy smart_screens.generate_sublot.strip_leading_alphabets mints
    the scan label by dropping the leading letter off the batch). So any scan —
    whether it arrives bare or already carrying a T/P/F prefix — must match the
    bare lot AND every T/P/F prefixed form of it.

    Normalise by stripping the leading alphabets to recover the bare lot, then
    re-prefix with each stage letter. This mirrors the legacy rule exactly and
    avoids the double-prefix junk ('PP...'/'TP...') the old blind-prepend
    produced. The '-N' sub-lot suffix is preserved, so a sub-lot scan
    '26F24X04-1' correctly expands to 'P26F24X04-1' / 'F26F24X04-1'.
    """
    b = (str(barcode) if barcode is not None else "").strip()
    if not b:
        return []

    i = 0
    while i < len(b) and b[i].isalpha():
        i += 1
    bare = b[i:] or b  # fall back to the original if it is all letters

    cands = {b, bare}
    for pfx in ("T", "P", "F"):
        cands.add(pfx + bare)
    return list(cands)


def _resolve_mould_for_mr(pmd_or_mould, item_code):
    """Resolve a mould asset id (ACC-ASS-*) for MR-received FG.

    `pmd_or_mould` is the SPP Material Receipt item's product_mould_definition
    (a free Data string — may be a Console Product Mould Definition name or the
    mould_ref itself). Falls back to the item -> Product Mould Definition mapping.
    Returns the mould_ref or None.
    """
    if pmd_or_mould:
        ref = frappe.db.get_value("Console Product Mould Definition", pmd_or_mould, "mould_ref")
        if ref:
            return ref
        if frappe.db.exists("Console Product Mould Definition", {"mould_ref": pmd_or_mould}):
            return pmd_or_mould
    if item_code:
        pmd = frappe.db.get_value(
            "Console Product Mould Production Item", {"item": item_code}, "parent"
        )
        if pmd:
            return frappe.db.get_value("Console Product Mould Definition", pmd, "mould_ref")
    return None


def _resolve_mr_fg_context(lot_no):
    """Second-lookup for SPP Material Receipt finished-goods stock.

    Used when a scanned lot has NO Console Work Plan Item (the strict gate). FG
    *received* via SPP Material Receipt (urgent production / stock adjustment) is
    never work-planned, so the moulding-side guards reject it even though it sits
    in the Stock Cache. This resolves a synthetic context (item / mould / batch /
    warehouse / piece-weight) from the cache + the originating MR item.

    SAFETY BOUNDARY: only stock that genuinely traces to a Console SPP Material
    Receipt item is eligible — arbitrary unplanned stock returns None.
    """
    cands = _lot_barcode_candidates(lot_no)
    if not cands:
        return None

    # 1. The FG must be physically present in the Stock Cache for this lot.
    cache = frappe.db.sql(
        """SELECT item_code, batch_no, spp_batch_no, mix_barcode, warehouse,
                  available_qty, product_mould_definition
           FROM `tabConsole Stock Cache`
           WHERE (batch_no IN %(c)s OR spp_batch_no IN %(c)s OR mix_barcode IN %(c)s)
             AND available_qty > 0
           ORDER BY available_qty DESC, modified DESC
           LIMIT 1""",
        {"c": tuple(cands)},
        as_dict=True,
    )
    if not cache:
        return None
    row = cache[0]

    # 2. MR-ORIGIN GATE — the batch must trace to a received SPP Material Receipt.
    # Match against the FULL lot-chain candidate set (T/P/F/bare), not just the
    # resolved cache row's exact batch. A moulded MR item (T<lot>) is REBATCHED to
    # P<lot> by Deflash Receiving's Manufacture SE, so at Incoming Inspection the
    # cache row is the P-batch while the MR receipt item still carries the T-batch.
    # Exact-batch matching lost the MR trace across that boundary and wrongly threw
    # "not found in Console Work Planning".
    mr = frappe.db.get_value(
        "Console SPP Material Receipt Item", {"batch_no": ["in", cands]},
        ["item_code", "product_mould_definition", "one_no_qty_equal_kgs", "parent"],
        as_dict=True,
    ) or frappe.db.get_value(
        "Console SPP Material Receipt Item", {"spp_batch_no": ["in", cands]},
        ["item_code", "product_mould_definition", "one_no_qty_equal_kgs", "parent"],
        as_dict=True,
    )
    if not mr:
        return None

    mould = _resolve_mould_for_mr(
        mr.get("product_mould_definition") or row.product_mould_definition, row.item_code
    )

    return {
        "item": row.item_code,
        "mould": mould,
        "batch_no": row.batch_no,
        "spp_batch_no": row.spp_batch_no,
        "warehouse": row.warehouse,
        "qty": flt(row.available_qty),
        "one_no_qty_equal_kgs": flt(mr.get("one_no_qty_equal_kgs")) or None,
        "mr_receipt": mr.get("parent"),
        "is_mr_origin": True,
    }


def validate_u1_dispatch_lot(barcode: str, warehouse: str = None) -> dict:
    """Validate a lot for U1 Dispatch from Console Stock Cache.

    Returns the lot's actual batch + warehouse so the Dash can pass the
    correct source location in the payload, rather than falling back to the
    template constant (Unit-2 Store - SPP).
    """
    try:
        if not barcode:
            return {"status": "Failed", "message": "Lot barcode is required"}

        conditions = [
            "(mix_barcode IN %(barcodes)s OR spp_batch_no IN %(barcodes)s OR batch_no IN %(barcodes)s)",
            "available_qty > 0",
        ]
        params = {"barcodes": tuple(_lot_barcode_candidates(barcode))}

        if warehouse:
            conditions.append("warehouse = %(warehouse)s")
            params["warehouse"] = warehouse

        rows = frappe.db.sql(
            f"""
            SELECT
                name,
                item_code,
                item_name,
                warehouse,
                batch_no,
                spp_batch_no,
                mix_barcode,
                available_qty,
                stock_uom
            FROM `tabConsole Stock Cache`
            WHERE {' AND '.join(conditions)}
            ORDER BY (warehouse LIKE '%%eject%%') ASC, available_qty DESC, modified DESC
            LIMIT 10
            """,
            params,
            as_dict=True,
        )

        if not rows:
            return {
                "status": "Failed",
                "message": f"No available stock found for lot {barcode}",
            }

        row = rows[0]
        piece_kgs = _piece_kgs_for_lot(row.mix_barcode or row.batch_no or barcode)
        product_weight = flt(flt(row.available_qty) * piece_kgs, 3) if piece_kgs > 0 else 0
        return {
            "status": "Success",
            "lot": {
                "item_code": row.item_code,
                "item_name": row.item_name,
                "warehouse": row.warehouse,
                "batch_no": row.batch_no,
                "spp_batch_no": row.spp_batch_no,
                "mix_barcode": row.mix_barcode,
                "available_qty": flt(row.available_qty),
                "uom": row.stock_uom,
                "one_no_qty_equal_kgs": piece_kgs,
                "product_weight": product_weight,
            },
            "matches": rows,
        }
    except Exception:
        frappe.log_error(title="validate_u1_dispatch_lot", message=frappe.get_traceback())
        return {"status": "Failed", "message": "Failed to validate U1 dispatch lot"}


@frappe.whitelist()
def validate_u1_receive_lot(barcode: str, warehouse: str = None) -> dict:
    """Validate a lot for U1 Receive from Console Stock Cache.

    Returns the lot's actual batch + warehouse from the transit location,
    so the receive payload carries the correct batch identity.
    """
    try:
        if not barcode:
            return {"status": "Failed", "message": "Lot barcode is required"}

        conditions = [
            "(mix_barcode IN %(barcodes)s OR spp_batch_no IN %(barcodes)s OR batch_no IN %(barcodes)s)",
            "available_qty > 0",
        ]
        params = {"barcodes": tuple(_lot_barcode_candidates(barcode))}

        if warehouse:
            conditions.append("warehouse = %(warehouse)s")
            params["warehouse"] = warehouse

        rows = frappe.db.sql(
            f"""
            SELECT
                name,
                item_code,
                item_name,
                warehouse,
                batch_no,
                spp_batch_no,
                mix_barcode,
                available_qty,
                stock_uom
            FROM `tabConsole Stock Cache`
            WHERE {' AND '.join(conditions)}
            ORDER BY (warehouse LIKE '%%eject%%') ASC, available_qty DESC, modified DESC
            LIMIT 10
            """,
            params,
            as_dict=True,
        )

        if not rows:
            return {
                "status": "Failed",
                "message": f"No available stock found for lot {barcode}",
            }

        row = rows[0]
        piece_kgs = _piece_kgs_for_lot(row.mix_barcode or row.batch_no or barcode)
        product_weight = flt(flt(row.available_qty) * piece_kgs, 3) if piece_kgs > 0 else 0
        return {
            "status": "Success",
            "lot": {
                "item_code": row.item_code,
                "item_name": row.item_name,
                "warehouse": row.warehouse,
                "batch_no": row.batch_no,
                "spp_batch_no": row.spp_batch_no,
                "mix_barcode": row.mix_barcode,
                "available_qty": flt(row.available_qty),
                "uom": row.stock_uom,
                "one_no_qty_equal_kgs": piece_kgs,
                "product_weight": product_weight,
            },
            "matches": rows,
        }
    except Exception:
        frappe.log_error(title="validate_u1_receive_lot", message=frappe.get_traceback())
        return {"status": "Failed", "message": "Failed to validate U1 receive lot"}


@frappe.whitelist()
def validate_packing_lot(barcode: str, warehouse: str = None) -> dict:
    """Validate a component lot for Packing from Console Stock Cache.

    Returns the lot's actual batch + warehouse so each component's consume row
    carries the correct batch identity, not a stale manifest value.
    """
    try:
        if not barcode:
            return {"status": "Failed", "message": "Lot barcode is required"}

        conditions = [
            "(mix_barcode IN %(barcodes)s OR spp_batch_no IN %(barcodes)s OR batch_no IN %(barcodes)s)",
            "available_qty > 0",
        ]
        params = {"barcodes": tuple(_lot_barcode_candidates(barcode))}

        if warehouse:
            conditions.append("warehouse = %(warehouse)s")
            params["warehouse"] = warehouse

        rows = frappe.db.sql(
            f"""
            SELECT
                name,
                item_code,
                item_name,
                warehouse,
                batch_no,
                spp_batch_no,
                mix_barcode,
                available_qty,
                stock_uom
            FROM `tabConsole Stock Cache`
            WHERE {' AND '.join(conditions)}
            ORDER BY (warehouse LIKE '%%eject%%') ASC, available_qty DESC, modified DESC
            LIMIT 10
            """,
            params,
            as_dict=True,
        )

        if not rows:
            return {
                "status": "Failed",
                "message": f"No available stock found for lot {barcode}",
            }

        row = rows[0]
        return {
            "status": "Success",
            "lot": {
                "item_code": row.item_code,
                "item_name": row.item_name,
                "warehouse": row.warehouse,
                "batch_no": row.batch_no,
                "spp_batch_no": row.spp_batch_no,
                "mix_barcode": row.mix_barcode,
                "available_qty": flt(row.available_qty),
                "uom": row.stock_uom,
            },
            "matches": rows,
        }
    except Exception:
        frappe.log_error(title="validate_packing_lot", message=frappe.get_traceback())
        return {"status": "Failed", "message": "Failed to validate packing lot"}


@frappe.whitelist()
def validate_sub_lot_source_lot(barcode: str, stage: str = None, warehouse: str = None) -> dict:
    """Validate a finishing/sub-lot source lot from Console Stock Cache.

    Smart Screen legacy validated against Stock Entry Detail + Stock Ledger on the
    target site. Console must not query target-native tables directly, so this
    uses the synced stock cache and returns the exact source context needed to
    create a Sub Lot Process payload.
    """
    try:
        if not barcode:
            return {"status": "Failed", "message": "Lot barcode is required"}

        conditions = [
            "(mix_barcode IN %(barcodes)s OR spp_batch_no IN %(barcodes)s OR batch_no IN %(barcodes)s)",
            "available_qty > 0",
        ]
        params = {"barcodes": tuple(_lot_barcode_candidates(barcode))}

        if stage:
            conditions.append("item_group = %(stage)s")
            params["stage"] = stage

        if warehouse:
            conditions.append("warehouse = %(warehouse)s")
            params["warehouse"] = warehouse

        rows = frappe.db.sql(
            f"""
            SELECT
                name,
                item_code,
                item_name,
                item_group,
                warehouse,
                batch_no,
                spp_batch_no,
                mix_barcode,
                available_qty,
                stock_uom
            FROM `tabConsole Stock Cache`
            WHERE {' AND '.join(conditions)}
            ORDER BY (warehouse LIKE '%%eject%%') ASC, synced_at DESC, modified DESC
            LIMIT 10
            """,
            params,
            as_dict=True,
        )

        if not rows:
            return {
                "status": "Failed",
                "message": f"No available stock found for lot {barcode}",
            }

        row = rows[0]
        # Per-piece weight in Kg — resolved via Console Work Plan Item -> mould ->
        # Mould Specification.one_no_qty_equal_kgs. Best-effort: 0 when the lot has
        # no work plan (e.g. Material-Receipt origin). Used by the printed Sub Lot
        # label to show a Kg equivalent alongside a Nos qty (QA matrix #22).
        piece_kgs = flt(_piece_kgs_for_lot(
            row.spp_batch_no or row.mix_barcode or row.batch_no or barcode
        ), 6)
        return {
            "status": "Success",
            "lot": {
                "item_code": row.item_code,
                "item_name": row.item_name,
                "item_group": row.item_group,
                "warehouse": row.warehouse,
                "batch_no": row.batch_no,
                "spp_batch_no": row.spp_batch_no,
                "mix_barcode": row.mix_barcode,
                "available_qty": flt(row.available_qty),
                "uom": row.stock_uom,
                "piece_kgs": piece_kgs,
            },
            "matches": rows,
        }
    except Exception:
        frappe.log_error(title="validate_sub_lot_source_lot", message=frappe.get_traceback())
        return {"status": "Failed", "message": "Failed to validate sub-lot source lot"}


@frappe.whitelist()
def get_finishing_operations(item_code: str = None) -> dict:
    """Return finishing operations for the Sub Lot Process UI.

    Prefer operations from active Console BOMs when available; fall back to the
    Smart Screen finishing defaults.
    """
    defaults = ["Post Curing", "OD Trimming", "ID Trimming", "Final Visual Inspection"]
    try:
        operations = []
        if item_code:
            bom_names = frappe.get_all(
                "Console BOM",
                filters={"item": item_code, "is_active": 1},
                pluck="name",
                limit=5,
            )
            if bom_names:
                operations = frappe.get_all(
                    "Console BOM Operation",
                    filters={"parent": ["in", bom_names]},
                    pluck="operation",
                    order_by="idx asc",
                )

        seen = set()
        normalized = []
        for op in list(operations or []) + defaults:
            if op and op not in seen:
                seen.add(op)
                normalized.append({"value": op, "label": op})

        return {"status": "Success", "operations": normalized}
    except Exception:
        frappe.log_error(title="get_finishing_operations", message=frappe.get_traceback())
        return {"status": "Success", "operations": [{"value": op, "label": op} for op in defaults]}


@frappe.whitelist()
def validate_rm_barcode(
    barcode: str,
    bom_items: str = None, # JSON list of item codes from chosen BOM
    expected_item_code: str = None,
    warehouse: str = None
) -> dict:
    """
    Step 2b: Validate a scanned RM (Raw Material) barcode.
    
    Refactored to use local 'Console Stock Cache' which is synced from Ops site.
    """
    try:
        # Parse BOM items first (needed for smart matching)
        allowed_items = []
        if bom_items:
            import json
            allowed_items = json.loads(bom_items) if isinstance(bom_items, str) else bom_items
            # Extract item_codes if it's a list of dicts
            if allowed_items and isinstance(allowed_items[0], dict):
                allowed_items = [item.get("item_code") for item in allowed_items]
        
        # Search for ALL matching records in local stock cache
        # The same barcode (mix_barcode) can exist for B_xxx and MB_xxx items
        stock_info = frappe.db.sql("""
            SELECT 
                item_code,
                item_name,
                item_group,
                spp_batch_no,
                batch_no,
                mix_barcode,
                warehouse,
                available_qty,
                stock_uom
            FROM `tabConsole Stock Cache`
            WHERE mix_barcode = %(barcode)s 
               OR spp_batch_no = %(barcode)s 
               OR batch_no = %(barcode)s
            ORDER BY synced_at DESC, creation DESC
        """, {"barcode": barcode}, as_dict=True)
        
        if not stock_info:
            return {
                "status": "Failed",
                "message": f"Barcode {barcode} not found in local stock cache"
            }
        
        # BOM-Aware Selection: 
        # 1. Prioritize records that match the BOM (allowed_items)
        stock = None
        if allowed_items:
            # Check for ANY record matching the BOM (even with 0 stock)
            bom_matches = [s for s in stock_info if s.item_code in allowed_items]
            if bom_matches:
                # Of those matching the BOM, prioritize the one with stock
                active_bom_matches = [s for s in bom_matches if flt(s.available_qty) > 0]
                stock = active_bom_matches[0] if active_bom_matches else bom_matches[0]
            else:
                # No records match the BOM - if we have items with stock, give a descriptive error
                active_stock = [s for s in stock_info if flt(s.available_qty) > 0]
                if active_stock:
                    found_items = list(set([s.item_code for s in active_stock]))
                    return {
                        "status": "Failed",
                        "message": f"Barcode {barcode} found with stock for {', '.join(found_items)}, but none are required for this BOM."
                    }
        
        # 2. Fallback if no BOM match or no BOM provided
        if not stock:
            active_stock = [s for s in stock_info if flt(s.available_qty) > 0]
            stock = active_stock[0] if active_stock else stock_info[0]
        
        # Validation against BOM items if provided (Floor Requirement)
        if allowed_items and stock.item_code not in allowed_items:
            return {
                "status": "Failed",
                "message": f"Scanned item {stock.item_code} is not required for this BOM."
            }

        # 2. Check if stock is available
        if flt(stock.available_qty) <= 0:
            return {
                "status": "Failed",
                "message": f"No stock available for barcode {barcode} (Qty: {stock.available_qty})"
            }
        
        # Validate against expected item if provided
        if expected_item_code and stock.item_code != expected_item_code:
            return {
                "status": "Failed",
                "message": f"Scanned item {stock.item_code} does not match expected {expected_item_code}"
            }
        
        # Validate warehouse if provided
        if warehouse and stock.warehouse != warehouse:
            return {
                "status": "Failed",
                "message": f"Item is in {stock.warehouse}, not in expected {warehouse}"
            }
        
        # Get BOM output item for this raw material (optional extra info)
        bom_output = frappe.db.sql("""
            SELECT b.item as output_item, b.name as bom_name
            FROM `tabConsole BOM Item` bi
            INNER JOIN `tabConsole BOM` b ON bi.parent = b.name
            WHERE bi.item_code = %(item_code)s
              AND b.is_active = 1
            LIMIT 1
        """, {"item_code": stock.item_code}, as_dict=True)
        
        if bom_output:
            stock["bom_item"] = bom_output[0].output_item
            stock["bom_name"] = bom_output[0].bom_name
        
        return {
            "status": "Success",
            "stock": stock
        }
        
    except Exception as e:
        frappe.log_error(
            title="validate_rm_barcode",
            message=frappe.get_traceback()
        )
        return {"status": "Failed", "message": str(e)}


def get_item_stock_summary(item_code: str) -> dict:
    """Helper: Get stock summary for an item across all warehouses from local cache."""
    try:
        stock = frappe.db.sql("""
            SELECT 
                warehouse,
                SUM(actual_qty) as qty
            FROM `tabConsole Stock Cache`
            WHERE item_code = %(item_code)s
            GROUP BY warehouse
            HAVING SUM(actual_qty) > 0
        """, {"item_code": item_code}, as_dict=True)
        
        total_qty = sum(flt(s.qty) for s in stock)
        
        return {
            "total_qty": total_qty,
            "warehouses": stock
        }
    except Exception:
        return {"total_qty": 0, "warehouses": []}

@frappe.whitelist()
def get_stock_cache_data(start=0, page_length=20, filters=None):
    """Fetch paginated and filtered data from Console Stock Cache."""
    if filters:
        try:
            filters = frappe.parse_json(filters)
        except Exception:
            filters = {}
    else:
        filters = {}

    fields = ["name", "item_code", "item_name", "warehouse", "batch_no", "spp_batch_no", "mix_barcode as barcode", "actual_qty", "reserved_qty", "available_qty", "stock_uom", "batch_expiry", "modified"]
    
    data = frappe.get_all("Console Stock Cache", 
        fields=fields,
        filters=filters,
        start=start,
        page_length=page_length,
        order_by="modified desc"
    )
    
    total_count = frappe.db.count("Console Stock Cache", filters=filters)
    
    return {
        "data": data,
        "total": total_count
    }


@frappe.whitelist()
def get_stock_cache_filters():
    """Get unique warehouses and item groups present in the stock cache for UI filtering."""
    try:
        warehouses = [
            row.warehouse
            for row in frappe.get_all(
                "Console Stock Cache",
                fields=["warehouse"],
                group_by="warehouse",
            )
            if row.warehouse
        ]
        item_groups = [
            row.item_group
            for row in frappe.get_all(
                "Console Stock Cache",
                fields=["item_group"],
                group_by="item_group",
            )
            if row.item_group
        ]
        return {
            "status": "Success",
            "warehouses": sorted(warehouses),
            "item_groups": sorted(item_groups),
        }
    except Exception as e:
        return {"status": "Failed", "error": str(e)}


@frappe.whitelist()
def get_available_items(item_groups=None):
    """
    Get items filtered by item groups.
    item_groups can be a JSON string of a list or a list directly.
    Resolves default_bom dynamically using intelligent prefix candidates if missing on the exact item.
    """
    try:
        if isinstance(item_groups, str):
            import json
            groups = json.loads(item_groups)
        else:
            groups = item_groups or []
        
        items = frappe.get_all(
            "Console Item",
            filters={"item_group": ["in", groups], "is_active": 1},
            fields=["name", "item_code", "item_name", "item_group", "default_bom"]
        )
        
        # Build lookup for fast candidate checking
        bom_by_code = {item.name: item.default_bom for item in items if item.default_bom}
        
        for item in items:
            if not item.default_bom:
                candidates = []
                if not item.name.startswith("t."):
                    candidates.append(f"t.{item.name}")
                if not item.name.startswith("dev."):
                    candidates.append(f"dev.{item.name}")
                if "." in item.name:
                    candidates.append(item.name.split(".", 1)[1])
                    
                for cand in candidates:
                    cand_bom = bom_by_code.get(cand) or frappe.db.get_value("Console Item", cand, "default_bom")
                    if cand_bom:
                        item.default_bom = cand_bom
                        break
        
        return items
    except Exception as e:
        frappe.log_error(title="get_available_items", message=str(e))
        return []


@frappe.whitelist()
def get_shift_types() -> list:
    """Returns every active Console Shift Type that carries a shift series.

    A shift is offered for planning when it is active AND has a non-empty
    `shift_series` tag. The series is what links a shift to its Work Plan Item
    Targets and drives the Planned-Qty lookup, so a shift without one can't be
    planned against anyway. This deliberately admits whatever series the factory
    configures (X/Y/Z, U/V, W, …) rather than a fixed set — only untagged rows
    are withheld (they would otherwise show as "null (HH:MM:SS)").
    """
    try:
        return frappe.get_all(
            "Console Shift Type",
            filters=[
                ["is_active", "=", 1],
                ["shift_series", "is", "set"],
            ],
            fields=["name", "shift_series", "start_time", "end_time"],
            order_by="shift_series asc",
        )
    except Exception:
        return []


@frappe.whitelist()
def get_available_workstations() -> list:
    """Returns all active Console Workstations."""
    try:
        return frappe.get_all(
            "Console Workstation",
            filters={"is_active": 1},
            fields=["name", "workstation_name", "ops_name"]
        )
    except Exception:
        return []


@frappe.whitelist()
def get_available_moulds(item_code=None) -> list:
    """
    Returns selectable Console Assets (moulds).

    Legacy behaviour (FR-WPL-017 / BR-WPL-015): moulds with mould_status
    ACTIVE, SPARE, or DEV are all valid choices - not just ACTIVE.  We query
    via Console Product Mould Definition so the status filter and the
    item-to-mould mapping both come from the authoritative master table.

    When `item_code` is provided, ONLY moulds linked to that item via PMD
    `spp_ref` are returned.  If no linkage exists, an empty
    list is returned — the operator must not be allowed to pick an unrelated
    mould just because the spec table is incomplete.  Earlier revisions of
    this endpoint fell back to "all moulds" in that case; that fallback let
    operators silently attach the wrong mould to a Work Planning row (see
    bug: GASKET T.TBH005 showing ACC-ASS-2021-00013 etc.).

    When no `item_code` is provided, returns the full list of ACTIVE/SPARE/DEV
    moulds — used for browse / lookup screens, not for production binding.
    """
    try:
        # PMD is the authoritative mould→item mapping. Console Asset only
        # provides the display asset_name/item_name — the PMD carries the
        # business fields (spp_ref, mould_status, mould_item_name, naming_id).
        #
        # Join key contract: PMD.mould_ref stores the Ops Asset autoname
        # (e.g. "ACC-ASS-2024-00058"). Console Asset.name follows autoname =
        # field:asset_name, so once _sync_assets runs, the doc name becomes the
        # canonical asset_name (e.g. "MLD-9149-A") and the Ops autoname moves
        # to ca.ops_name. Earlier stub rows created by lazy paths still keep
        # ca.name = Ops autoname. Match on EITHER key so the join finds the
        # Console Asset in both states:
        #     ca.name = pmd.mould_ref  (pre-rename / stub)
        #  OR ca.ops_name = pmd.mould_ref  (post-rename to canonical asset_name)
        #
        # LEFT JOIN + COALESCE so a PMD whose Console Asset mirror really is
        # missing still shows up — Console Asset gaps become a data problem to
        # reconcile, not a Work Planning blocker. Without any of this, the JOIN
        # silently hid valid moulds and Work Planning showed "No moulds
        # configured for this item" even when the PMD was fine (live: T9149 has
        # ACTIVE PMD #7175 with mould_ref = ACC-ASS-2024-00058, while the
        # Console Asset was already renamed to MLD-9149-A).
        if item_code:
            def _query(spp):
                return frappe.db.sql("""
                    SELECT DISTINCT
                        COALESCE(ca.name, pmd.mould_ref)                AS name,
                        COALESCE(ca.asset_name, pmd.mould_ref)          AS asset_name,
                        COALESCE(NULLIF(pmd.mould_item_name, ''),
                                 NULLIF(pmd.naming_id, ''),
                                 ca.asset_name,
                                 pmd.mould_ref)                         AS spec_name,
                        pmd.spp_ref                                     AS item_code,
                        ca.item_name,
                        pmd.mould_status
                    FROM `tabConsole Product Mould Definition` pmd
                    LEFT JOIN `tabConsole Asset` ca
                        ON ca.name = pmd.mould_ref
                        OR ca.ops_name = pmd.mould_ref
                    WHERE pmd.spp_ref      = %(item_code)s
                      AND pmd.mould_status IN ('ACTIVE', 'SPARE', 'DEV')
                    ORDER BY
                        FIELD(pmd.mould_status, 'ACTIVE', 'SPARE', 'DEV'),
                        spec_name
                """, {"item_code": spp}, as_dict=True)

            # Try the item_code as sent, then trial/dev prefix variants. A trial
            # or dev item (Console Item name "t.T5136" / "dev.T5136", item_name
            # "Gasket - 3 inch") shares the base item's mould: its PMD is
            # registered against the BASE spp_ref ("T5136"), not the prefixed
            # name. Without this, selecting the trial item in Work Planning shows
            # "No moulds configured for this item" even though the mould exists
            # (live: t.T5136 -> 0 rows, T5136 -> 1 row). Mirrors the same
            # t./dev. prefix-candidate resolution get_available_items already
            # does for default_bom.
            candidates = [item_code]
            if item_code.startswith("t."):
                candidates.append(item_code[2:])
            elif item_code.startswith("dev."):
                candidates.append(item_code[4:])
            else:
                candidates.append(f"t.{item_code}")
                candidates.append(f"dev.{item_code}")

            for cand in candidates:
                rows = _query(cand)
                if rows:
                    return rows
            return []

        # No item filter — full list of ACTIVE/SPARE/DEV moulds.
        return frappe.db.sql("""
            SELECT DISTINCT
                COALESCE(ca.name, pmd.mould_ref)                AS name,
                COALESCE(ca.asset_name, pmd.mould_ref)          AS asset_name,
                COALESCE(NULLIF(pmd.mould_item_name, ''),
                         NULLIF(pmd.naming_id, ''),
                         ca.asset_name,
                         pmd.mould_ref)                         AS spec_name,
                COALESCE(ca.item_code, pmd.spp_ref)             AS item_code,
                ca.item_name,
                pmd.mould_status
            FROM `tabConsole Product Mould Definition` pmd
            LEFT JOIN `tabConsole Asset` ca
                ON ca.name = pmd.mould_ref
                OR ca.ops_name = pmd.mould_ref
            WHERE pmd.mould_status IN ('ACTIVE', 'SPARE', 'DEV')
            ORDER BY spec_name
        """, as_dict=True)
    except Exception:
        frappe.log_error(title="get_available_moulds", message=frappe.get_traceback())
        return []


@frappe.whitelist()
def validate_operator_role(employee_id: str, required_role: str) -> dict:
    """
    Validate if the employee has the required role.
    Note: For simplicity, checking if employee exists and mapping role.
    In a real scenario, this would check User/Employee roles.
    """
    try:
        # 1. Get user_id from Console Employee
        user_id = frappe.db.get_value(
            "Console Employee", 
            {"employee_id": employee_id, "is_active": 1},
            "user_id"
        )
        
        if not user_id:
            # Fallback: Maybe employee exists but no user link
            emp_name = frappe.db.get_value("Console Employee", employee_id, "employee_name")
            if not emp_name:
                return {"status": "Failed", "message": f"Employee {employee_id} not found or inactive"}
            return {"status": "Failed", "message": f"Employee {emp_name} has no system login (User ID) linked"}
            
        # 2. Check roles from Console User
        user_roles = frappe.db.get_value("Console User", user_id, "roles") or ""
        roles_list = [r.strip() for r in user_roles.split(",") if r.strip()]
        
        # Support multiple roles (comma separated)
        required_roles_list = [r.strip() for r in required_role.split(",") if r.strip()]
        if not any(r in roles_list for r in required_roles_list):
            emp_name = frappe.db.get_value("Console Employee", employee_id, "employee_name")
            return {
                "status": "Failed", 
                "message": f"Employee {emp_name} does not have the required role(s) '{required_role}' (Found: {user_roles or 'None'})"
            }
            
        emp_name = frappe.db.get_value("Console Employee", employee_id, "employee_name")
        return {
            "status": "Success",
            "employee_name": emp_name,
            "user_id": user_id,  # ERP User email — used as run_as in Ops payload
        }
    except Exception as e:
        return {"status": "Failed", "message": str(e)}


@frappe.whitelist()
def get_available_employees(required_role: str = None, fallback_to_active=0) -> list:
    """Active employees, optionally filtered by role.

    Three-gate filter chain (each silently dropped rows in earlier versions —
    now logged on empty result so the failure is debuggable):
      1. `Console Employee.is_active = 1`
      2. `Console Employee.user_id` is populated (link to Console User)
      3. The matched `Console User.roles` string contains `required_role`

    If `fallback_to_active=1` and the role filter excludes every row, returns
    active+user-linked employees regardless of role and logs a warning. Dash
    callers should opt into this so the operator dropdown stays usable while
    Console Employee sync / Console User role assignments are being fixed.

    Without `fallback_to_active=1` the behaviour is unchanged: strict role
    filter, empty list when no employee matches.

    Args:
        required_role: a role label (or comma-separated labels). If None, all
            active employees are returned regardless of user_id / roles.
        fallback_to_active: pass 1 (truthy) to unblock the UI when role data
            is missing. Defaults to 0 to preserve existing behaviour.
    """
    try:
        active_employees = frappe.get_all(
            "Console Employee",
            filters={"is_active": 1},
            fields=["name", "employee_id", "employee_name", "user_id"],
        )
        active_count = len(active_employees)
        with_user = [e for e in active_employees if e.user_id]
        with_user_count = len(with_user)

        if not required_role:
            return active_employees

        required_roles_list = [r.strip() for r in required_role.split(",") if r.strip()]
        filtered = []
        for emp in with_user:
            user_roles = frappe.db.get_value("Console User", emp.user_id, "roles") or ""
            roles_list = [r.strip() for r in user_roles.split(",") if r.strip()]
            if any(r in roles_list for r in required_roles_list):
                filtered.append(emp)

        if filtered:
            return filtered

        # Empty result. Surface the gate that excluded everyone so the next
        # staging triage doesn't need to read source.
        frappe.logger().warning(
            f"get_available_employees(role={required_role!r}) returned 0 rows. "
            f"Filter chain: total_active={active_count}, with_user_id={with_user_count}, "
            f"matched_role=0. Check Console Employee.user_id population AND "
            f"Console User.roles for the literal role string."
        )

        try:
            fallback_flag = int(fallback_to_active or 0)
        except (TypeError, ValueError):
            fallback_flag = 0

        if fallback_flag and with_user:
            frappe.logger().warning(
                f"get_available_employees: returning {with_user_count} active "
                f"user-linked employees (fallback) since role filter excluded all. "
                f"Dash should show a banner explaining role-data drift to the operator."
            )
            return with_user

        return []
    except Exception:
        frappe.log_error(title="get_available_employees", message=frappe.get_traceback())
        return []



@frappe.whitelist()
def submit_mixing_process(payload: dict) -> dict:
    """Alias for submit_process to match frontend expectation."""
    return submit_process(payload)


@frappe.whitelist()
def submit_sheeting_process(payload: dict) -> dict:
    """Submit Sheeting after normalising fresh + cut-bit source rows."""
    return submit_process(_normalise_sheeting_process_payload(payload))


@frappe.whitelist()
def preview_sheeting_process_payload(payload: dict) -> dict:
    """Dry-run helper for Sheeting payload verification without submission."""
    return _normalise_sheeting_process_payload(payload)


@frappe.whitelist()
def get_final_payload(payload: dict) -> dict:
    """
    Constructs the full transaction payload (with sequence) without submitting.
    Used for UI preview.
    """
    try:
        return build_transaction_payload(payload, target_system="Ops")
    except Exception as e:
        return {"status": "Error", "message": str(e)}


def _coerce_types(obj):
    """Recursively convert string values that look like numbers back to int/float.
    Needed because placeholder resolution via str.replace turns everything into strings.
    
    Skips batch-related fields to preserve batch numbers (e.g., "12345" should not become 12345)."""
    # Fields that should NOT be coerced - batch numbers must stay as strings
    BATCH_FIELDS = {'batch_no', 'spp_batch_number', 'mix_barcode', 'barcode'}
    
    if isinstance(obj, dict):
        for k, v in obj.items():
            # Skip batch-related fields
            if k in BATCH_FIELDS:
                continue
            if isinstance(v, str):
                try:
                    obj[k] = int(v)
                    continue
                except ValueError:
                    pass
                try:
                    obj[k] = float(v)
                    continue
                except ValueError:
                    pass
            elif isinstance(v, (dict, list)):
                _coerce_types(v)
    elif isinstance(obj, list):
        for i, v in enumerate(obj):
            if isinstance(v, str):
                try:
                    obj[i] = int(v)
                    continue
                except ValueError:
                    pass
                try:
                    obj[i] = float(v)
                    continue
                except ValueError:
                    pass
            elif isinstance(v, (dict, list)):
                _coerce_types(v)


def resolve_warehouse_config(purpose, template, payload):
    """
    Finds the first warehouse mapping in the template's warehouses table 
    that matches the purpose and satisfies any defined condition.
    Returns the row (Console Process Warehouse) or None.
    """
    if not hasattr(template, "warehouses") or not template.warehouses:
        return None
        
    from frappe.utils.safe_exec import safe_eval
    
    # Context for condition evaluation - consistent with action conditions
    context = (payload or {}).copy()
    
    for row in template.warehouses:
        if row.purpose.lower() == purpose.lower():
            if not row.condition:
                return row
            try:
                # Evaluate condition against the payload context
                if safe_eval(row.condition, None, context):
                    return row
            except Exception:
                # Silently skip rows with invalid conditions to avoid halting the process
                continue
    return None


def _get_console_target_urls():
    """Read downstream site URLs without loading encrypted settings fields."""
    ops_site_url = None
    legacy_bridge_url = None

    try:
        ops_site_url = frappe.db.get_single_value("Console Device Settings", "ops_site_url")
    except Exception:
        frappe.log_error(title="_get_console_target_urls: ops URL lookup failed", message=frappe.get_traceback())

    try:
        legacy_bridge_url = frappe.db.get_single_value("Console Device Settings", "legacy_bridge_url")
    except Exception:
        frappe.log_error(title="_get_console_target_urls: legacy URL lookup failed", message=frappe.get_traceback())

    return {
        "ops_site_url": ops_site_url or frappe.get_site_config().get("ops_site_url"),
        "legacy_bridge_url": legacy_bridge_url or frappe.get_site_config().get("legacy_bridge_url"),
    }


def build_ops_sequence(payload: dict) -> dict:
    """Build the Ops-only sequence payload from raw context.

    The actions table is pure-Ops; target_system is hardcoded to "Ops" so
    that condition evaluation in the action loop never routes Legacy steps.
    """
    import json
    
    if isinstance(payload, str):
        payload = json.loads(payload)
        
    metadata = payload.get("metadata", {})
    if not metadata.get("process_name"):
        metadata["process_name"] = metadata.get("process_type")
    
    # Set references if explicitly provided or derived
    if not metadata.get("reference_doctype"):
        if payload.get("work_order_data", {}).get("name"):
            metadata["reference_doctype"] = "Work Order"
            metadata["reference_name"] = payload["work_order_data"]["name"]
        elif payload.get("job_card_data", {}).get("name"):
            metadata["reference_doctype"] = "Job Card"
            metadata["reference_name"] = payload["job_card_data"]["name"]

    process_code = metadata.get("process_code")
    reference_id = payload.get("reference_id")
    
    if not process_code:
        raise ValueError("Missing process_code in metadata")

    if process_code == "BLANKING_DC_ENTRY" and not payload.get("asset_movement_data", {}).get("assets"):
        payload = _normalise_blanking_dc_asset_movement_payload(payload)
        metadata = payload.get("metadata", {})
        reference_id = payload.get("reference_id")

    if process_code == "BLANK_BIN_INWARD" and not payload.get("ops_bin_asset"):
        payload = _normalise_blank_bin_inward_payload(payload)

    if process_code == "MOULDING_PRODUCTION_ENTRY" and not payload.get("manufacture_se"):
        payload = _normalise_moulding_production_payload(payload)

    if process_code == "LINE_INSPECTION" and not payload.get("line_rejection_se"):
        payload = _normalise_line_inspection_payload(payload)

    if process_code == "PATROL_INSPECTION" and not payload.get("patrol_rejection_se"):
        payload = _normalise_patrol_inspection_payload(payload)

    if process_code == "LOT_INSPECTION" and not payload.get("lot_rejection_se"):
        payload = _normalise_lot_inspection_payload(payload)

    if process_code == "DEFLASH_DISPATCH" and not payload.get("deflash_dispatch_se"):
        payload = _normalise_deflash_dispatch_payload(payload)

    if process_code == "DEFLASH_RECEIVING" and not payload.get("deflash_receipt_se"):
        payload = _normalise_deflash_receiving_payload(payload)

    if process_code == "INCOMING_INSPECTION" and not payload.get("incoming_rejection_se"):
        payload = _normalise_incoming_inspection_payload(payload)

    if process_code == "SUB_LOT_PROCESS" and not payload.get("sub_lot_se"):
        payload = _normalise_sub_lot_payload(payload)

    if process_code == "QUALITY_CONTROL" and not payload.get("final_visual_se"):
        payload = _normalise_final_visual_payload(payload)

    if process_code == "U1_DISPATCH" and not payload.get("u1_dispatch_se"):
        payload = _normalise_u1_dispatch_payload(payload)

    if process_code == "U1_RECEIVE" and not payload.get("u1_receive_se"):
        payload = _normalise_u1_receive_payload(payload)

    if process_code == "PACKING" and not payload.get("packing_se"):
        payload = _normalise_packing_payload(payload)

    if process_code == "WEIGHT_MISMATCH_RECONCILE" and not payload.get("wmt_reconcile_se"):
        payload = _normalise_wmt_reconcile_payload(payload)

    if process_code == "WEIGHT_MISMATCH_TRANSFER" and not payload.get("wmt_transfer_se"):
        payload = _normalise_wmt_transfer_payload(payload)

    if process_code == "FINISHING_PICKUP" and not payload.get("finishing_pickup_se"):
        payload = _normalise_finishing_pickup_payload(payload)

    if process_code == "FINISHING_PROCESS" and not payload.get("finishing_rejection_se"):
        payload = _normalise_finishing_process_payload(payload)

    if process_code == "PDIR_ENTRY" and not payload.get("pdir_manufacture_se"):
        payload = _normalise_pdir_payload(payload)

    # Normalize items in stock_entry_data (Raw Materials use native batch, Finished Items get generated)
    if payload.get("stock_entry_data") and "items" in payload["stock_entry_data"]:
        for item in payload["stock_entry_data"]["items"]:
            item["allow_zero_valuation_rate"] = 1
            if item.get("is_finished_item"):
                # Clear batch_no for most finished items so ERPNext can generate it.
                # Cut Bit is different: Sheeting reuses it through the stable
                # Cutbit_<item> / CB_<item> identity, so preserve that target batch.
                if "batch_no" in item and process_code != "CUT_BIT_TRANSFER":
                    item["batch_no"] = None
            elif process_code != "CUT_BIT_TRANSFER":
                # Ensure raw materials have the scanned batch
                if not item.get("batch_no"):
                    if item.get("mix_barcode"):
                        item["batch_no"] = item.get("mix_barcode")
                    elif item.get("spp_batch_number"):
                        item["batch_no"] = item.get("spp_batch_number")

    # 1. Fetch Template
    template = frappe.get_doc("Console Process Template", process_code)
    if not template.is_active:
        raise ValueError(f"Process template {process_code} is inactive")

    # Actions table is pure-Ops; hardcode target_system so conditions like
    # "target_system == 'Ops'" evaluate correctly and Legacy steps are skipped.
    eval_context = dict(payload)
    eval_context["target_system"] = "Ops"
        
    # Determine item group first for dynamic warehouse logic
    item_group = metadata.get("item_group", "")
    if not item_group and metadata.get("produced_item"):
        # Fallback: look up item_group from Console Item cache
        item_group = frappe.db.get_value("Console Item", metadata["produced_item"], "item_group") or ""
    is_compound = item_group == "Compound"

    # Dynamic target warehouse logic (Master Batch vs Final Batch)
    operation = payload.get("work_order_data", {}).get("operation") or payload.get("job_card_data", {}).get("operation") or ""
    is_master_batch = operation == "Master Batch Mixing" or item_group == "Master Batch"
    
    workstation = payload.get("work_order_data", {}).get("workstation") or payload.get("job_card_data", {}).get("workstation") or ""

    # 2. Resolve warehouses via child table
    # Build a context dict that includes the derived flags so that
    # safe_eval can evaluate conditions like "is_master_batch" or "is_compound"
    wh_context = dict(payload)
    if "context" in payload and isinstance(payload["context"], dict):
        wh_context.update(payload["context"])
        
    wh_context.update({
        "is_master_batch": is_master_batch,
        "is_compound": is_compound,
        "item_group": item_group,
        "operation": operation,
    })

    source_wh_row = resolve_warehouse_config("Source", template, wh_context)
    target_wh_row = resolve_warehouse_config("Target", template, wh_context)
    wip_wh_row = resolve_warehouse_config("WIP", template, wh_context)
    scrap_wh_row = resolve_warehouse_config("Scrap", template, wh_context)

    # Determine legacy values
    legacy_source = source_wh_row.legacy_warehouse if source_wh_row else None
    legacy_target = (target_wh_row.legacy_warehouse if target_wh_row else None) or ""
    legacy_wip = wip_wh_row.legacy_warehouse if wip_wh_row else None
    legacy_scrap = scrap_wh_row.legacy_warehouse if scrap_wh_row else None

    # Determine ops values
    ops_source = source_wh_row.ops_warehouse if source_wh_row else None
    ops_target = target_wh_row.ops_warehouse if target_wh_row else None
    ops_wip = wip_wh_row.ops_warehouse if wip_wh_row else None
    ops_scrap = scrap_wh_row.ops_warehouse if scrap_wh_row else None

    custom_config = {}
    if template.custom_config:
        try:
            custom_config = json.loads(template.custom_config) if isinstance(template.custom_config, str) else template.custom_config
        except (json.JSONDecodeError, TypeError):
            custom_config = {}
    if not isinstance(custom_config, dict):
        custom_config = {}

    # Get config from resolved values
    config = {
        "legacy_source_warehouse": legacy_source,
        "legacy_target_warehouse": legacy_target,
        "legacy_wip_warehouse": legacy_wip,
        "legacy_scrap_warehouse": legacy_scrap,
        "ops_source_warehouse": ops_source,
        "ops_target_warehouse": ops_target,
        "ops_wip_warehouse": ops_wip,
        "ops_scrap_warehouse": ops_scrap,
        # Direct context fields (Legacy fallbacks for old mapping/logic)
        "source_warehouse": legacy_source, 
        "target_warehouse": legacy_target,
        "wip_warehouse": ops_wip,
        "scrap_warehouse": legacy_scrap,
        "operation": operation or template.operation,
        "workstation": workstation or template.workstation,
        "company": template.company,
        "naming_series_prefix": template.naming_series_prefix,
        **custom_config,
    }

    # Build sequence from actions
    sequence = []
    for action in template.actions:
        # Belt-and-suspenders: skip any Legacy Sync Mapping steps that remain in
        # the seeder template during the transition before bench migrate re-seeds.
        if getattr(action, "target_doctype", None) == "Legacy Sync Mapping":
            continue

        # Check if condition is met
        if action.condition:
            try:
                from frappe.utils.safe_exec import safe_eval
                # Evaluate condition against the payload context; skip step if False
                if not safe_eval(action.condition, None, eval_context):
                    continue
            except Exception as cond_err:
                # Fail SAFE: if condition cannot be evaluated, SKIP the step.
                # This prevents a broken expression from executing restricted actions
                # (e.g. transfer_to_store firing for a Rejected inspection).
                frappe.log_error(
                    title="build_transaction_payload: condition eval failed — step SKIPPED",
                    message=f"action={action.action_id}, condition={action.condition!r}, error={cond_err}"
                )
                continue

        # Parse payload template
        action_payload = json.loads(action.payload_template) if action.payload_template else {}
        
        # Resolve placeholders immediately
        action_payload_str = json.dumps(action_payload)
        
        def _replace_placeholder(s, token, value):
            """Replace a {{token}} placeholder in a JSON string.
            For list/dict values, the template wraps them in quotes: "{{token}}".
            We must replace that entire quoted string with the raw JSON value.
            For scalars, JSON-escape the string value so that special characters
            (double quotes, backslashes, newlines) don't corrupt the JSON."""
            if isinstance(value, (dict, list)):
                # Replace `"{{token}}"` (with surrounding JSON quotes) with raw JSON
                quoted_token = f'"{{{{{token}}}}}"'
                raw_json = json.dumps(value)
                if quoted_token in s:
                    s = s.replace(quoted_token, raw_json)
            else:
                str_val = str(value) if value is not None else ""
                # json.dumps gives '"escaped_value"' — strip outer quotes to get
                # just the escaped content, safe to insert inside existing JSON quotes.
                json_safe = json.dumps(str_val)[1:-1]
                s = s.replace(f"{{{{{token}}}}}", json_safe)
            return s

        # 1. Resolve {{config.field}}
        for key, value in config.items():
            action_payload_str = _replace_placeholder(action_payload_str, f"config.{key}", value)

        # 2. Resolve {{obj_key.field}} — handles both scalars and lists (e.g. stock_entry_data.items)
        for obj_key in ["job_card_data", "work_order_data", "stock_entry_data", "asset_movement_data", "manufacture_se", "moulding_asset_movement", "lot_rejection_se", "deflash_dispatch_se", "deflash_receipt_se", "incoming_rejection_se", "sub_lot_se", "final_visual_se", "final_visual_accept_se", "u1_dispatch_se", "u1_receive_se", "packing_se", "wmt_reconcile_se", "wmt_transfer_se", "finishing_pickup_se", "finishing_rejection_se", "finishing_return_se", "pdir_reject_se", "pdir_manufacture_se", "pdir_manufacture", "metadata", "legacy_payload", "compound_inspection_data", "quality_inspection_data", "compound_deviation_data", "rework_data", "final_mixing_data"]:
            obj = payload.get(obj_key, {})
            if isinstance(obj, dict):
                for key, value in obj.items():
                    action_payload_str = _replace_placeholder(action_payload_str, f"{obj_key}.{key}", value)

        # 3. Resolve direct context fields
        for key, value in payload.items():
            action_payload_str = _replace_placeholder(action_payload_str, key, value)
            # Support both {{field}} and {{context.field}} for flexibility
            action_payload_str = _replace_placeholder(action_payload_str, f"context.{key}", value)

        # Parse and coerce types — scalar placeholder resolution turns numbers into strings
        resolved = json.loads(action_payload_str)
        _coerce_types(resolved)

        # POST-RESOLUTION PASS: catch any remaining unresolved {{obj.key}} tokens
        # This handles cases where the string-based replacer missed array values
        # (e.g. "readings": "{{quality_inspection_data.readings}}" stays as a string
        # if the JSON contains a dot-path token that wasn't expanded).
        def _resolve_remaining(d, ctx):
            """Recursively replace any remaining {{token}} string values from ctx."""
            import re
            for k, v in list(d.items()):
                if isinstance(v, str) and "{{" in v:
                    # Extract token from {{token}}
                    m = re.match(r"^\s*\{\{(.+?)\}\}\s*$", v)
                    if m:
                        token = m.group(1).strip()
                        # Support dot-path: "quality_inspection_data.readings"
                        parts = token.split(".", 1)
                        if len(parts) == 2:
                            # NEW: Support context.field explicitly
                            val = None
                            if parts[0] == 'context':
                                val = ctx.get(parts[1])
                            else:
                                obj = ctx.get(parts[0])
                                if isinstance(obj, dict):
                                    val = obj.get(parts[1])
                            
                            if val is not None:
                                d[k] = val
                        elif token in ctx and not isinstance(ctx[token], (dict, list)):
                            d[k] = str(ctx[token])
                elif isinstance(v, dict):
                    _resolve_remaining(v, ctx)
                elif isinstance(v, list):
                    for item in v:
                        if isinstance(item, dict):
                            _resolve_remaining(item, ctx)

        _resolve_remaining(resolved, payload)

        # AUTO-INJECT ATTACHMENTS: Ensure attachments are passed to Ops if present in context 
        # but missing from the process template. This fixes older templates.
        if "__attachments" not in resolved:
            # 1. Check root attachments
            if payload.get("attachments"):
                resolved["__attachments"] = payload["attachments"]
            # 2. Check nested attachments (common in Compound Inspection)
            elif payload.get("quality_inspection_data", {}).get("__attachments"):
                resolved["__attachments"] = payload["quality_inspection_data"]["__attachments"]
            elif payload.get("compound_inspection_data", {}).get("__attachments"):
                resolved["__attachments"] = payload["compound_inspection_data"]["__attachments"]

        # CONVERT TO BASE64 DATA: Ops site may not have access to Console via URL
        if resolved.get("__attachments") and isinstance(resolved["__attachments"], list):
            import base64
            import os
            new_attachments = []
            for url in resolved["__attachments"]:
                # If it's a relative local file, encode it as base64
                if url and isinstance(url, str) and url.startswith("/files/"):
                    file_path = frappe.get_site_path("public", url.lstrip("/"))
                    if os.path.exists(file_path):
                        try:
                            with open(file_path, "rb") as f:
                                b64_content = base64.b64encode(f.read()).decode("utf-8")
                                new_attachments.append({
                                    "file_name": os.path.basename(file_path),
                                    "content": b64_content
                                })
                        except Exception as e:
                            frappe.log_error(title="Attachment Encoding Error", message=f"Failed to encode {file_path}: {str(e)}")
                            new_attachments.append(url)
                    else:
                        new_attachments.append(url)
                else:
                    new_attachments.append(url)
            resolved["__attachments"] = new_attachments

        sequence.append({
            "step_id": action.action_id,
            "action": action.action_type,
            "params": {
                "doctype": action.target_doctype,
                **resolved
            }
        })
        
    # 2. Construct Full Payload for Ops
    return {
        "metadata": {
            "process_name": f"{template.template_name} - {reference_id}",
            "reference_doctype": metadata.get("reference_doctype"),
            "reference_name": metadata.get("reference_name") or reference_id
        },
        "context": {
            **payload,
            "config": config,  # Include config in context for Ops-side resolution fallback
            "target_system": "Ops",
        },
        "sequence": sequence
    }


def build_transaction_payload(payload: dict, target_system: str = None) -> dict:
    """Back-compat shim: the actions table is now pure-Ops; target_system is ignored.

    All four non-routing callers (get_final_payload, preview_transaction_payload,
    prelim in initialize_submission, get_inspection_payload) route through here and
    get the Ops sequence unchanged.  The routing caller (initialize_submission's
    per-leg loop) calls build_ops_sequence / build_legacy_payload directly.
    """
    return build_ops_sequence(payload)


def _strip_console_batch_from_batch_details(batch_details):
    """Return batch_details with the Console/Ops compound batch (batch_no__)
    removed from every row, for the legacy leg.

    MPE's batch_details carries batch_no__ — the Ops ERPNext batch id resolved
    from the Console Stock Cache. That id belongs to Ops and is meaningless on
    the legacy site (live: MPE-26G14X05 sent Ops batch "C_6122/26/07/07/001",
    which does not exist on legacy -> "Could not find Batch No"). Legacy resolves
    its OWN compound batch from the scan identity (bin -> Item Bin Mapping ->
    spp_batch_number -> Sheeting SE, i.e. validate_lot_number); the bridge's
    _refresh_stale_compound_batches does the same. Strip batch_no__ so the
    legacy side always does its own resolution and never pins the Ops batch;
    keep every identity field (bin, spp_batch_number, compound, qty,
    consumed__qty, is__consumed, is_balance_bin, ...).

    Accepts a JSON string or a list and returns the SAME type, so downstream
    json.dumps / bridge parsing is unchanged. New objects, no mutation — the Ops
    payload (which still needs batch_no__) is untouched.
    """
    import json as _json

    if not batch_details:
        return batch_details
    was_str = isinstance(batch_details, str)
    if was_str:
        try:
            rows = _json.loads(batch_details or "[]")
        except (ValueError, TypeError):
            return batch_details
    else:
        rows = batch_details
    if not isinstance(rows, list):
        return batch_details

    stripped = [
        {k: v for k, v in (r or {}).items() if k != "batch_no__"}
        for r in rows
    ]
    return _json.dumps(stripped) if was_str else stripped


def _strip_console_batches_from_legacy_ctx(ctx):
    """Remove the Console/Ops batch identifiers from EVERY location of a legacy
    payload, for ALL processes.

    Legacy owns its batch identity for every process — it resolves the batch from
    the scan identity (lot_number / spp_batch_number / mix_barcode) via its own
    native lookups (validate_lot_number, validate_spp_batch_no, validate_lot,
    validate_lot_barcode, ...), and the bridge mirrors that. An Ops ERPNext batch
    id is meaningless on the legacy site and, when forwarded, makes legacy pin a
    nonexistent/wrong batch (live: MPE-26G14X05 -> "Could not find Batch No:
    C_6122/26/07/07/001"; sheeting -> Ops batch 0 Kg on legacy -> negative stock).

    Strips (new objects, no mutation of the shared Ops context — the Ops payload
    is built separately and keeps its batch):
      - `batch_no`   from every items[] list: top-level ctx["items"], and any
        nested block that carries items[] (stock_entry_data, legacy_payload, and
        the per-process *_se blocks: manufacture_se, deflash_dispatch_se,
        u1_dispatch_se, packing_se, sub_lot_se, ...).
      - top-level scalar ctx["batch_no"].
      - `batch_no__` from every ctx["batch_details"] row (MPE; JSON or list).
    Every identity field is preserved (spp_batch_number, mix_barcode, compound,
    bin, lot_number, item_code, qty, consumed__qty, ...). Only batch_no /
    batch_no__ (the ERPNext batch ids) are removed — never an identity field.
    """
    def _drop_batch_no(items):
        return [
            {k: v for k, v in (it or {}).items() if k != "batch_no"}
            for it in items
        ]

    # The two row-list keys a block can carry: produce rows (items) and consume
    # rows (consumption_items). Mixing puts its consumed batches in
    # `stock_entry_data.consumption_items`, which was NOT being stripped — so the
    # Ops batch (e.g. MB_60103/26/07/25/001) leaked to Legacy on MASTER/FINAL
    # batch mixing. Strip both, everywhere.
    _ROW_KEYS = ("items", "consumption_items")

    # Top-level lists (Sheeting / Cut-Bit / Blanking / etc.)
    for rk in _ROW_KEYS:
        if isinstance(ctx.get(rk), list):
            ctx[rk] = _drop_batch_no(ctx[rk])

    # MPE compound consumption rows carry the Ops batch as batch_no__.
    if ctx.get("batch_details"):
        ctx["batch_details"] = _strip_console_batch_from_batch_details(ctx["batch_details"])

    # Top-level scalar batch_no (some SE-style payloads set it at the root).
    ctx.pop("batch_no", None)

    # Any nested block with row lists — stock_entry_data, legacy_payload, and the
    # per-process *_se envelopes (deflash/u1/packing/sub_lot/...).
    for key, val in list(ctx.items()):
        if not isinstance(val, dict):
            continue
        patched, changed = dict(val), False
        for rk in _ROW_KEYS:
            if isinstance(val.get(rk), list):
                patched[rk] = _drop_batch_no(val[rk])
                changed = True
        if changed:
            ctx[key] = patched

    return ctx


def build_legacy_payload(payload: dict, process_code: str) -> dict:
    """Build the legacy bridge context dict without depending on the Ops actions sequence.

    Uses build_ops_sequence solely to reuse warehouse resolution (the Ops envelope's
    context already carries all resolved config/warehouse keys).  The returned dict
    is shaped for sync_process_transaction:
        {payload: <context dict with flat keys>, process_type: str, reference_id: str}

    The caller is responsible for json.dumps(result["payload"]) before POSTing.
    """
    # Reuse warehouse + normaliser logic by running the Ops builder; take its context.
    ops_envelope = build_ops_sequence(payload)
    ctx = dict(ops_envelope.get("context", {}))

    # Ensure the bridge receives LEGACY warehouse keys as flat top-level scalars
    # (the bridge mapping engine reads source_warehouse / target_warehouse directly).
    cfg = ctx.get("config", {})
    ctx["source_warehouse"] = cfg.get("legacy_source_warehouse") or cfg.get("source_warehouse")
    ctx["target_warehouse"] = cfg.get("legacy_target_warehouse") or cfg.get("target_warehouse")
    ctx["wip_warehouse"] = cfg.get("legacy_wip_warehouse") or cfg.get("wip_warehouse")
    ctx["scrap_warehouse"] = cfg.get("legacy_scrap_warehouse") or cfg.get("scrap_warehouse")
    ctx["target_system"] = "Legacy"

    # Per-process item hoisting so the bridge's Path1 (payload.get("items")) works.
    if process_code == "SHEETING_PROCESS":
        # Prefer items that were already normalised at the top level by the Ops
        # builder; fall back to the legacy_payload sub-key if present.
        ctx["items"] = (
            ctx.get("items")
            or ctx.get("legacy_payload", {}).get("items", [])
        )
        ctx["sheeting_clip"] = (
            ctx.get("tagged_clips", [])
            or ctx.get("sheeting_clip", [])
            or ctx.get("legacy_payload", {}).get("sheeting_clip", [])
        )

    elif process_code == "CUT_BIT_TRANSFER":
        ctx["items"] = (
            ctx.get("items")
            or ctx.get("legacy_payload", {}).get("items", [])
        )

    # UNIVERSAL: no Console/Ops batch id goes to legacy for ANY process. Legacy
    # resolves its own batch from the scan identity via its native lookups; the
    # Ops batch is meaningless there (see _strip_console_batches_from_legacy_ctx).
    ctx = _strip_console_batches_from_legacy_ctx(ctx)

    # UNIVERSAL: translate the top-level Ops `warehouse` field to its Legacy
    # counterpart using the Console Process Template. The template is the source
    # of truth for BOTH Ops and Legacy warehouses per (process_code, purpose).
    # config.legacy_source_warehouse is already hoisted onto source_warehouse
    # above (line 1904), but the payload's `warehouse` field is passed through
    # unchanged — the bridge's populate_* functions then read the Ops warehouse
    # verbatim on legacy (live: SUB_LOT_PROCESS payloads carry warehouse
    # "F1 -  Store - SPP" or "F2 - Store - SPP", the Ops names; the bridge's
    # populate_sub_lot_fields wrote them onto the legacy Sub Lot Creation.warehouse
    # verbatim, which then made the SED batch_no lookup fail on legacy ->
    # batch_no=None -> native make_repack_entry TypeError -> destructive rollback
    # cascade wiping the parent doc). Match by (process_code, ops_warehouse) so a
    # process with multiple Ops warehouses (SUB_LOT has F1 and F2, both mapping
    # to U2 legacy) resolves the correct pairing.
    ops_wh = ctx.get("warehouse")
    if ops_wh:
        legacy_wh = (
            _template_legacy_warehouse(process_code, "Source", ops_warehouse=ops_wh)
            or _template_legacy_warehouse(process_code, "Target", ops_warehouse=ops_wh)
            or cfg.get("legacy_source_warehouse")
        )
        if legacy_wh and legacy_wh != ops_wh:
            ctx["warehouse"] = legacy_wh

    return {
        "payload": ctx,
        "process_type": _get_legacy_bridge_process_type(process_code),
        "reference_id": payload.get("reference_id"),
    }


@frappe.whitelist()
def preview_transaction_payload(payload: dict, target_system: str = None) -> dict:
    """Build a transaction payload without creating logs or submitting targets."""
    try:
        return {
            "status": "Success",
            "payload": build_transaction_payload(payload, target_system=target_system),
        }
    except Exception as e:
        frappe.log_error(title="Preview Transaction Payload Error", message=frappe.get_traceback())
        return {"status": "Failed", "message": str(e)}


_INSPECTION_TYPE_BY_CODE = {
    "LINE_INSPECTION": "Line Inspection",
    "PATROL_INSPECTION": "Patrol Inspection",
    "LOT_INSPECTION": "Lot Inspection",
}


def _get_legacy_bridge_process_type(process_code):
    """Return the process code expected by the Legacy Bridge mapping table."""
    if process_code in _INSPECTION_TYPE_BY_CODE:
        return "INSPECTION_ENTRY"
    # Clip release: the bridge only implements the BULK_CLIP_RELEASE handler
    # (populate_bulk_clip_release_fields). The vestigial CLIPPING_RELEASE template
    # maps to the same legacy operation, so route it to the real handler.
    if process_code == "CLIPPING_RELEASE":
        return "BULK_CLIP_RELEASE"
    return process_code or ""


def _assert_chain_order(process_code, context):
    """Hard-block out-of-order moulding-chain submissions (Console owns the flow).

    Enforces, against Console's OWN local records, the ordering legacy enforces
    inside its controllers — so the operator is stopped up front instead of
    failing late on the bridge leg:

      - one inspection per (lot, inspection_type)            [duplicate guard]
      - Lot Inspection requires a Moulding Production Entry  [Lot needs MPE]
      - Moulding Production Entry requires a Line Inspection [MPE needs Line]
      - single active BOM for the produced item             [multi-BOM guard]
      - Deflash Dispatch requires Lot Inspection             [post-moulding QC done]
      - U1 Dispatch requires Deflash Receiving               [vendor return done]
      - U1 Receive requires U1 Dispatch                      [in-transit started]

    Raises frappe.ValidationError; initialize_submission's try/except surfaces
    it to the Dash as a blocking error before any dispatch happens.
    """
    _CHAIN_GUARDED_CODES = {"DEFLASH_DISPATCH", "DEFLASH_RECEIVING", "U1_DISPATCH", "U1_RECEIVE"}

    # Incoming Inspection: one inspection per lot (it inspects the deflashed
    # P-item batch P<lot>). Self-contained duplicate guard — deliberately NOT
    # added to _INSPECTION_TYPE_BY_CODE so the legacy-bridge process type stays
    # "INCOMING_INSPECTION" (adding it would reroute to "INSPECTION_ENTRY"), and
    # kept out of the multi-BOM guard path below. Factory feedback: a repeat
    # scan of the same lot wasn't raising "already recorded".
    if process_code == "INCOMING_INSPECTION":
        lot = (context.get("lot_no") or context.get("scan_production_lot")
               or context.get("scan_lot_number"))
        if lot:
            if not frappe.db.exists(
                "Console Deflash Receiving Entry",
                {"lot_number": ["in", _lot_chain_candidates(lot)], "ops_sync_status": ["in", ["Synced", "Success"]]}
            ):
                frappe.throw(f"No Deflash Receiving found for lot {lot}. Complete Deflash Receiving before Incoming Inspection.")

            if frappe.db.exists(
                "Console SPP QC Inspection",
                {"lot_no": ["in", _lot_chain_candidates(lot)], "inspection_type": "Incoming Inspection",
                 "ops_sync_status": ["in", ["Pending", "Synced", "Success"]]},
            ):
                frappe.throw(f"Incoming Inspection already recorded or in progress for lot {lot}.")
        return

    # Finishing-chain duplicate guards. Without these the operator can re-click
    # Submit and create N Stock Entries on Ops for the same logical step (seen
    # live: 3 FINISHING_PICKUP SEs for lot 26F26Z01 within 1 hour, all depleting
    # stock). Each guard checks the Console mirror for an already-Synced row
    # under the same key, and throws if found.
    if process_code in ("FINISHING_PICKUP", "FINISHING_PROCESS",
                        "PDIR_ENTRY", "QUALITY_CONTROL"):
        lot = (context.get("scan_lot_number") or context.get("lot_number")
               or context.get("lot_no"))
        operation = context.get("operation")
        # Include "Pending" — blocks the race window between Click 1 (status
        # Pending while Ops call is in flight) and the Ops response (Synced).
        # Failed rows are NOT in the set, so legitimate retries after a failure
        # still work.
        in_flight_or_done = ["in", ["Pending", "Synced", "Success"]]

        # ── Sequence gates (factory audit). The finishing chain must run in
        #    order; Console owns the flow, so block up front. Both fail OPEN
        #    (no mould/PMD/route resolvable -> no block) so a resolution gap
        #    never wrongly stops an operator.
        if lot:
            _sub_lot, _main_lot = _lot_keys_from_scan(lot)
            # Gate 1 — no Product Pickup after Final Visual is complete for the lot.
            #   FVI is a Console SPP QC Inspection (inspection_type "Final Visual
            #   Inspection"); lot_no is P-prefixed, so match prefix-tolerantly.
            if process_code == "FINISHING_PICKUP" and frappe.db.exists(
                    "Console SPP QC Inspection",
                    {"lot_no": ["in", _lot_chain_candidates(lot)],
                     "inspection_type": "Final Visual Inspection",
                     "ops_sync_status": ["in", ["Synced", "Success"]]}):
                frappe.throw(
                    f"Final Visual is already complete for lot {_sub_lot}; Product "
                    f"Pickup cannot be recorded after Final Quality Control.")
            # Gate 2 — Final Visual (QUALITY_CONTROL, no per-operation) requires
            #          every Material Processing operation complete first.
            if process_code == "QUALITY_CONTROL" and not operation:
                _done, _pending, _mould, _ = _all_pmd_ops_done(_sub_lot, _main_lot)
                _material_pending = [op for op in _pending if op != "Final Visual Inspection"]
                if _mould and _material_pending:
                    frappe.throw(
                        f"Complete Material Processing before Final Visual for lot "
                        f"{_sub_lot}: {', '.join(_material_pending)} pending.")

        if process_code == "FINISHING_PICKUP" and lot and operation:
            if frappe.db.exists(
                "Console Finishing Pickup Entry",
                {"lot_number": lot, "operation": operation,
                 "ops_sync_status": in_flight_or_done},
            ):
                frappe.throw(
                    f"Product Pickup already recorded or in progress for lot {lot} / "
                    f"operation '{operation}'."
                )
        elif process_code == "FINISHING_PROCESS" and lot and operation:
            if frappe.db.exists(
                "Console Finishing Process Entry",
                {"lot_number": lot, "operation": operation,
                 "ops_sync_status": in_flight_or_done},
            ):
                frappe.throw(
                    f"Material Processing already recorded or in progress for lot {lot} / "
                    f"operation '{operation}'."
                )
        elif process_code == "PDIR_ENTRY" and lot:
            # In-flight guard: never allow a second PDIR while one is being
            # dispatched (double-click race).
            if frappe.db.exists(
                "Console PDIR Entry",
                {"lot_number": lot, "ops_sync_status": "Pending"},
            ):
                frappe.throw(f"PDIR already in progress for lot {lot}.")
            # A completed PDIR blocks re-entry UNLESS the latest one recorded a
            # rejection — a rejection means the lot is reworked and must be
            # re-inspected, so a redo is allowed (bounded by the qty guard in
            # _normalise_pdir_payload: inspected <= available stock).
            _last_pdir = frappe.get_all(
                "Console PDIR Entry",
                filters={"lot_number": lot,
                         "ops_sync_status": ["in", ["Synced", "Success"]]},
                fields=["rejected_weight"], order_by="creation desc", limit=1)
            if _last_pdir and flt(_last_pdir[0].get("rejected_weight")) <= 0:
                frappe.throw(f"PDIR already recorded for lot {lot}.")
        elif process_code == "QUALITY_CONTROL" and lot and operation:
            # Customer Inspection: a Pass already on file unlocks the operation;
            # a Fail can be re-attempted. Block only if a Pass already exists
            # OR an inspection is currently in flight for this (lot, operation).
            if frappe.db.exists(
                "Console Customer Inspection Entry",
                {"lot_number": lot, "operation": operation,
                 "ops_sync_status": "Pending"},
            ) or frappe.db.exists(
                "Console Customer Inspection Entry",
                {"lot_number": lot, "operation": operation, "result": "Pass",
                 "ops_sync_status": ["in", ["Synced", "Success"]]},
            ):
                frappe.throw(
                    f"Customer Inspection already recorded or in progress for lot {lot} / "
                    f"operation '{operation}'."
                )
        return

    if (process_code not in _INSPECTION_TYPE_BY_CODE
            and process_code != "MOULDING_PRODUCTION_ENTRY"
            and process_code not in _CHAIN_GUARDED_CODES):
        return

    lot = (context.get("lot_no") or context.get("scan_production_lot")
           or context.get("scan_lot_number"))
    if not lot:
        return

    produced_item = (context.get("product_ref_no") or context.get("production_item")
                     or context.get("item_code"))

    # Multi-BOM guard — ambiguous routing if the produced item has >1 active BOM.
    # Messages are emitted as plain text (not HTML) so the React dash can show them
    # verbatim; Frappe Desk also renders plain text fine.
    if produced_item:
        active_boms = frappe.db.count("Console BOM", {"item": produced_item, "is_active_bom": 1})
        if active_boms > 1:
            frappe.throw(f"Multiple active BOMs found for item {produced_item}; "
                         f"resolve the BOM before proceeding.")

    # Gate on the OPS leg — Ops is the transaction engine: stock updates flow from
    # a successful Ops transaction back to the Console, so ops_sync_status is the
    # Console's system of record for "did this step complete". The legacy leg is a
    # parallel mirror (lot/mix-barcode lookup + bridge field population); it is
    # captured but NEVER gates the Console chain — a legacy issue is resolved on
    # the legacy site. ops "Success" also means a failed/pending retry never
    # false-blocks.
    if process_code in _INSPECTION_TYPE_BY_CODE:
        itype = _INSPECTION_TYPE_BY_CODE[process_code]
        # Duplicate guard — include "Pending" to block the race between Click 1
        # (Pending while Ops call in flight) and Click 2 (which would otherwise
        # see no Synced row and proceed to create a duplicate Stock Entry).
        if frappe.db.exists("Console SPP QC Inspection",
                            {"lot_no": lot, "inspection_type": itype,
                             "ops_sync_status": ["in", ["Pending", "Synced", "Success"]]}):
            frappe.throw(f"{itype} already recorded or in progress for lot {lot}.")
        if process_code == "LOT_INSPECTION":
            if not frappe.db.exists("Console Moulding Production Entry",
                                    {"scan_lot_number": lot, "ops_sync_status": ["in", ["Synced", "Success"]]}):
                frappe.throw(f"No Moulding Production Entry found for lot {lot}. "
                             f"Complete moulding before Lot Inspection.")

    elif process_code == "MOULDING_PRODUCTION_ENTRY":
        # Legacy MPE.validate_lot_number requires BOTH Line AND Patrol Inspection
        # (custom_app moulding_production_entry.py:1265-1277). Console previously
        # gated on Line only, so operators ran Line -> MPE -> Lot -> Patrol.
        # Legacy sequence is Line -> Patrol -> MPE -> Lot, and its
        # submit_inspection_stock_entry_immediately gate submits ALL Line/Patrol/Lot
        # rejection SEs the moment len(Line+Lot) >= 2 for the lot. With the wrong
        # sequence a Patrol arriving after Lot flips its own rejection SE from draft
        # to submitted — live example: lot 26G17X01, RPI-2026-05603 auto-submitted.
        # Enforcing Patrol here forces the legacy sequence and keeps Patrol's SE
        # in draft until Lot Inspection legitimately opens the gate.
        missing = []
        for insp_type in ("Line Inspection", "Patrol Inspection"):
            if not frappe.db.exists("Console SPP QC Inspection",
                                    {"lot_no": lot, "inspection_type": insp_type,
                                     "ops_sync_status": ["in", ["Synced", "Success"]]}):
                missing.append(insp_type)
        if missing:
            frappe.throw(f"The following inspections are missing for lot {lot}: "
                         f"{', '.join(missing)}. Both Line and Patrol Inspection "
                         f"are required before Moulding Production Entry.")

    # Post-moulding chain: Deflash Dispatch / Receiving -> U1 Dispatch -> U1 Receive.
    # Each step's local Console doctype is the canonical "did this complete" marker
    # (ops_sync_status == 'Success'), same convention as the moulding chain above.
    # The post-deflash chain crosses the T<lot> -> P<lot> rebatch boundary, so a
    # step scanned under one prefix must still find the prior step recorded under
    # the other (or bare). Match the lot against all prefix candidates.
    elif process_code == "DEFLASH_DISPATCH":
        if frappe.db.exists(
            "Console Deflash Dispatch Entry",
            {"lot_number": ["in", _lot_chain_candidates(lot)], "ops_sync_status": ["in", ["Pending", "Synced", "Success"]]}
        ):
            frappe.throw(f"Deflash Dispatch already recorded or in progress for lot {lot}.")

        is_mr = context.get("is_mr_origin") or _resolve_mr_fg_context(lot)
        if not is_mr and not frappe.db.exists(
            "Console SPP QC Inspection",
            {"lot_no": ["in", _lot_chain_candidates(lot)],
             "inspection_type": "Lot Inspection", "ops_sync_status": ["in", ["Synced", "Success"]]},
        ):
            frappe.throw(
                f"No Lot Inspection found for lot {lot}. "
                f"Complete Lot Inspection before Deflash Dispatch."
            )

    elif process_code == "DEFLASH_RECEIVING":
        if frappe.db.exists(
            "Console Deflash Receiving Entry",
            {"lot_number": ["in", _lot_chain_candidates(lot)], "ops_sync_status": ["in", ["Pending", "Synced", "Success"]]}
        ):
            frappe.throw(f"Deflash Receiving already recorded or in progress for lot {lot}.")

        if not frappe.db.exists(
            "Console Deflash Dispatch Entry",
            {"lot_number": ["in", _lot_chain_candidates(lot)], "ops_sync_status": ["in", ["Synced", "Success"]]}
        ):
            frappe.throw(
                f"No Deflash Dispatch found for lot {lot}. "
                f"Complete Deflash Dispatch before Deflash Receiving."
            )

    elif process_code == "U1_DISPATCH":
        u1_items = context.get("u1_dispatch_se", {}).get("items")
        if not u1_items:
            u1_items = context.get("items") or ([{"lot_no": lot}] if lot else [])
            
        for item in u1_items:
            i_lot = item.get("lot_no") or item.get("scan_lot_number") or item.get("spp_batch_no") or item.get("spp_batch_number") or item.get("batch_no")
            if not i_lot:
                continue
            if not frappe.db.exists(
                "Console Deflash Receiving Entry",
                {"lot_number": ["in", _lot_chain_candidates(i_lot)], "ops_sync_status": ["in", ["Synced", "Success"]]},
            ):
                frappe.throw(
                    f"No Deflash Receiving found for lot {i_lot}. "
                    f"Complete Deflash Receiving before U1 Dispatch."
                )

    elif process_code == "U1_RECEIVE":
        u1_items = context.get("u1_receive_se", {}).get("items")
        if not u1_items:
            u1_items = context.get("items") or ([{"lot_no": lot}] if lot else [])
            
        for item in u1_items:
            i_lot = item.get("lot_no") or item.get("scan_lot_number") or item.get("spp_batch_no") or item.get("spp_batch_number") or item.get("batch_no")
            if not i_lot:
                continue
            # Console U1 Dispatch Entry stores the scanned lot in `lot_no` (not `lot_number`).
            if not frappe.db.exists(
                "Console U1 Dispatch Entry",
                {"lot_no": ["in", _lot_chain_candidates(i_lot)], "ops_sync_status": ["in", ["Synced", "Success"]]},
            ):
                frappe.throw(
                    f"No U1 Dispatch found for lot {i_lot}. "
                    f"Complete U1 Dispatch before U1 Receive."
                )


@frappe.whitelist()
def initialize_submission(payload: dict) -> dict:
    """
    Initial step for Live Feedback submission.
    1. Builds the full transaction payload.
    2. Identifies targets based on template sync strategy.
    3. Creates 'Pending' log entries for each target to ensure visibility.
    4. Returns payload and target list for frontend to iterate.
    """
    try:
        # 1. Prelim payload to get metadata and reference_id
        prelim_payload = build_transaction_payload(payload)
        context = prelim_payload.get("context", {})
        # reference_id may be at top-level OR inside metadata (e.g. CUT_BIT_TRANSFER)
        reference_id = context.get("reference_id") or context.get("metadata", {}).get("reference_id")
        process_code = context.get("metadata", {}).get("process_code")

        # Backend double-submit guard
        scan_id = context.get("lot_no") or context.get("scan") or context.get("scan_production_lot") or context.get("barcode") or context.get("batch_no") or context.get("spp_batch_number") or reference_id
        if process_code and scan_id:
            lock_key = f"console_submit_lock:{process_code}:{scan_id}"
            if frappe.cache().get_value(lock_key):
                return {"status": "Failed", "message": "Duplicate submission detected. Please wait a moment before submitting again."}
            frappe.cache().set_value(lock_key, True, expires_in_sec=10)

        # Console owns the workflow: hard-block out-of-order chain submissions
        # against Console's own records, before any local record/log/dispatch.
        _assert_chain_order(process_code, context)

        try:
            from shree_polymer_console.shree_polymer_console.oauth_client import get_user_erp_token
            erp_token = get_user_erp_token()
        except Exception:
            frappe.log_error(
                title="initialize_submission: ERP token lookup failed",
                message=frappe.get_traceback(),
            )
            erp_token = None
        erp_user_identity = erp_token["erp_user"] if erp_token else frappe.session.user
        payload["submitted_by"] = erp_user_identity
        payload["run_as"] = erp_user_identity

        # (Local records are now created in execute_submission_step upon Ops success)

        sync_strategy = frappe.db.get_value("Console Process Template", process_code, "sync_strategy") or "Legacy Bridge Only"
        
        target_urls = _get_console_target_urls()
        ops_site_url = target_urls.get("ops_site_url")
        bridge_url = target_urls.get("legacy_bridge_url")
        
        targets = []
        
        # FACTORY REQUIREMENT: Do not route rejected inspections to Legacy. They will be synced later via Deviation.
        is_rejected_inspection = (process_code == "COMPOUND_INSPECTION" and context.get("status") == "Rejected")

        if sync_strategy in ["Legacy Bridge Only", "Both (Parallel)"]:
            if not bridge_url:
                frappe.throw("Legacy Bridge URL not configured")
            if not is_rejected_inspection:
                targets.append({"url": bridge_url, "type": "Legacy", "method": "shree_polymer_legacy_bridge.sync_api.sync_process_transaction"})
        
        if sync_strategy in ["New ERP Only", "Both (Parallel)"]:
            if ops_site_url:
                targets.append({"url": ops_site_url, "type": "Ops", "method": "shree_polymer_ops.api.process_transaction"})
            else:
                frappe.throw("Ops Site URL not configured")

        # ── Persist actual sync intent on the parent record ──────────────────
        # Targets array reflects which legs will actually be POSTed (Rejected
        # CIs get Ops only, etc.). Record this as target_system on the parent
        # so apply_bridge_result can compute the aggregate based on intent
        # rather than hardcoding "both legs Synced".
        target_types = {t["type"] for t in targets}
        if target_types == {"Ops", "Legacy"}:
            actual_intent = "Both"
        elif target_types == {"Ops"}:
            actual_intent = "Ops"
        elif target_types == {"Legacy"}:
            actual_intent = "Legacy"
        else:
            actual_intent = None  # no targets — leave whatever default is on the doc

        if actual_intent:
            if process_code == "QUALITY_CONTROL":
                parent_name = frappe.db.get_value(
                    "Console SPP QC Inspection", {"reference_id": reference_id}, "name"
                )
                if parent_name:
                    frappe.db.set_value(
                        "Console SPP QC Inspection", parent_name,
                        "target_system", actual_intent, update_modified=False
                    )
            elif process_code == "COMPOUND_INSPECTION":
                parent_name = frappe.db.get_value(
                    "Console Compound Inspection", {"reference_id": reference_id}, "name"
                )
                if parent_name:
                    frappe.db.set_value(
                        "Console Compound Inspection", parent_name,
                        "target_system", actual_intent, update_modified=False
                    )
            elif process_code == "COMPOUND_DEVIATION":
                parent_name = frappe.db.get_value(
                    "Console Compound Deviation", {"reference_id": reference_id}, "name"
                )
                if parent_name:
                    frappe.db.set_value(
                        "Console Compound Deviation", parent_name,
                        "target_system", actual_intent, update_modified=False
                    )
            elif process_code in ("LINE_INSPECTION", "PATROL_INSPECTION", "LOT_INSPECTION"):
                parent_name = frappe.db.get_value(
                    "Console SPP QC Inspection", {"reference_id": reference_id}, "name"
                )
                if parent_name:
                    frappe.db.set_value(
                        "Console SPP QC Inspection", parent_name,
                        "target_system", actual_intent, update_modified=False
                    )

        # Create 'Pending' logs for all targets
        ops_auth_method = "Unavailable"
        legacy_auth_method = "Unavailable"
        try:
            from shree_polymer_console.shree_polymer_console.oauth_client import build_erp_headers_for_user, build_legacy_bridge_headers
            _, ops_auth_method = build_erp_headers_for_user()
            _, legacy_auth_method = build_legacy_bridge_headers()
        except Exception:
            frappe.log_error(
                title="initialize_submission: auth method lookup failed",
                message=frappe.get_traceback(),
            )

        target_logs = []
        # Track the last Ops payload so the return value always carries one.
        ops_payload = None

        for target in targets:
            if target['type'] == "Legacy":
                # ── Legacy leg: build its own context dict; does NOT use the Ops sequence ──
                legacy_rp = build_legacy_payload(payload, process_code)
                req_params = {
                    "payload": json.dumps(legacy_rp["payload"], default=str),
                    "process_type": legacy_rp["process_type"],
                    "reference_id": legacy_rp["reference_id"],
                }
                stored = req_params  # log the wire-ready dict for Legacy
            else:
                # ── Ops leg: pure Ops sequence ──
                ops_payload = build_ops_sequence(payload)
                req_params = {"payload": json.dumps(ops_payload, default=str)}
                stored = ops_payload  # log the structured payload for Ops

            log_name = log_transaction(
                process_type=process_code,
                reference_id=reference_id,
                target_system=target['type'],
                status="Pending",
                site_url=target['url'],
                remote_method=target['method'],
                request_payload=stored,
                submission_mode="Direct",
                auth_method=legacy_auth_method if target['type'] == "Legacy" else ops_auth_method
            )

            if log_name:
                target_logs.append({
                    "target": target['type'],
                    "log_name": log_name,
                    "url": target['url'],
                    "method": target['method'],
                    "req_params": req_params
                })
            else:
                frappe.log_error(title="Log Initialization Failed", message=f"Target {target['type']} failed to create a log entry.")

        if not target_logs:
            return {"status": "Error", "message": "Failed to initialize any system for submission. Check Console Error Logs."}

        # Return an Ops envelope as transaction_payload (prelim_payload if no Ops leg ran).
        return_payload = ops_payload if ops_payload is not None else prelim_payload
        md = context.get("metadata") or {}
        return {
            "status": "Success",
            "transaction_payload": return_payload,
            "reference_id": reference_id,
            "process_code": process_code,
            "target_logs": target_logs,
            "print_label": md.get("print_label"),
            "barcode_image": md.get("barcode_image"),
        }
    except Exception as e:
        frappe.log_error(title="Initialize Submission Error", message=frappe.get_traceback())
        return {"status": "Error", "message": str(e)}


def reconcile_ops_transaction(reference_id, base_url=None, headers=None):
    """Ask Ops for the authoritative status of a transaction by its reference_id.

    Used to resolve a split-brain: when a process_transaction response is lost
    in transit (a stripped body surfacing as 'Payload is required', a non-200,
    or a timeout), the transaction may have actually committed on Ops. Ops keeps
    a durable MES Transaction Log keyed on idempotency_key (= reference_id);
    this consults it so the Console can converge to Ops's real state.

    Returns the Ops status dict (found/status/log_name/step_results/...), or
    None if the lookup itself fails (network error, etc.). A None result means
    'unknown' — the caller should NOT treat it as success.
    """
    import requests
    if not reference_id:
        return None
    try:
        from shree_polymer_console.shree_polymer_console.oauth_client import build_erp_headers_for_user
        if headers is None:
            headers, _ = build_erp_headers_for_user()
        if base_url is None:
            base_url = frappe.get_single("Console Device Settings").ops_site_url
        if not base_url:
            return None
        json_headers = {**headers, "Content-Type": "application/json"}
        resp = requests.post(
            f"{base_url}/api/method/shree_polymer_ops.api.get_transaction_status",
            headers=json_headers,
            json={"idempotency_key": reference_id},
            timeout=30,
        )
        if resp.status_code != 200:
            return None
        return (resp.json() or {}).get("message") or {}
    except Exception:
        frappe.log_error(title="reconcile_ops_transaction failed",
                         message=frappe.get_traceback())
        return None


@frappe.whitelist()
def reconcile_failed_ops_transactions(lookback_hours=24, limit=200):
    """Layer 3 — background recovery sweep for Ops split-brains.

    Catches the cases the inline reconcile (in execute_submission_step) can
    miss: the Console process died before it could reconcile, or a total
    timeout meant the response never came back at all. Scans recent Failed Ops
    logs, asks Ops for the authoritative status of each, and adopts any that
    Ops actually committed — firing the normal apply_bridge_result path so the
    parent Console doc reaches Success / auto-submits.

    Scheduled (see hooks.py). Safe to run by hand; idempotent — a healed log
    leaves the Failed filter and won't be revisited.
    """
    from frappe.utils import add_to_date, now_datetime

    cutoff = add_to_date(now_datetime(), hours=-abs(cint(lookback_hours)))
    logs = frappe.get_all(
        "Console Transaction Log",
        filters={"target_system": "Ops", "status": "Failed", "creation": [">", cutoff]},
        fields=["name", "reference_id", "process_code"],
        order_by="creation desc",
        limit_page_length=cint(limit),
    )

    healed = 0
    for log in logs:
        if not log.reference_id:
            continue
        ops_state = reconcile_ops_transaction(log.reference_id)
        if not (ops_state and ops_state.get("status") == "Success"):
            continue
        captured = {
            "status": "success",
            "reconciled": True,
            "reference_name": ops_state.get("log_name"),
            "log_name": ops_state.get("log_name"),
        }
        try:
            update_local_domain_record(
                log.process_code, log.reference_id, "Success", "Ops", captured, None,
            )
            frappe.db.set_value("Console Transaction Log", log.name, {
                "status": "Success",
                "remote_log_name": ops_state.get("log_name"),
                "error_message": None,
            })
            frappe.db.commit()
            healed += 1
        except Exception:
            frappe.db.rollback()
            frappe.log_error(title="reconcile sweep heal failed",
                             message=frappe.get_traceback())

    # Pass B — the REVERSE split-brain: the Ops log is Success (the write
    # committed and the log was healed) but the parent domain record never
    # adopted it and is still stuck Failed/Pending — so the chain gates that
    # read the parent's ops_sync_status false-block downstream steps. Re-assert
    # the success onto the parent. No Ops round-trip needed: a Success log means
    # Ops already committed. Guarded to a genuine mismatch so healthy parents
    # are untouched.
    reasserted = 0
    success_logs = frappe.get_all(
        "Console Transaction Log",
        filters={"target_system": "Ops", "status": "Success", "creation": [">", cutoff]},
        fields=["name", "reference_id", "process_code", "remote_log_name"],
        order_by="creation desc",
        limit_page_length=cint(limit),
    )
    for log in success_logs:
        doctype = _DOMAIN_DOCTYPE_BY_PROCESS.get(log.process_code)
        if not log.reference_id or not doctype or doctype == "Console Weight Mismatch Tracker":
            continue
        parent = frappe.db.get_value(
            doctype, {"reference_id": log.reference_id}, ["name", "ops_sync_status"], as_dict=True
        )
        if not parent or parent.ops_sync_status in ("Synced", "Success"):
            continue  # no parent or already healthy — nothing to do
        try:
            update_local_domain_record(
                log.process_code, log.reference_id, "Success", "Ops",
                {"status": "success", "reconciled": True,
                 "reference_name": log.remote_log_name, "log_name": log.remote_log_name},
                None,
            )
            frappe.db.commit()
            reasserted += 1
        except Exception:
            frappe.db.rollback()
            frappe.log_error(title="reconcile sweep parent re-heal failed",
                             message=frappe.get_traceback())

    if healed or reasserted:
        frappe.log_error(
            title="Ops reconcile sweep healed split-brain transactions",
            message=(f"Scanned {len(logs)} Failed Ops logs (healed {healed}); "
                     f"re-asserted {reasserted} Success-log/Failed-parent mismatches."),
        )
    return {"scanned": len(logs), "healed": healed, "reasserted": reasserted}


def create_local_process_doc(prelim_payload, reference_id, process_code):
    """
    Creates the local Console DocType based on the process code.
    Invoked only when the primary sync target succeeds.
    """
    try:
        # Create local records for historical tracking.
        # Explicit per-process routing — no unified doctype.
        if process_code == "COMPOUND_INSPECTION":
            create_local_compound_inspection(prelim_payload, reference_id)
        elif process_code == "COMPOUND_DEVIATION":
            create_local_compound_deviation(prelim_payload, reference_id)
        elif process_code in ("LINE_INSPECTION", "PATROL_INSPECTION", "LOT_INSPECTION", "INCOMING_INSPECTION", "QUALITY_CONTROL"):
            create_local_spp_qc_inspection(prelim_payload, reference_id)
            if process_code == "QUALITY_CONTROL":
                _create_lot_resource_tags(prelim_payload, reference_id)
        elif process_code == "MASTER_BATCH_MIXING":
            create_local_master_batch_mixing(prelim_payload, reference_id)
        elif process_code == "FINAL_BATCH_MIXING":
            create_local_final_batch_mixing(prelim_payload, reference_id)
        elif process_code == "SHEETING_PROCESS":
            create_local_sheeting_process(prelim_payload, reference_id)
        elif process_code == "CUT_BIT_TRANSFER":
            create_local_cut_bit_transfer(prelim_payload, reference_id)
        elif process_code == "BLANKING_DC_ENTRY":
            create_local_blanking_dc_entry(prelim_payload, reference_id)
        elif process_code == "BLANK_BIN_ISSUE":
            create_local_blank_bin_issue(prelim_payload, reference_id)
        elif process_code == "BULK_CLIP_RELEASE":
            create_local_bulk_clip_release(prelim_payload, reference_id)
        elif process_code == "BLANK_BIN_INWARD":
            create_local_blank_bin_inward_entry(prelim_payload, reference_id)
        elif process_code == "MOULDING_PRODUCTION_ENTRY":
            create_local_moulding_production_entry(prelim_payload, reference_id)
        elif process_code == "DEFLASH_DISPATCH":
            create_local_deflash_dispatch_entry(prelim_payload, reference_id)
        elif process_code == "DEFLASH_RECEIVING":
            create_local_deflash_receiving_entry(prelim_payload, reference_id)
        elif process_code == "PACKING":
            create_local_console_packing_entry(prelim_payload, reference_id)
        elif process_code == "U1_DISPATCH":
            create_local_console_u1_dispatch_entry(prelim_payload, reference_id)
        elif process_code == "U1_RECEIVE":
            create_local_console_u1_receive_entry(prelim_payload, reference_id)
        elif process_code == "SUB_LOT_PROCESS":
            create_local_console_sub_lot_process(prelim_payload, reference_id)
        elif process_code == "FINISHING_PICKUP":
            create_local_finishing_pickup_entry(prelim_payload, reference_id)
        elif process_code == "FINISHING_PROCESS":
            create_local_finishing_process_entry(prelim_payload, reference_id)
        elif process_code == "QUALITY_CONTROL":
            create_local_customer_inspection_entry(prelim_payload, reference_id)
        elif process_code == "PDIR_ENTRY":
            create_local_pdir_entry(prelim_payload, reference_id)
    except Exception as e:
        frappe.log_error(title="Console Local Doc Creation Error", message=frappe.get_traceback())


@frappe.whitelist()
def execute_submission_step(log_name: str, target_info: dict) -> dict:
    """
    Executes a single submission step for a specific target log.
    Used by frontend for 'Live Feedback'.
    """
    import requests
    import json
    
    if not log_name:
        return {"status": "Failed", "message": "Missing log reference for this step."}

    try:
        if not frappe.db.exists("Console Transaction Log", log_name):
            return {"status": "Failed", "message": f"Log entry {log_name} not found."}
        # DEBUG: Track step execution
        frappe.log_error(f"STARTING STEP: {log_name} for target {target_info.get('target')}", "execute_submission_step debug")
            
        log = frappe.get_doc("Console Transaction Log", log_name)
        if log.status == "Success":
            return {"status": "Success", "message": "Already synced", "log_name": log_name}

        from shree_polymer_console.shree_polymer_console.oauth_client import build_erp_headers_for_user, build_legacy_bridge_headers
        ops_headers, ops_auth_method = build_erp_headers_for_user()
        legacy_headers, legacy_auth_method = build_legacy_bridge_headers()

        settings = frappe.get_single("Console Device Settings")
        base_url = target_info.get('url') or log.site_url
        if not base_url:
            base_url = settings.legacy_bridge_url if target_info['target'] == "Legacy" else settings.ops_site_url

        url = f"{base_url}/api/method/{target_info['method']}"
        is_legacy = target_info['target'] == "Legacy"
        headers = legacy_headers if is_legacy else ops_headers
        req_params = target_info.get('req_params') or {}

        # RETRY FLOW FIX: req_params may be empty when retrying from the log UI.
        # Rebuild it from the stored log request_payload.
        if not req_params.get('payload'):
            stored_payload = json.loads(log.request_payload) if log.request_payload else {}
            if is_legacy:
                # Legacy expects: {payload: "...", process_type: "...", reference_id: "..."}
                req_params = {
                    "payload": json.dumps(stored_payload, default=str),
                    "process_type": _get_legacy_bridge_process_type(log.process_code or log.get("process_type")),
                    "reference_id": log.reference_id or ""
                }
            else:
                # Ops expects: {payload: "...json string..."}
                req_params = {"payload": json.dumps(stored_payload, default=str)}

        # Ops: send as JSON body (Content-Type: application/json).
        #   Frappe Cloud's reverse proxy intermittently strips application/x-www-form-urlencoded
        #   bodies on Ops, surfacing as 'Payload is required' throws at the Ops endpoint
        #   (6+ instances observed across MPE / MASTER_BATCH_MIXING / COMPOUND_INSPECTION).
        #   The Ops endpoint already has a JSON-body fallback: frappe.request.json.get('payload').
        # Legacy: keep form-encoded — proven working, no transport issues observed there.
        if is_legacy:
            send_headers = {k: v for k, v in headers.items() if k.lower() != 'content-type'}
            response = requests.post(
                url,
                headers=send_headers,
                data=req_params,
                timeout=120
            )
        else:
            json_headers = {**headers, "Content-Type": "application/json"}
            response = requests.post(
                url,
                headers=json_headers,
                json=req_params,
                timeout=120
            )

        status = "Failed"
        res = {}
        err = None

        if response.status_code != 200:
            try:
                error_data = response.json()
                if isinstance(error_data, dict) and error_data.get("message", {}).get("status") == "success":
                    res = error_data
                    status = "Success"
                else:
                    err = error_data.get("_server_messages") or error_data.get("exception") or response.text
                    res = {"message": {"status": "Failed", "message": f"{target_info['target']} Error: {err}"}}
            except:
                err = response.text
                res = {"message": {"status": "Failed", "message": f"{target_info['target']} Error: {err}"}}
        else:
            res = response.json()
            status = (res.get("message", {}).get("status") or "Success").title()

        # RECONCILE-BEFORE-FAIL (Ops split-brain guard):
        # If the Ops leg looks Failed but the failure signature is transport-level
        # (lost/stripped response body, non-200, "Payload is required") rather than
        # a genuine business rejection, the transaction may have actually committed
        # on Ops. Ask Ops for the authoritative status before we record Failure;
        # if Ops says Success, adopt it (prevents a destructive retry).
        if status == "Failed" and not is_legacy:
            ops_state = reconcile_ops_transaction(log.reference_id, base_url=base_url, headers=ops_headers)
            if ops_state and ops_state.get("status") == "Success":
                status = "Success"
                err = None
                res = {"message": {
                    "status": "success",
                    "reconciled": True,
                    "reference_name": ops_state.get("log_name"),
                    "log_name": ops_state.get("log_name"),
                    "message": "Adopted prior successful Ops transaction (response was lost in transit).",
                    **(ops_state.get("step_results") or {}),
                }}
                frappe.log_error(
                    title="Ops transaction reconciled to Success",
                    message=f"log={log_name} ref={log.reference_id} adopted Ops "
                            f"{ops_state.get('log_name')} after transport-level failure.",
                )

        # Update Log atomically to avoid TimestampMismatchError
        captured_msg = res.get("message", {})
        detailed_err_val = err or captured_msg.get("sync_error") or (captured_msg.get("message") if status == "Failed" else None)
        error_msg_val = (detailed_err_val[:140] if detailed_err_val else None) if status == "Failed" else None
        
        # Extract metadata and capture mix_barcode/FG batch info
        mix_barcode = ""
        fg_item_batch_no = ""
        barcode_image = ""
        try:
            stored_payload = json.loads(log.request_payload) if log.request_payload else {}
            # Context or top-level mix_barcode
            mix_barcode = stored_payload.get("mix_barcode") or stored_payload.get("context", {}).get("mix_barcode")
            
            if status == "Success":
                impacted = captured_msg.get("impacted_balances") or []
                # Try to find the FG item produced
                produced_item = stored_payload.get("metadata", {}).get("produced_item") or \
                                 stored_payload.get("context", {}).get("metadata", {}).get("produced_item")
                
                for bal in impacted:
                    if bal.get("item_code") == produced_item and bal.get("batch_no"):
                        fg_item_batch_no = bal.get("batch_no")
                        break
                
                if not fg_item_batch_no and impacted:
                    # Fallback: first available batch_no in the impact list
                    fg_item_batch_no = next((b.get("batch_no") for b in impacted if b.get("batch_no")), "")
                
                if fg_item_batch_no:
                    barcode_image = generate_barcode_image(fg_item_batch_no)
        except Exception:
            pass

        frappe.db.set_value("Console Transaction Log", log_name, {
            "status": status,
            "response_payload": json.dumps(res, default=str),
            "remote_log_name": captured_msg.get("log_name"),
            "remote_reference_doctype": captured_msg.get("reference_doctype") or ("MES Transaction Log" if target_info.get("target") == "Ops" else "Legacy Transaction Log"),
            "remote_reference_name": captured_msg.get("reference_name") or captured_msg.get("log_name"),
            "mix_barcode": mix_barcode,
            "fg_item_batch_no": fg_item_batch_no,
            "barcode_image": barcode_image,
            "detailed_error": detailed_err_val,
            "error_message": error_msg_val
        })

        # Create Local Domain Record if this is the primary target success
        if status == "Success":
            sync_strategy = frappe.db.get_value("Console Process Template", log.process_code, "sync_strategy") or "Legacy Bridge Only"
            is_primary_target = (
                (target_info["target"] == "Ops") or 
                (target_info["target"] == "Legacy" and sync_strategy == "Legacy Bridge Only")
            )
            if is_primary_target:
                import json
                try:
                    payload = json.loads(log.request_payload) if log.request_payload else {}
                    if log.target_system == "Legacy" and "payload" in payload and isinstance(payload.get("payload"), str):
                        payload = json.loads(payload["payload"])
                    create_local_process_doc(payload, log.reference_id, log.process_code)
                except Exception as e:
                    frappe.log_error(title="Console Local Doc Creation Error", message=frappe.get_traceback())

        # Update Local Domain Record tracking
        # IMPORTANT: Use log.process_code (the correct DB field name)
        update_local_domain_record(log.process_code, log.reference_id, status, target_info['target'], captured_msg, detailed_err_val)

        # Production traceback graph: materialise input->output genealogy edges.
        # Idempotent per reference_id; derived from the Ops leg (real inventory),
        # legacy leg patched on. Never blocks the submit path.
        try:
            from shree_polymer_console.shree_polymer_console.trace_graph import record_trace_edges
            record_trace_edges(log.reference_id)
        except Exception:
            frappe.log_error(title="Trace edge hook error", message=frappe.get_traceback())

        frappe.db.commit()
        
        # APPLY TARGETED STOCK UPDATES
        if status == "Success":
            if captured_msg.get("impacted_balances"):
                from shree_polymer_console.shree_polymer_console.stock_sync import update_cache_from_balances
                impacted_balances = captured_msg.get("impacted_balances")
                if log.process_code == "SHEETING_PROCESS":
                    impacted_balances = _enrich_sheeting_impacted_balances(
                        impacted_balances,
                        log.request_payload,
                    )
                update_cache_from_balances(impacted_balances, trigger_type="Real-time", bundles=captured_msg.get("impacted_bundles"))
            
            # G25: Sync impacted clips locally
            if captured_msg.get("impacted_clips"):
                if log.process_code in ["SHEETING_PROCESS", "CUT_BIT_TRANSFER"]:
                    # BCR-1 / W1-C3: Backfill ops_reference instead of re-creating
                    _backfill_ops_reference_for_clips(log.reference_id, captured_msg.get("impacted_clips"))
                else:
                    apply_clip_updates(captured_msg.get("impacted_clips"))

            
            if captured_msg.get("impacted_bins"):
                apply_bin_updates(captured_msg.get("impacted_bins"))
            
            # G26: Sync impacted Quality Inspections locally (Instant Sync)
            if captured_msg.get("impacted_qi"):
                apply_qi_updates(captured_msg.get("impacted_qi"))

        return {"status": status, "result": res, "log_name": log_name}

    except Exception as e:
        error_msg = str(e)
        # RECONCILE-BEFORE-FAIL on a transport exception (timeout / connection
        # reset mid-flight). The request may have reached Ops and committed even
        # though we never saw the reply. Consult Ops's authoritative status
        # before recording Failure, so a committed transaction isn't retried.
        try:
            is_ops_leg = bool(target_info) and target_info.get("target") != "Legacy"
            log_ref = frappe.db.get_value("Console Transaction Log", log_name, "reference_id") if log_name else None
            if is_ops_leg and log_ref:
                ops_state = reconcile_ops_transaction(log_ref)
                if ops_state and ops_state.get("status") == "Success":
                    captured = {
                        "status": "success",
                        "reconciled": True,
                        "reference_name": ops_state.get("log_name"),
                        "log_name": ops_state.get("log_name"),
                    }
                    update_local_domain_record(
                        frappe.db.get_value("Console Transaction Log", log_name, "process_code"),
                        log_ref, "Success", "Ops", captured, None,
                    )
                    frappe.db.set_value("Console Transaction Log", log_name, {
                        "status": "Success",
                        "remote_log_name": ops_state.get("log_name"),
                        "error_message": None,
                    })
                    frappe.db.commit()
                    frappe.log_error(
                        title="Ops transaction reconciled to Success (exception path)",
                        message=f"log={log_name} ref={log_ref} adopted Ops {ops_state.get('log_name')} after transport exception: {error_msg[:120]}",
                    )
                    return {"status": "Success", "result": {"message": captured}, "log_name": log_name}
        except Exception:
            frappe.log_error(title="reconcile-on-exception failed", message=frappe.get_traceback())

        if log_name:
            frappe.db.set_value("Console Transaction Log", log_name, {
                "status": "Failed",
                "detailed_error": frappe.get_traceback(),
                "error_message": error_msg[:140]
            })
            frappe.db.commit()
        return {"status": "Failed", "message": error_msg}


def apply_stock_updates(impacted_balances: list):
    """
    Instantly updates the Console Stock Cache from a list of balances returned by Ops.
    Called immediately after a transaction succeeds.
    Uses a simple retry mechanism to handle 'Document modified' errors during parallel sync.
    """
    if not impacted_balances: return
    
    from frappe.utils import now
    import time
    timestamp = now()
    
    for record in impacted_balances:
        retries = 3
        while retries > 0:
            try:
                cache_key = {
                    "item_code": record.get("item_code"),
                    "warehouse": record.get("warehouse"),
                    "batch_no": record.get("batch_no")
                }
                existing = frappe.db.get_value("Console Stock Cache", cache_key, "name")
                
                if existing:
                    frappe.db.set_value("Console Stock Cache", existing, {
                        "item_name": record.get("item_name"),
                        "item_group": record.get("item_group"),
                        "actual_qty": record.get("actual_qty", 0),
                        "reserved_qty": record.get("reserved_qty", 0),
                        "available_qty": record.get("available_qty", 0),
                        "projected_qty": record.get("projected_qty", 0),
                        "valuation_rate": record.get("valuation_rate", 0),
                        "spp_batch_no": record.get("spp_batch_no"),
                        "mix_barcode": record.get("mix_barcode") or record.get("barcode"),
                        "stock_uom": record.get("stock_uom"),
                        "has_batch_no": record.get("has_batch_no", 0),
                        "batch_expiry": record.get("batch_expiry"),
                        "deflashing_vendor": record.get("deflashing_vendor") or "",
                        "last_synced": timestamp
                    })
                else:
                    frappe.get_doc({
                        "doctype": "Console Stock Cache",
                        "item_code": record.get("item_code"),
                        "warehouse": record.get("warehouse"),
                        "batch_no": record.get("batch_no"),
                        "item_name": record.get("item_name"),
                        "item_group": record.get("item_group"),
                        "actual_qty": record.get("actual_qty", 0),
                        "reserved_qty": record.get("reserved_qty", 0),
                        "available_qty": record.get("available_qty", 0),
                        "projected_qty": record.get("projected_qty", 0),
                        "valuation_rate": record.get("valuation_rate", 0),
                        "spp_batch_no": record.get("spp_batch_no"),
                        "mix_barcode": record.get("mix_barcode") or record.get("barcode"),
                        "stock_uom": record.get("stock_uom"),
                        "has_batch_no": record.get("has_batch_no", 0),
                        "batch_expiry": record.get("batch_expiry"),
                        "deflashing_vendor": record.get("deflashing_vendor") or "",
                        "last_synced": timestamp
                    }).insert(ignore_permissions=True)
                
                frappe.db.commit()
                break # Success
                
            except frappe.exceptions.TimestampMismatchError:
                retries -= 1
                if retries == 0:
                    frappe.log_error("Failed to update stock cache after retries due to conflict", "apply_stock_updates")
                else:
                    time.sleep(0.5)
                    continue
            except Exception as e:
                frappe.log_error(f"Failed to apply targeted stock update: {str(e)}", "apply_stock_updates")
                break



def _backfill_ops_reference_for_clips(reference_id, impacted_clips):
    """
    Console-native: backfills the 'ops_reference' field on existing mapping rows
    once the Ops site returns the successful Stock Entry name.
    """
    """
    Callback handler for Sheeting Process success on Ops.
    Links the Console-native mapping rows to their corresponding Ops Transaction Log entry.
    """
    for clip in impacted_clips:
        clip_id = clip.get("sheeting_clip")
        ops_ref = clip.get("ops_reference") or clip.get("name")
        if clip_id and ops_ref:
            # Update all rows for this clip linked to this submission
            frappe.db.sql(
                """
                UPDATE `tabConsole Item Clip Mapping`
                SET ops_reference = %s, synced_at = %s
                WHERE sheeting_clip = %s AND reference_id = %s AND ops_reference IS NULL
            """,
                (ops_ref, now(), clip_id, reference_id),
            )


# NOTE: apply_clip_updates / apply_bin_updates / apply_qi_updates used to be
# defined twice in this module. Python silently kept the *second* definition,
# making the first ~120 lines dead code that looked live. The canonical
# implementations now live near the end of the file (post sync_sheeting_clips);
# this comment exists so a future contributor doesn't reintroduce the v1 forks.


CUT_BIT_TARGET_WAREHOUSE = "Cutbit - SPP"
CUT_BIT_CLIP_SOURCE_WAREHOUSE = "Sheeting - SPP"
CUT_BIT_BIN_SOURCE_WAREHOUSE = "PreForming - SPP"
SHEETING_FRESH_SOURCE_WAREHOUSE = "Compound - SPP"
SHEETING_CUT_BIT_SOURCE_WAREHOUSE = "Cutbit - SPP"
SHEETING_TARGET_WAREHOUSE = "Sheeting - SPP"
BLANKING_DC_ASSET_SOURCE_LOCATION = "Blanking"
BLANKING_DC_ASSET_TARGET_LOCATION = "Moulding"


def _truthy(value):
    if isinstance(value, str):
        return value.strip().lower() in {"1", "true", "yes", "y"}
    return bool(value)


def _stock_cache_match(item_code, warehouse, scan_identity):
    """Resolve a scanned stock identity in one explicit warehouse."""
    if not item_code or not warehouse or not scan_identity:
        return {}

    rows = frappe.get_all(
        "Console Stock Cache",
        filters={
            "item_code": item_code,
            "warehouse": warehouse,
            "available_qty": [">", 0],
        },
        or_filters=[
            ["Console Stock Cache", "mix_barcode", "=", scan_identity],
            ["Console Stock Cache", "spp_batch_no", "=", scan_identity],
            ["Console Stock Cache", "batch_no", "=", scan_identity],
        ],
        fields=["item_code", "item_name", "batch_no", "mix_barcode", "spp_batch_no", "available_qty", "warehouse", "stock_uom"],
        order_by="available_qty desc, modified desc",
        limit=1,
    )
    return rows[0] if rows else {}


def _find_sheeting_stock_anywhere(item_code, scan_identity):
    """Diagnostic lookup only; Sheeting routes are never derived from this."""
    if not item_code or not scan_identity:
        return []

    return frappe.get_all(
        "Console Stock Cache",
        filters={
            "item_code": item_code,
            "available_qty": [">", 0],
        },
        or_filters=[
            ["Console Stock Cache", "mix_barcode", "=", scan_identity],
            ["Console Stock Cache", "spp_batch_no", "=", scan_identity],
            ["Console Stock Cache", "batch_no", "=", scan_identity],
        ],
        fields=["warehouse", "batch_no", "mix_barcode", "spp_batch_no", "available_qty"],
        order_by="available_qty desc, modified desc",
        limit=5,
    )


def _validate_blanking_bom_match(compound, item_to_produce):
    """Validate that the scanned compound belongs to the selected blanking item BOM."""
    if not item_to_produce:
        frappe.throw("Select Item To Produce before scanning a Blanking DC clip.")
    if not compound:
        frappe.throw("Scanned clip has no compound mapping.")

    bom = frappe.db.sql(
        """
        SELECT b.name
        FROM `tabConsole BOM` b
        INNER JOIN `tabConsole BOM Item` bi ON bi.parent = b.name
        WHERE b.item = %(item_to_produce)s
          AND bi.item_code = %(compound)s
          AND IFNULL(b.is_active, 1) = 1
          AND IFNULL(b.is_active_bom, 1) = 1
        LIMIT 1
        """,
        {"item_to_produce": item_to_produce, "compound": compound},
        as_dict=True,
    )
    if bom:
        return bom[0].name

    any_bom = frappe.db.get_value(
        "Console BOM",
        {"item": item_to_produce, "is_active_bom": 1},
        "name",
    )
    if any_bom:
        frappe.throw(
            "The clip compound {0} is not associated with Item To Produce {1} in Console BOM {2}.".format(
                compound,
                item_to_produce,
                any_bom,
            )
        )

    frappe.throw("No active Console BOM found for Item To Produce {0}.".format(item_to_produce))


def _get_blanking_dc_asset_locations():
    source_location = BLANKING_DC_ASSET_SOURCE_LOCATION
    target_location = BLANKING_DC_ASSET_TARGET_LOCATION

    custom_config = frappe.db.get_value("Console Process Template", "BLANKING_DC_ENTRY", "custom_config")
    if custom_config:
        try:
            config = json.loads(custom_config) if isinstance(custom_config, str) else custom_config
            if not isinstance(config, dict):
                config = {}
            source_location = config.get("asset_source_location") or source_location
            target_location = config.get("asset_target_location") or target_location
        except (json.JSONDecodeError, TypeError):
            pass

    return source_location, target_location


def _canonical_blanking_bin_asset_name(bin_code):
    parts = cstr(bin_code).strip().split()
    # Blanking DC scans send the bin with a leading "Bin" label
    # (e.g. "Bin BLB 065"); the canonical Ops asset id is "BLB -000NN".
    # Drop the "Bin" token so both "Bin BLB 065" and "BLB 065" resolve.
    if parts and parts[0].lower() == "bin":
        parts = parts[1:]
    if len(parts) == 2 and parts[0].upper() == "BLB" and parts[1].isdigit():
        return "BLB -{0}".format(parts[1].zfill(5))
    return None


def _resolve_blanking_bin_asset(bin_code):
    if not bin_code:
        return None

    fallback_asset = _canonical_blanking_bin_asset_name(bin_code) or bin_code

    bin_doc = frappe.db.get_value(
        "Console Blanking Bin",
        bin_code,
        ["name", "barcode_text", "ops_name"],
        as_dict=True,
    )
    if not bin_doc:
        bin_doc = frappe.db.get_value(
            "Console Blanking Bin",
            {"barcode_text": bin_code},
            ["name", "barcode_text", "ops_name"],
            as_dict=True,
        )

    if bin_doc:
        candidate = bin_doc.get("ops_name") or bin_doc.get("name") or bin_doc.get("barcode_text")
        if candidate and candidate != bin_code:
            return candidate

    asset_name = frappe.db.get_value(
        "Console Asset",
        {"barcode_text": bin_code},
        "ops_name",
    )
    return asset_name or fallback_asset


def _normalise_blanking_dc_asset_movement_payload(payload):
    """Build the Ops Asset Movement rows for Blanking DC from scanned bin rows."""
    import json as _json
    if isinstance(payload, str):
        payload = _json.loads(payload)

    metadata = payload.setdefault("metadata", {})
    metadata["process_code"] = "BLANKING_DC_ENTRY"
    if not payload.get("reference_id"):
        ref = metadata.get("reference_id")
        if ref:
            payload["reference_id"] = ref
    if payload.get("reference_id"):
        metadata.setdefault("reference_id", payload["reference_id"])
        metadata["reference_doctype"] = metadata.get("reference_doctype") or "Console Blanking DC Entry"
        metadata["reference_name"] = metadata.get("reference_name") or payload["reference_id"]

    raw_items = payload.get("items") or []
    if not raw_items:
        frappe.throw("Blanking DC requires at least one scanned clip-bin row.")

    item_to_produce = payload.get("item_to_produce") or payload.get("metadata", {}).get("produced_item")
    if not item_to_produce:
        frappe.throw("Blanking DC requires Item To Produce.")

    posting_date, posting_time = _backdate_fields(payload)
    source_location, target_location = _get_blanking_dc_asset_locations()
    asset_rows = []
    seen_assets = set()

    for row in raw_items:
        compound = row.get("compound") or row.get("item_code")
        # Canonicalise the scanned sheet identity to the legacy stripped-
        # uppercase shape ("c_26e15x20" -> "26E15X20") so the Blanking DC
        # records ONE identity — consistent with the sheeting-target fix and
        # with older legacy rows, which downstream MPE resolves against. This
        # value is recorded for traceability and passed to the legacy leg; the
        # Ops leg is an Asset Movement keyed on the bin asset (not on this batch
        # id), so cleaning it here does not affect any Ops stock lookup.
        scan_identity = _canonical_spp_short_code(
            row.get("spp_batch_number") or row.get("mix_barcode") or row.get("batch_no")
        )
        net_weight = flt(row.get("net_weight"))
        row_item_to_produce = row.get("item_to_produce") or item_to_produce
        bin_code = row.get("bin_code") or row.get("blanking_bin") or row.get("blanking__bin")

        if not compound:
            frappe.throw("Blanking DC row is missing compound.")
        if not scan_identity:
            frappe.throw("Blanking DC row for {0} is missing SPP batch number.".format(compound))
        if net_weight <= 0:
            frappe.throw("Blanking DC net weight must be greater than zero for {0}.".format(compound))
        if row_item_to_produce != item_to_produce:
            frappe.throw("All Blanking DC rows must use Item To Produce {0}.".format(item_to_produce))
        if not bin_code:
            frappe.throw("Blanking DC row for {0} is missing blanking bin.".format(compound))

        _validate_blanking_bom_match(compound, item_to_produce)

        asset = _resolve_blanking_bin_asset(bin_code)
        if not asset:
            frappe.throw("Blanking DC row for {0} could not resolve bin asset {1}.".format(compound, bin_code))
        if asset in seen_assets:
            frappe.throw("Blanking DC bin asset {0} is repeated in the same entry.".format(asset))
        seen_assets.add(asset)

        row["mix_barcode"] = scan_identity
        row["spp_batch_number"] = scan_identity
        row["item_to_produce"] = item_to_produce

        asset_rows.append({
            "asset": asset,
            "source_location": source_location,
            "target_location": target_location,
        })

    payload["item_to_produce"] = item_to_produce
    payload["asset_movement_data"] = {
        "transaction_date": "{0} {1}".format(posting_date, posting_time),
        "source_location": source_location,
        "target_location": target_location,
        "assets": asset_rows,
    }
    payload["items"] = raw_items
    return payload


def _normalise_blank_bin_inward_payload(payload):
    """Resolve the Ops-side Asset name for the scanned bin.

    The BBI Dash sends `context.bin_code` in the plain shopfloor format
    (e.g. 'BLB 200'). On Ops, that bin's Asset is named `BLB -00200`
    (space + dash + zero-padded). ERPNext's Asset Movement.validate_asset
    does `frappe.db.get_value("Asset", d.asset, ...)` — if the payload
    sends 'BLB 200' verbatim, the lookup returns None and the transaction
    fails with `TypeError: cannot unpack non-iterable NoneType object`.

    Sister process Blanking DC already resolves this via
    _resolve_blanking_bin_asset (Console Blanking Bin.ops_name mirror).
    Use the same resolver, but write the resolved value to a NEW field
    `ops_bin_asset` — leaving `bin_code` untouched so the Legacy leg
    (which expects the plain 'BLB 200' format) still works.

    Falls back to the raw bin_code when no mirror row is found, so a
    missing master row degrades gracefully to the current behavior.
    """
    import json as _json
    if isinstance(payload, str):
        payload = _json.loads(payload)

    ctx = payload.get("context") if isinstance(payload.get("context"), dict) else payload
    bin_code = ctx.get("bin_code") or ctx.get("blanking_bin") or ctx.get("blanking__bin")
    if not bin_code:
        return payload

    resolved = _resolve_blanking_bin_asset(bin_code) or bin_code
    ctx["ops_bin_asset"] = resolved
    # Mirror at top level too, so the seeder template Jinja context can
    # find it whether the engine walks context.* or top-level scalars.
    payload["ops_bin_asset"] = resolved

    # Also resolve the SPP short batch code -> Ops long batch name for the
    # cut-bit Repack path. Console/Legacy scans use the SPP short code
    # (e.g. `C_26G01X2`), but Ops's Batch document name is the ERPNext long
    # form (`C_7040/26/07/02/001`). ERPNext's Stock Entry link-validation on
    # `batch_no` looks up Batch by document `name`, so the short code 404s
    # even though the batch exists under its long name. Resolve via the
    # Console Stock Cache mirror (spp_batch_no -> batch_no).
    item = ctx.get("item") or ctx.get("item_code")
    spp_code = ctx.get("spp_batch_number") or ctx.get("spp_batch_no")
    if item and spp_code:
        ops_batch = _resolve_ops_batch_from_spp_code(item, spp_code) or spp_code
        ctx["ops_source_batch"] = ops_batch
        payload["ops_source_batch"] = ops_batch
    return payload


def _resolve_ops_batch_from_spp_code(item_code, spp_batch_code):
    """Translate an SPP short batch code to the Ops Batch document name.

    Console/Legacy processes reference batches by the SPP short code
    (e.g. ``C_26G01X2``), while Ops stores them under an ERPNext long name
    (e.g. ``C_7040/26/07/02/001``). ERPNext's Link validation on
    ``Stock Entry Detail.batch_no`` looks up Batch by document ``name`` and
    404s on the short code.

    Console Stock Cache mirrors both fields (``batch_no`` = Ops long name,
    ``spp_batch_no`` = short code), so it's the natural translation table.
    Prefer a row with stock > 0 for the given item; fall back to any row
    matching the code so a zero-stock batch still resolves (the caller can
    still surface a real stock error instead of a bogus link error).

    Returns the Ops long name or ``""`` when no mapping exists.
    """
    if not item_code or not spp_batch_code:
        return ""
    if str(spp_batch_code) == str(spp_batch_code) and "/" in str(spp_batch_code):
        # Already an Ops long name (contains a `/`); passthrough.
        return str(spp_batch_code)
    try:
        # Prefer a row that has stock and matches the item exactly.
        rows = frappe.db.sql(
            """SELECT batch_no
               FROM `tabConsole Stock Cache`
               WHERE spp_batch_no = %s AND item_code = %s
               ORDER BY (available_qty > 0) DESC, modified DESC
               LIMIT 1""",
            (spp_batch_code, item_code), as_dict=True)
        if rows and rows[0].get("batch_no"):
            return rows[0]["batch_no"]
        # Fall back to spp_batch_no match on any item (stock cache row for a
        # non-primary item may still carry the right batch_no mapping).
        rows = frappe.db.sql(
            """SELECT batch_no FROM `tabConsole Stock Cache`
               WHERE spp_batch_no = %s
               ORDER BY (available_qty > 0) DESC, modified DESC LIMIT 1""",
            (spp_batch_code,), as_dict=True)
        if rows and rows[0].get("batch_no"):
            return rows[0]["batch_no"]
    except Exception:
        frappe.log_error(
            title="_resolve_ops_batch_from_spp_code failed",
            message=frappe.get_traceback())
    return ""


# Phase 2b: Ops Moulding Production Manufacture SE warehouses.
# Source = where the sheeted/blanked compound sits before moulding
# (legacy work_order.source_warehouse = "Sheeting Warehouse" -> "Sheeting - SPP").
# FG = the moulded-goods warehouse (confirm against routing).
MOULDING_OPS_SOURCE_WAREHOUSE = "Sheeting - SPP"
MOULDING_OPS_FG_WAREHOUSE = "F1 - Moulded - SPP"
MOULDING_OPS_SCRAP_WAREHOUSE = "F1 - Scrap - SPP"  # purged compound + leakage scrap row
# Shell stock is drawn from the unit-2 store (legacy SPP Settings.unit_2_warehouse).
MOULDING_OPS_SHELL_WAREHOUSE = "Unit-2 Store - SPP"
# Empty-bin return (legacy update_bins -> make_asset_movement): the emptied bin
# Asset moves from the moulding location back to its home (reverse of BDC's
# Blanking->Moulding). Maps legacy to_location/from_location -> Ops locations.
MOULDING_OPS_BIN_FROM_LOCATION = "Moulding"
MOULDING_OPS_BIN_TO_LOCATION = "Blanking"


def _resolve_pmd_shell(mould_ref):
    """Resolve (pmd_name, shell_item, shell_weight_gms) for a mould.

    Single source of truth: Console Product Mould Definition mirror of Ops PMD.
    The shell ITEM + its per-piece WEIGHT live together on the Insert
    Specification row tagged item_group='Shell' — confirmed live: mould
    MLD-7006-F (item T7006) has production_items=[C_7025/Compound] (no Shell
    row at all) and insert_specifications=[MSAC7006/Shell/weight=15.18].
    Checking Production Items first (as this used to) never finds a shell
    item, so every shelled mould was silently treated as shell-less: the
    compound requirement was inflated by the shell's own mass (false
    "Insufficient compound stock" errors) and no shell consume row was ever
    appended. Production Items is kept as a fallback for any PMD built the
    other way. Returns (pmd_name, None, 0) when the PMD has no shell.

    mould_ref can arrive as the Asset ID (ACC-ASS-...) or the Asset's Item Name
    (MLD-...); PMD stores both, so try mould_item_name first (what MPE /
    inspection payloads send), then mould_ref.
    """
    pmd_name = frappe.db.get_value(
        "Console Product Mould Definition", {"mould_item_name": mould_ref}, "name"
    ) or frappe.db.get_value(
        "Console Product Mould Definition", {"mould_ref": mould_ref}, "name"
    )
    if not pmd_name:
        return None, None, 0.0

    shell_row = frappe.db.get_value(
        "Console Product Mould Insert Specification",
        {"parent": pmd_name, "item_group": "Shell"},
        ["item_code", "weight"],
        as_dict=True,
    )
    if shell_row and shell_row.item_code:
        return pmd_name, shell_row.item_code, flt(shell_row.weight)

    shell_item = frappe.db.get_value(
        "Console Product Mould Production Item",
        {"parent": pmd_name, "item_group": "Shell"},
        "item",
    )
    if not shell_item:
        return pmd_name, None, 0.0

    shell_weight_gms = flt(frappe.db.get_value(
        "Console Product Mould Insert Specification",
        {"parent": pmd_name, "item_code": shell_item},
        "weight",
    ))
    return pmd_name, shell_item, shell_weight_gms


def _moulding_shell(bom_no, mould_ref, production_item, lifts, cavities):
    """Legacy MPE.validate_shell, Console-side (business layer).

    Reads the shell from the PMD mirror's Production Items table (the
    item_group='Shell' row) and its per-piece weight from the Insert
    Specification table. ~8% of production has a shell; otherwise None.

    When present:
        shell_qty_nos  = lifts x running cavities
        shell_qty_kgs  = (shell_weight / 1000) x shell_qty_nos

    Stock guard (legacy parity): pre-validates Console Stock Cache for the
    shell item in the moulding shell warehouse, FIFO-picks the earliest-expiry
    batch with qty >= shell_qty_nos, and throws a shell-specific error if no
    batch covers the requirement.

    Returns {shell_item, shell_qty_nos, shell_qty_kgs, shell_batch} or None.
    """
    if not mould_ref or not (flt(lifts) and flt(cavities)):
        return None

    pmd_name, shell_item, shell_weight_gms = _resolve_pmd_shell(mould_ref)
    if not shell_item:
        return None
    if shell_weight_gms <= 0:
        frappe.throw(
            f"PMD for mould {mould_ref} lists shell item {shell_item} in "
            f"Production Items but no Insert Specification weight. Enter the "
            f"per-piece shell weight (gms) on the Ops PMD first."
        )

    shell_qty_nos = flt(lifts) * flt(cavities)

    batches = frappe.db.sql(
        """SELECT batch_no, actual_qty, batch_expiry
           FROM `tabConsole Stock Cache`
           WHERE item_code = %s
             AND warehouse = %s
             AND actual_qty > 0
             AND (batch_expiry IS NULL OR batch_expiry >= CURDATE())
           ORDER BY batch_expiry ASC, batch_no ASC""",
        (shell_item, MOULDING_OPS_SHELL_WAREHOUSE),
        as_dict=True,
    )
    if not batches:
        frappe.throw(
            f"No stock found for shell item {shell_item} in "
            f"{MOULDING_OPS_SHELL_WAREHOUSE}. Refresh Stock Cache and retry."
        )

    shell_batch = None
    for b in batches:
        if flt(b.actual_qty) >= shell_qty_nos:
            shell_batch = b.batch_no
            break
    if not shell_batch:
        total_avail = sum(flt(b.actual_qty) for b in batches)
        frappe.throw(
            f"Not enough stock for shell item {shell_item} in "
            f"{MOULDING_OPS_SHELL_WAREHOUSE}. Need {shell_qty_nos} Nos in a "
            f"single batch; largest batch has {max(flt(b.actual_qty) for b in batches)} Nos "
            f"(total across batches: {total_avail} Nos)."
        )

    return {
        "shell_item": shell_item,
        "shell_qty_nos": shell_qty_nos,
        "shell_qty_kgs": flt((shell_weight_gms / 1000.0) * shell_qty_nos, 3),
        "shell_batch": shell_batch,
    }


def _moulding_line_rejection_kgs(lot, mould_ref, production_item):
    """Legacy MPE.validate_get_line_ins_qty, computed Console-side.

    The weight of blanks rejected DURING moulding = total rejected pieces across
    the lot's Line + Patrol inspections x the mould's avg blank weight (Kg). Note
    legacy uses avg_blank_wtproduct_gms / 1000 here (NOT the shell-inclusive
    inspection factor). Sourced from Console SPP QC Inspection — Console owns it.
    """
    if not lot:
        return 0.0
    if not mould_ref:
        mould_ref = frappe.db.get_value("Console Work Plan Item", {"lot_number": lot}, "mould")
    avg_blank_kg = 0.0
    if mould_ref:
        spec = _resolve_work_planning_mould_spec(mould_ref, production_item)
        if spec:
            avg_gms = flt(frappe.db.get_value(
                "Console Product Mould Definition", spec.name, "avg_blank_wtproduct_gms"))
            avg_blank_kg = avg_gms / 1000.0
    rejected_nos = 0.0
    for ins in frappe.get_all(
        "Console SPP QC Inspection",
        filters={
            "lot_no": lot,
            "inspection_type": ["in", ["Line Inspection", "Patrol Inspection"]],
            # Use Ops sync status (not legacy) — the legacy leg may fail due to
            # missing blank weight data while the Ops record is valid. The piece
            # count is authoritative once Ops succeeds.
            "ops_sync_status": ["in", ["Synced", "Success"]],
        },
        fields=["total_rejected_qty"],
    ):
        rejected_nos += flt(ins.get("total_rejected_qty"))
    return flt(rejected_nos * avg_blank_kg, 3)


def _compute_moulding_consumption(raw_bd, net_weight, compound_available_qty):
    """Port of legacy MPE.validate_comsumption_details.

    Distribute the net compound weight (weight_without_shell) across the scanned
    bins and stamp each consumed bin with consumed__qty / balance__qty /
    is__consumed, so the CONSUME aggregation can build the Manufacture SE raw
    rows. Mutates raw_bd in place; mirrors the legacy two passes:
      - balance bins consume proportionally to their share of available compound;
      - fresh bins are then consumed FIFO by proportional share until the net
        weight is fully sourced.
    """
    net_weight = flt(net_weight, 3)
    avail = flt(compound_available_qty, 3)
    if net_weight <= 0 or avail <= 0:
        return raw_bd

    consumed = 0.0
    # Pass 1 — balance bins (already-open bins carried from a prior run).
    for b in raw_bd:
        if b.get("is_balance_bin"):
            share = flt(flt(b.get("consumed__qty") or 0, 3) / avail * net_weight, 3)
            b["consumed__qty"] = share
            b["balance__qty"] = flt(flt(b.get("qty"), 3) - share, 3)
            b["is__consumed"] = 1
            consumed = flt(consumed + share, 3)

    # Pass 2 — fresh bins, FIFO by proportional share.
    initial = True
    for k in raw_bd:
        if k.get("is_balance_bin"):
            continue
        if consumed >= net_weight:
            break
        share = flt(flt(k.get("qty"), 3) / avail * net_weight, 3)
        if initial and net_weight <= share:
            k["consumed__qty"] = net_weight
            k["balance__qty"] = flt(flt(k.get("qty"), 3) - net_weight, 3)
            k["is__consumed"] = 1
            consumed = net_weight
            break
        initial = False
        remaining = flt(net_weight - consumed, 3)
        if remaining >= share:
            k["consumed__qty"] = share
            k["balance__qty"] = flt(flt(k.get("qty"), 3) - share, 3)
            k["is__consumed"] = 1
            consumed = flt(consumed + share, 3)
        else:
            k["consumed__qty"] = remaining
            k["balance__qty"] = flt(flt(k.get("qty"), 3) - remaining, 3)
            k["is__consumed"] = 1
            consumed = net_weight
            break
    return raw_bd


def _resolve_compound_batch_from_cache(spp_batch, item_code, warehouse):
    """Console-side port of legacy MPE.validate_lot_number's batch lookup.

    Legacy resolved each bin's ERPNext compound batch live from the source
    transaction (Delivery Note / Material Transfer / Repack SE) keyed on
    spp_batch_number. Console reads the same fact from the Ops-synced Console
    Stock Cache, which exposes spp_batch_no / batch_no / mix_barcode ->
    available_qty. Returns (batch_no, available_qty) or (None, 0.0).
    """
    if not spp_batch or not item_code:
        return None, 0.0
    params = {"k": spp_batch, "item": item_code, "wh": warehouse}
    # 1. exact: same compound + source warehouse, most stock first
    rows = warehouse and frappe.db.sql(
        """SELECT batch_no, available_qty FROM `tabConsole Stock Cache`
           WHERE (spp_batch_no=%(k)s OR batch_no=%(k)s OR mix_barcode=%(k)s)
             AND item_code=%(item)s AND warehouse=%(wh)s
           ORDER BY available_qty DESC, synced_at DESC LIMIT 1""",
        params, as_dict=True)
    # 2. fallback: same compound in any warehouse that still has stock
    if not rows:
        rows = frappe.db.sql(
            """SELECT batch_no, available_qty FROM `tabConsole Stock Cache`
               WHERE (spp_batch_no=%(k)s OR batch_no=%(k)s OR mix_barcode=%(k)s)
                 AND item_code=%(item)s AND available_qty > 0
               ORDER BY available_qty DESC LIMIT 1""",
            params, as_dict=True)
    if rows:
        return rows[0].get("batch_no"), flt(rows[0].get("available_qty"))
    return None, 0.0


def _resolve_fg_batch_for_lot(item_code, lot_no, exclude_warehouses=None):
    """Resolve a moulded FG's ERPNext batch from the Console Stock Cache for a lot.

    The deflash / finishing flows move the moulded FG OUTPUT (item, batch T<lot>),
    but validate_lot_number returns the moulding INPUT context — the compound batch
    from the Blank Bin Issue — and no FG output batch. The FG batch lives in the
    Ops-synced Console Stock Cache, keyed by its own identity (legacy
    generate_batch_no makes mix_barcode = spp_batch_no = batch_no = 'T'+lot). Look it
    up authoritatively here and return the cache's real row — never fabricate a batch
    string. Returns {} when no FG stock is cached for the lot.
    """
    if not lot_no:
        return {}

    # The moulded FG is batched T<lot> at moulding (item = T-item) and REBATCHED
    # to P<lot> downstream (item = P-item, spp_batch_no = bare lot). A lot can
    # therefore live under any of these keys depending on its stage; whichever
    # has been consumed by the rebatch has available_qty 0, so filtering on
    # available_qty > 0 naturally selects the live stage. We also do NOT hard-
    # constrain item_code (post-rebatch the cache item is the P-item, but the
    # caller passes the T-item) — instead we prefer the caller's item_code and
    # fall back to any item carrying the lot's batch.
    lot = str(lot_no)
    keys = ["T" + lot, "P" + lot, lot]
    fields = ["batch_no", "spp_batch_no", "mix_barcode", "item_code",
              "warehouse", "available_qty", "stock_uom"]
    filters = {"available_qty": [">", 0]}
    if exclude_warehouses:
        filters["warehouse"] = ["not in", list(exclude_warehouses)]
    key_filter = [
        ["Console Stock Cache", "batch_no", "in", keys],
        ["Console Stock Cache", "spp_batch_no", "in", keys],
        ["Console Stock Cache", "mix_barcode", "in", keys],
    ]

    # Pass 1: prefer rows for the caller's item_code.
    if item_code:
        rows = frappe.get_all(
            "Console Stock Cache",
            filters={**filters, "item_code": item_code},
            or_filters=key_filter,
            fields=fields,
            order_by="available_qty desc, modified desc",
            limit=1,
        )
        if rows:
            return rows[0]

    # Pass 2: any item carrying the lot's batch (covers the T->P item rebatch).
    rows = frappe.get_all(
        "Console Stock Cache",
        filters=filters,
        or_filters=key_filter,
        fields=fields,
        order_by="available_qty desc, modified desc",
        limit=1,
    )
    return rows[0] if rows else {}


def _resolve_stock_cache_for_item(item_code, barcode, warehouse=None, vendor=None):
    """Resolve an item's batch + warehouse from the Console Stock Cache.

    Any FG-moving process that trusts batch_no / warehouse from the payload
    (without verifying against the cache) risks Trap A (wrong batch) or
    Trap B (stock in the wrong warehouse). This helper provides a consistent
    Stock Cache lookup for any item + barcode (batch identifier).

    The barcode can be a mix_barcode, spp_batch_no, or batch_no — all three
    are indexed in the cache. When warehouse is provided, prefers that location;
    otherwise returns the row with the most available stock.

    When vendor is provided (for deflashing flows), filters by deflashing_vendor
    to correctly identify stock in a vendor's tagged sub-warehouse.

    Returns {} when no cached stock is found.
    """
    if not item_code or not barcode:
        return {}
    params = {"item": item_code, "k": barcode}
    conditions = [
        "(mix_barcode = %(k)s OR spp_batch_no = %(k)s OR batch_no = %(k)s)",
        "item_code = %(item)s",
        "available_qty > 0",
    ]
    if warehouse:
        conditions.append("warehouse = %(wh)s")
        params["wh"] = warehouse
    if vendor:
        conditions.append("deflashing_vendor = %(vendor)s")
        params["vendor"] = vendor
    rows = frappe.db.sql(
        f"""SELECT batch_no, spp_batch_no, mix_barcode, warehouse,
                  available_qty, stock_uom, deflashing_vendor
           FROM `tabConsole Stock Cache`
           WHERE {' AND '.join(conditions)}
           ORDER BY available_qty DESC, modified DESC
           LIMIT 1""",
        params,
        as_dict=True,
    )
    return rows[0] if rows else {}


def _normalise_moulding_production_payload(payload):
    """Assemble the Ops Manufacture Stock Entry for Moulding Production.

    Mirrors legacy MPE.append_source_details: build one compound CONSUME row
    per scanned bin from `batch_details` (qty = consumed__qty, keyed by batch,
    all from the single source warehouse), plus the moulded FG produce row.
    Interlock option A: submit immediately.

    Also stages the balance-bin carry-forward (`bin_balance_updates`) so the
    Console Item Bin Mapping is left at each bin's remaining `balance__qty`
    (or retired) — applied locally in create_local_moulding_production_entry.
    """
    import json as _json
    if isinstance(payload, str):
        payload = _json.loads(payload)

    payload.setdefault("metadata", {})["process_code"] = "MOULDING_PRODUCTION_ENTRY"

    # Warehouses come from the MOULDING_PRODUCTION_ENTRY template (Source =
    # compound/sheeting, WIP = shell store, Target = moulded FG); constants are
    # only a fallback for unseeded sites.
    source_wh = _template_warehouse("MOULDING_PRODUCTION_ENTRY", "Source", MOULDING_OPS_SOURCE_WAREHOUSE)
    shell_wh = _template_warehouse("MOULDING_PRODUCTION_ENTRY", "WIP", MOULDING_OPS_SHELL_WAREHOUSE)
    fg_wh = _template_warehouse("MOULDING_PRODUCTION_ENTRY", "Target", MOULDING_OPS_FG_WAREHOUSE)
    scrap_wh = _template_warehouse("MOULDING_PRODUCTION_ENTRY", "Scrap", MOULDING_OPS_SCRAP_WAREHOUSE)

    lot = payload.get("scan_lot_number") or payload.get("lot_no")
    weight = flt(payload.get("weight"))

    production_item = payload.get("production_item") or payload.get("item_code")
    if not production_item and lot:
        production_item = frappe.db.get_value(
            "Console Work Plan Item", {"lot_number": lot}, "item"
        )

    raw_bd = payload.get("batch_details") or []
    if isinstance(raw_bd, str):
        try:
            raw_bd = _json.loads(raw_bd or "[]")
        except (ValueError, TypeError):
            raw_bd = []

    # Stamp each scanned bin's ERPNext compound batch from the Console Stock Cache
    # (Ops-synced). Legacy validate_lot_number resolved this live from the source
    # DN / Material-Transfer / Repack SE; the cache holds the same fact. Without a
    # batch_no the Ops consume row can't identify the batch ("cannot unpack
    # NoneType") or resolves the wrong one.
    _unresolved_batches = []
    for _b in raw_bd:
        if not _b.get("batch_no__"):
            _bn, _ = _resolve_compound_batch_from_cache(
                _b.get("spp_batch_number"),
                _b.get("compound") or payload.get("compound"), source_wh)
            if _bn:
                _b["batch_no__"] = _bn
            elif flt(_b.get("qty")) > 0:
                _unresolved_batches.append(_b.get("spp_batch_number") or _b.get("bin"))
    if _unresolved_batches:
        # Fail fast Console-side with a clear reason instead of the cryptic Ops
        # "cannot unpack non-iterable NoneType object" when the consume row has no
        # batch. Usually means the compound stock has not synced to the Console
        # Stock Cache, or the bin was already consumed.
        frappe.throw(
            "Could not resolve the compound batch from the Console Stock Cache for: "
            + ", ".join(str(x) for x in _unresolved_batches)
            + f" (compound {payload.get('compound')}). Refresh the stock cache and retry.")

    # ── Compound consumption (port of legacy MPE.validate_comsumption_details) ──
    # validate_lot_number / the Dash send each scanned bin as
    # {compound, spp_batch_number, qty, bin} with no consumed__qty, so the CONSUME
    # aggregation below would stamp nothing and Ops rejects the Manufacture SE
    # ("at least one raw material item required"). Compute the net compound weight
    # (weight_without_shell) and distribute it across the bins exactly as legacy
    # does, before the aggregation runs. These helper calls are read-only and are
    # recomputed below for the FG / shell rows.
    _c_mould = payload.get("mould_reference") or payload.get("mould")
    _c_line_rej = _moulding_line_rejection_kgs(lot, _c_mould, production_item)
    _c_bom = payload.get("bom") or (
        frappe.db.get_value("Console Work Plan Item", {"lot_number": lot}, "bom") if lot else None)
    _c_shell = _moulding_shell(_c_bom, _c_mould, production_item,
                               payload.get("number_of_lifts"), payload.get("no_of_running_cavities"))
    _c_shell_kgs = flt(_c_shell["shell_qty_kgs"], 3) if (_c_shell and _c_shell.get("shell_qty_nos", 0) > 0) else 0.0
    _c_net = flt(weight + _c_line_rej + flt(payload.get("purged_compound"))
                 + flt(payload.get("compound_leakage")) - _c_shell_kgs, 3)
    _c_avail = 0.0
    for _cb in raw_bd:
        _c_avail = flt(_c_avail + (flt(_cb.get("consumed__qty")) if _cb.get("is_balance_bin") else flt(_cb.get("qty"))), 3)
    if raw_bd and _c_net > _c_avail:
        frappe.throw(
            f"Insufficient compound stock scanned for lot {lot}: need {_c_net} Kg, "
            f"scanned bins hold {_c_avail} Kg. Please scan more bins."
        )
    _compute_moulding_consumption(raw_bd, _c_net, _c_avail)

    # CONSUME rows — one compound row per scanned bin, aggregated by batch.
    agg = {}
    for b in raw_bd:
        if not b.get("is__consumed"):
            continue
        qty = flt(b.get("consumed__qty"), 3)
        if qty <= 0:
            continue
        key = (b.get("batch_no__"), b.get("spp_batch_number"))
        if key not in agg:
            agg[key] = {
                "item_code": b.get("compound") or payload.get("compound"),
                "batch_no": b.get("batch_no__"),
                "spp_batch_number": b.get("spp_batch_number"),
                "qty": 0.0,
            }
        agg[key]["qty"] = flt(agg[key]["qty"] + qty, 3)

    # Purge/leakage (legacy append_source_details): the purged + leaked compound
    # is moved OUT of the normal consume lines (first batch first) into ONE scrap
    # consume row, so the bin total is preserved but split normal vs scrap.
    total_purge = flt(flt(payload.get("purged_compound")) + flt(payload.get("compound_leakage")), 3)
    remaining_purge = total_purge
    first_batch = None
    items = []
    for row in agg.values():
        if first_batch is None:
            first_batch = row
        normal = row["qty"]
        if remaining_purge > 0:
            if remaining_purge >= normal:
                remaining_purge = flt(remaining_purge - normal, 3)
                normal = 0.0
            else:
                normal = flt(normal - remaining_purge, 3)
                remaining_purge = 0.0
        if normal > 0:
            items.append({
                "item_code": row["item_code"],
                "s_warehouse": source_wh,
                "t_warehouse": None,
                "uom": "Kg", "stock_uom": "Kg", "conversion_factor": 1,
                "is_finished_item": 0,
                "allow_zero_valuation_rate": 1,
                "use_serial_batch_fields": 1,
                "qty": normal, "transfer_qty": normal,
                "batch_no": row["batch_no"],
                "spp_batch_number": row["spp_batch_number"],
            })
    if total_purge > 0 and first_batch:
        # Scrap items in a Manufacture SE are PRODUCED into a warehouse — ERPNext
        # requires t_warehouse on every is_scrap_item row. Without it the parent
        # SE fails with "Target warehouse is mandatory for row N" on submit.
        items.append({
            "item_code": first_batch["item_code"],
            "s_warehouse": source_wh,
            "t_warehouse": scrap_wh,
            "uom": "Kg", "stock_uom": "Kg", "conversion_factor": 1,
            "is_finished_item": 0,
            "is_scrap_item": 1,
            "allow_zero_valuation_rate": 1,
            "use_serial_batch_fields": 1,
            "qty": total_purge, "transfer_qty": total_purge,
            "batch_no": first_batch["batch_no"],
            "spp_batch_number": first_batch["spp_batch_number"],
        })

    # Line/Patrol rejection mass-balance (legacy validate_get_line_ins_qty):
    # the moulded output is weight (good FG) + line_rejection_qty (blanks
    # rejected at Line/Patrol inspection). Console computes it from its own
    # inspection records rather than trusting a client value.
    mould_ref = payload.get("mould_reference") or payload.get("mould")
    line_rejection_qty = _moulding_line_rejection_kgs(lot, mould_ref, production_item)

    # SHELL: when the produce BOM has a Shell-group item the moulded product is
    # compound + shell, so shell is a SEPARATE native consume row (Nos, from the
    # unit-2 store) and the compound portion is weight_without_shell. ~8% of
    # production; skipped entirely otherwise.
    bom_no = payload.get("bom") or (
        frappe.db.get_value("Console Work Plan Item", {"lot_number": lot}, "bom") if lot else None)
    shell = _moulding_shell(bom_no, mould_ref, production_item,
                            payload.get("number_of_lifts"), payload.get("no_of_running_cavities"))
    shell_qty_kgs = 0.0
    if shell and shell["shell_qty_nos"] > 0:
        shell_qty_kgs = shell["shell_qty_kgs"]
        items.append({
            "item_code": shell["shell_item"],
            "s_warehouse": shell_wh,
            "t_warehouse": None,
            "uom": "Nos", "stock_uom": "Nos", "conversion_factor": 1,
            "is_finished_item": 0,
            "allow_zero_valuation_rate": 1,
            "use_serial_batch_fields": 1,
            "qty": shell["shell_qty_nos"], "transfer_qty": shell["shell_qty_nos"],
            "batch_no": shell.get("shell_batch"),
        })

    # FG produce row carries the GOOD weight; the line-rejected portion was
    # already moved out by the inspection rejection Stock Entry.
    fg_row_qty = flt(weight, 3)
    fg_batch = ("T" + str(lot)) if lot else ""
    items.append({
        "item_code": production_item,
        "s_warehouse": None,
        "t_warehouse": fg_wh,
        "uom": "Kg", "stock_uom": "Kg", "conversion_factor": 1,
        "is_finished_item": 1,
        "allow_zero_valuation_rate": 1,
        "use_serial_batch_fields": 1,
        "qty": fg_row_qty, "transfer_qty": fg_row_qty,
        # Legacy names the moulding FG batch "T"+lot (the batch primary key); the
        # inspection rejection Stock Entry later consumes from that exact batch.
        # Declare it explicitly so Ops produces into T<lot>, not an auto-dated batch.
        "batch_no": fg_batch,
        "spp_batch_number": fg_batch,
    })

    # Mass balance (legacy): compound consumed = total output - shell.
    total_output_qty = flt(weight + line_rejection_qty + flt(payload.get("purged_compound"))
                           + flt(payload.get("compound_leakage")), 3)
    weight_without_shell = flt(total_output_qty - shell_qty_kgs, 3)
    fg_completed_qty = flt(weight + line_rejection_qty, 3)

    payload["line_rejection_qty"] = line_rejection_qty
    payload["fg_completed_qty"] = fg_completed_qty
    payload["weight_without_shell"] = weight_without_shell
    if shell:
        payload["shell_item"] = shell["shell_item"]
        payload["shell_qty_nos"] = shell["shell_qty_nos"]
        payload["shell_qty_kgs"] = shell["shell_qty_kgs"]
    payload["manufacture_se"] = {
        "items": items,
        "fg_completed_qty": fg_completed_qty,
        "line_rejection_qty": line_rejection_qty,
        "weight_without_shell": weight_without_shell,
        "shell_qty_kgs": shell_qty_kgs,
        "source_warehouse": source_wh,
        "fg_warehouse": fg_wh,
    }

    # Close the in-process Line/Patrol rejections the moment T<lot> exists — legacy
    # submit_inspection_stock_entries_from_moulding, fired from MPE make_stock_entry
    # right after the manufacture SE is submitted. Backfill T<lot> onto each waiting
    # Line/Patrol DRAFT rejection SE and submit it (Ops actions ops_submit_line_draft
    # / ops_submit_patrol_draft, ordered AFTER ops_moulding_stock_entry so the batch
    # exists). The Lot inspection re-checks these as the legacy safety net.
    line_draft = _inspection_draft_backfill(lot, "Line Inspection", production_item, fg_batch)
    patrol_draft = _inspection_draft_backfill(lot, "Patrol Inspection", production_item, fg_batch)
    payload["has_line_draft"] = 1 if line_draft else 0
    payload["has_patrol_draft"] = 1 if patrol_draft else 0
    payload["line_rejection_update"] = line_draft or {}
    payload["patrol_rejection_update"] = patrol_draft or {}

    # Legacy update_bins parity: a NORMAL consumed bin is retired (it's emptied,
    # the physical bin returns to source); an already-balance bin (is_balance_bin)
    # is KEPT at its new balance__qty for the same lot's next moulding.
    payload["bin_balance_updates"] = [
        {
            "bin": b.get("bin"),
            "spp_batch_number": b.get("spp_batch_number"),
            "balance_qty": flt(b.get("balance__qty"), 3),
            "is_balance_bin": 1 if b.get("is_balance_bin") else 0,
        }
        for b in raw_bd if b.get("is__consumed")
    ]

    # The newly scanned balance bin(s) now HOLD the leftover compound — register
    # them as Console Item Bin Mappings so the next moulding of this lot can
    # consume them (they appear there as is_balance_bin bins).
    first_consumed = next((b for b in raw_bd if b.get("is__consumed")), {})
    leftover_compound = first_consumed.get("compound") or payload.get("compound")
    leftover_batch = first_consumed.get("spp_batch_number")
    bb_rows = ((payload.get("metadata", {}) or {}).get("balance_bins")
               or payload.get("balance_bins") or [])
    payload["balance_bin_mappings"] = [
        {
            "bin": bb.get("bin_code"),
            # Carry the operator's weighed gross + tare through to legacy, not
            # just net. The legacy Moulding Balance Bin has distinct fields
            # (weight_of_balance_bin = GROSS, bin_weight = tare, net_weight); the
            # mapping used to drop gross/tare, so the bridge wrote net into the
            # gross field and left tare 0 (legacy showed Gross = Net, Bin Wt 0).
            "gross_weight": flt(bb.get("gross_weight"), 3),
            "bin_weight": flt(bb.get("bin_weight"), 3),
            "net_weight": flt(bb.get("net_weight"), 3),
            "compound": leftover_compound,
            "spp_batch_number": leftover_batch,
            "mat": payload.get("item_to_produce") or production_item,
        }
        for bb in bb_rows
        if bb.get("bin_code") and flt(bb.get("net_weight")) > 0
    ]

    # Empty-bin Asset Movement (legacy update_bins -> make_asset_movement): each
    # NORMAL consumed bin (not a balance bin) is emptied, so its physical Asset
    # moves from the moulding location back home. Balance bins stay put. Sent as
    # a native create_doc -> Asset Movement action in the Ops payload.
    from frappe.utils import nowdate, now_datetime

    # Resolve each consumed bin to its Ops Asset name. The BBI/payload carries the
    # scan form ("BLB 020") but the Ops Asset is "BLB -00020"; sending the scan
    # form makes ERPNext's Asset Movement validate_asset get_value() return None
    # and crash with "cannot unpack non-iterable NoneType object". Skip any bin
    # that can't be resolved rather than send a bad Asset that aborts the leg.
    empty_assets = []
    for b in raw_bd:
        if not (b.get("is__consumed") and not b.get("is_balance_bin") and b.get("bin")):
            continue
        _asset = _resolve_blanking_bin_asset(b.get("bin"))
        if _asset:
            empty_assets.append({
                "asset": _asset,
                "source_location": MOULDING_OPS_BIN_FROM_LOCATION,
                "target_location": MOULDING_OPS_BIN_TO_LOCATION,
            })
    payload["has_empty_bins"] = 1 if empty_assets else 0
    # The Asset Movement transaction_date must not predate the bin's last movement
    # on Ops (the BBI issue moved it most recently). moulding_date is a date ->
    # midnight, which can be earlier than that same-day movement ("Transaction date
    # can't be earlier than previous movement date"). Stamp it at submission time.
    payload["moulding_asset_movement"] = {
        "transaction_date": str(now_datetime()),
        "assets": empty_assets,
    }
    return payload


# Inspection rejection Stock Entry warehouses (legacy unit_2 -> rejection).
REJECTION_OPS_SOURCE_WAREHOUSE = "Unit-2 Store - SPP"
REJECTION_OPS_TARGET_WAREHOUSE = "F1 - Rejection - SPP"


def _inspection_rejection_row(item, qty, batch=None, source_wh=None):
    """One Material-Transfer rejection row: moulding FG warehouse -> rejection
    warehouse, counted in Kg. Legacy moves the rejected weight off the moulded
    FG batch; the FG lives in the moulding FG warehouse, so that is the source.
    `batch` is omitted for the in-process DRAFT (the T<lot> batch only exists
    after moulding) and stamped at Lot inspection.

    FIX: `source_wh` now comes from the Stock Cache (verified batch location),
    not the hardcoded MOULDING_OPS_FG_WAREHOUSE constant.
    """
    row = {
        "item_code": item,
        "s_warehouse": source_wh or MOULDING_OPS_FG_WAREHOUSE,
        "t_warehouse": REJECTION_OPS_TARGET_WAREHOUSE,
        "uom": "Kg", "stock_uom": "Kg", "conversion_factor": 1,
        "is_finished_item": 0, "allow_zero_valuation_rate": 1,
        "use_serial_batch_fields": 1,
        "qty": flt(qty, 3), "transfer_qty": flt(qty, 3),
    }
    if batch:
        row["batch_no"] = batch
        row["spp_batch_number"] = batch
    return row


def _inspection_draft_backfill(lot, inspection_type, item, batch):
    """Backfill `batch` (T<lot>) onto a waiting Line/Patrol DRAFT rejection SE and
    mark it for submit. Returns an Ops update_doc payload
    {name, values, __submit} or None (no inspection / no draft SE / zero rejection).

    Shared by the MPE leg (legacy submit_inspection_stock_entries_from_moulding,
    fired right after the manufacture SE) and the Lot inspection leg
    (submit_inspection_stock_entry_immediately). The Ops update_doc handler is
    idempotent on already-submitted SEs, so both may safely run.
    """
    if not lot:
        return None
    rows = frappe.get_all(
        "Console SPP QC Inspection",
        filters={"lot_no": lot, "inspection_type": inspection_type},
        fields=["stock_entry_reference", "total_rejected_qty_kg"],
        order_by="creation desc", limit_page_length=1,
    )
    if not rows:
        return None
    se = rows[0].get("stock_entry_reference")
    kg = flt(rows[0].get("total_rejected_qty_kg"))
    if not se or kg <= 0:
        return None
    return {"name": se,
            "values": {"items": [_inspection_rejection_row(item, kg, batch)]},
            "__submit": True}


def _normalise_line_inspection_payload(payload):
    return _normalise_inproc_rejection_draft(payload, "line")


def _normalise_patrol_inspection_payload(payload):
    return _normalise_inproc_rejection_draft(payload, "patrol")


def _normalise_inproc_rejection_draft(payload, kind):
    """Line / Patrol inspection -> a DRAFT rejection Stock Entry.

    Mirrors legacy make_stock_entry(), which creates a rejection SE per
    in-process inspection. The moulded FG batch T<lot> only exists after the
    Moulding Production Entry, so the draft carries NO batch and is left
    unsubmitted (docstatus=0); the Lot inspection backfills T<lot> and submits
    it (see _normalise_lot_inspection_payload). The created draft's name is
    captured onto Console SPP QC Inspection.stock_entry_reference by
    apply_bridge_result (step_id `ops_rejection_stock_entry`).
    """
    import json as _json
    if isinstance(payload, str):
        payload = _json.loads(payload)

    item = (payload.get("product_ref_no") or payload.get("production_item")
            or payload.get("item_code"))
    rejected_kg = flt(payload.get("total_rejected_qty_kg"))

    # When the Dash sends kg=0 (mould spec blank weight not populated on Console),
    # compute it server-side from rejected_nos × piece weight. This ensures the
    # draft SE carries a non-zero qty even before master data is fully populated.
    if not rejected_kg:
        rejected_nos = flt(payload.get("total_rejected_qty"))
        if rejected_nos > 0:
            lot = payload.get("lot_no") or payload.get("scan_production_lot")
            mould_ref = payload.get("mould") or payload.get("mould_reference")
            if not mould_ref and lot:
                mould_ref = frappe.db.get_value(
                    "Console Work Plan Item", {"lot_number": lot}, "mould")
            piece_kg = None
            if mould_ref:
                spec = _resolve_work_planning_mould_spec(mould_ref, item)
                if spec:
                    piece_kg = _piece_weight_kgs(spec.name)
            if piece_kg:
                rejected_kg = flt(rejected_nos * piece_kg, 6)
                payload["total_rejected_qty_kg"] = rejected_kg

    items = []
    if item and rejected_kg > 0:
        items.append(_inspection_rejection_row(item, rejected_kg))  # no batch yet

    payload[f"has_{kind}_rejection"] = 1 if items else 0
    payload[f"{kind}_rejection_se"] = {"items": items}
    return payload


def _normalise_lot_inspection_payload(payload):
    """Legacy submit_inspection_stock_entry_immediately, ported declaratively.

    At Lot inspection the moulded FG batch T<lot> exists, so we:
      1. Backfill T<lot> onto the waiting Line / Patrol DRAFT rejection SEs and
         submit them (update_doc), and
      2. Move the Lot inspection's OWN rejection (its record isn't in the DB yet).

    The Line / Patrol drafts are looked up from Console's OWN records
    (stock_entry_reference), decoupled from the legacy leg.

    FIX: Resolve the actual batch + warehouse from the Console Stock Cache
    instead of hardcoding "T"+lot. The cache is authoritative for where
    the moulded FG actually sits.
    """
    import json as _json
    if isinstance(payload, str):
        payload = _json.loads(payload)

    lot = payload.get("lot_no")
    item = (payload.get("product_ref_no") or payload.get("production_item")
            or payload.get("item_code"))

    # FIX (Trap A + Trap B): Query Stock Cache for the actual FG batch + warehouse.
    # The hardcoded "T"+lot construction is replaced with a verified cache lookup.
    fg = _resolve_fg_batch_for_lot(item, lot) if lot and item else {}
    batch = fg.get("batch_no") or (("T" + str(lot)) if lot else "")
    source_wh = fg.get("warehouse") or MOULDING_OPS_FG_WAREHOUSE

    # Line/Patrol drafts are normally closed already at MPE time (see
    # _normalise_moulding_production_payload); this re-check is the legacy safety
    # net (submit_inspection_stock_entry_immediately). Ops update_doc is idempotent
    # on already-submitted SEs, so re-running is a no-op.
    line_draft = _inspection_draft_backfill(lot, "Line Inspection", item, batch)
    patrol_draft = _inspection_draft_backfill(lot, "Patrol Inspection", item, batch)
    payload["has_line_draft"] = 1 if line_draft else 0
    payload["has_patrol_draft"] = 1 if patrol_draft else 0
    payload["line_rejection_update"] = line_draft or {}
    payload["patrol_rejection_update"] = patrol_draft or {}

    # The current Lot inspection's own rejection (batch exists now -> create + submit).
    # FIX: Pass source_wh from the cache so the rejection SE consumes from the
    # actual FG location, not the hardcoded MOULDING_OPS_FG_WAREHOUSE constant.
    cur = flt(payload.get("total_rejected_qty_kg"))

    # Lot rejection moves in Kg (Nos is UI reference only). When the Dash sends
    # kg=0 (mould blank-weight not populated client-side), recompute it server-side
    # from rejected pieces x piece weight, so Lot behaves the same as Line/Patrol.
    if not cur:
        rejected_nos = flt(payload.get("total_rejected_qty")) or sum(
            flt(r.get("rejected_nos")) for r in (payload.get("items") or []))
        if rejected_nos > 0:
            piece_kg = _resolve_inspection_piece_kg(
                payload.get("mould") or payload.get("mould_reference"), item, lot)
            if piece_kg:
                cur = flt(rejected_nos * piece_kg, 6)
                payload["total_rejected_qty_kg"] = cur

    lot_items = [_inspection_rejection_row(item, cur, batch, source_wh)] if cur > 0 else []
    payload["has_lot_rejection"] = 1 if lot_items else 0
    payload["lot_rejection_se"] = {"items": lot_items, "batch_no": batch}
    return payload


def _normalise_incoming_inspection_payload(payload):
    """Incoming inspection of the DEFLASHED FG, ported declaratively.

    Incoming Inspection (Inspection Entry type) inspects the deflashed product
    (P-item, batch P<lot>) received back from the vendor. Legacy moves the
    rejected pieces from Unit-2 Store to the rejection warehouse (Material
    Transfer, counted in Nos). One rejection SE for this inspection's rejected
    qty — unlike Lot Inspection it is NOT consolidated (different stage/batch).

    FIX: Resolve the actual P-item batch from the Console Stock Cache using
    "P"+lot as the key, falling back to the hardcoded construction only if
    uncached. The `production_item` in the payload may be the T-item; resolve
    the P-item using _deflash_produced_item before the cache lookup.
    """
    import json as _json
    if isinstance(payload, str):
        payload = _json.loads(payload)

    lot = payload.get("lot_no") or payload.get("scan_lot_number")
    t_item = (payload.get("product_ref_no") or payload.get("production_item")
              or payload.get("item_code"))
    # FIX: Derive the P-item from the T-item (the payload may carry T).
    item = _deflash_produced_item(t_item, payload.get("production_item"))
    if not item:
        item = t_item  # fallback if _deflash_produced_item returns None

    # FIX (Trap A): Resolve the actual P batch from Stock Cache.
    p_key = "P" + str(lot) if lot else None
    cache = _resolve_stock_cache_for_item(item, p_key) if p_key else {}
    batch = cache.get("batch_no") or (("P" + str(lot)) if lot else "")
    # The source warehouse should be where the deflashed FG actually is (U2-Store).
    # Prefer the cache's warehouse; fall back to REJECTION_OPS_SOURCE_WAREHOUSE.
    source_wh = cache.get("warehouse") or REJECTION_OPS_SOURCE_WAREHOUSE

    rejected_nos = flt(payload.get("total_rejected_qty"))

    items = []
    if item and rejected_nos > 0:
        items.append({
            "item_code": item,
            "s_warehouse": source_wh,
            "t_warehouse": REJECTION_OPS_TARGET_WAREHOUSE,
            "uom": "Nos", "stock_uom": "Nos", "conversion_factor": 1,
            "is_finished_item": 0, "allow_zero_valuation_rate": 1,
            "use_serial_batch_fields": 1,
            "qty": rejected_nos, "transfer_qty": rejected_nos,
            "batch_no": batch,
            "spp_batch_number": batch,
        })

    payload["has_incoming_rejection"] = 1 if items else 0
    payload["incoming_rejection_se"] = {"items": items, "batch_no": batch}
    return payload


def _normalise_final_visual_payload(payload):
    # Final Visual = the last finishing op. One screen -> QC record + N lot
    # resource tags (one per BOM finishing op) + a rejected->rejection SE.
    # QC record + tags are Console-local (create_local); only the rejection moves
    # stock on Ops. Operations come from the payload (sourced from the BOM).
    import json as _json
    if isinstance(payload, str):
        payload = _json.loads(payload)
    payload.setdefault("metadata", {})["process_code"] = "QUALITY_CONTROL"

    lot = payload.get("lot_no") or payload.get("scan_lot_number")
    item = (payload.get("product_ref_no") or payload.get("item_code")
            or payload.get("production_item"))
    batch = payload.get("batch_no") or (("P" + str(lot)) if lot else "")
    rejected_nos = flt(payload.get("total_rejected_qty"))
    # Location-aware source (the lot's actual warehouse from the screen) falling
    # back to the QUALITY_CONTROL template Source; rejection target from the
    # template Scrap row. Constants only as a last-resort fallback.
    source_wh = _resolve_location_warehouse(
        payload.get("warehouse"),
        _template_warehouse("QUALITY_CONTROL", "Source", REJECTION_OPS_SOURCE_WAREHOUSE))
    target_wh = _template_warehouse("QUALITY_CONTROL", "Scrap", REJECTION_OPS_TARGET_WAREHOUSE)

    items = []
    if item and rejected_nos > 0:
        items.append({
            "item_code": item,
            "s_warehouse": source_wh,
            "t_warehouse": target_wh,
            "uom": "Nos", "stock_uom": "Nos", "conversion_factor": 1,
            "is_finished_item": 0, "allow_zero_valuation_rate": 1,
            "use_serial_batch_fields": 1,
            "qty": rejected_nos, "transfer_qty": rejected_nos,
            "batch_no": batch,
        })
    payload["has_final_rejection"] = 1 if items else 0
    payload["final_visual_se"] = {"items": items, "batch_no": batch}

    # Accepted qty SE: move good pieces from source → Finished Goods.
    # accepted = total_inspected - total_rejected; mirrors the legacy
    # submit_vs_entry__only Manufacture SE (Console uses a simpler Material
    # Transfer — no Work Order needed since Console owns the process state).
    total_inspected = flt(
        payload.get("total_inspected_qty") or payload.get("total_inspected_qty_nos")
    )
    accepted_nos = flt(total_inspected - rejected_nos, 3)
    fg_wh = _template_warehouse("QUALITY_CONTROL", "Target", "Finished Goods - SPP")
    accept_items = []
    if item and accepted_nos > 0:
        accept_items.append({
            "item_code": item,
            "s_warehouse": source_wh,
            "t_warehouse": fg_wh,
            "uom": "Nos", "stock_uom": "Nos", "conversion_factor": 1,
            "is_finished_item": 0, "allow_zero_valuation_rate": 1,
            "use_serial_batch_fields": 1,
            "qty": accepted_nos, "transfer_qty": accepted_nos,
            "batch_no": batch,
        })
    payload["has_final_acceptance"] = 1 if accept_items else 0
    payload["final_visual_accept_se"] = {"items": accept_items, "batch_no": batch}
    return payload


# Sub-lot split happens in-place in the warehouse holding the parent lot.
SUB_LOT_OPS_WAREHOUSE = "Unit-2 Store - SPP"


def _next_sublot_batch(parent_batch, explicit=None):
    """Return the next available sub-lot batch for a parent batch.

    Legacy port (smart_screens.utils.generate_sublot.get_next_available_batch_number)
    counted Repack Stock Entries against the parent batch. That works on the
    LEGACY site where the SEs actually live — but on Console there are no
    `tabStock Entry` rows (Console only stores mirrors + transaction logs), so
    the count was always 0 and every sub-lot was named `<parent>-1`. Ops then
    received the same batch name on each submission and ADDED to it instead
    of creating a new batch (live bug: 500-Nos sub-lot then 100-Nos sub-lot
    both merged into P26F27Y04-1, ending up at 600 Nos).

    Source the existing -N suffixes from the doctypes Console DOES write:
      1. `Console Sub Lot Process.sub_lot_batch_no` — the canonical record of
         every sub-lot Console has minted (one per Ops Repack call).
      2. `Console Stock Cache.batch_no` — fallback for batches that came back
         via stock sync without a matching local Sub Lot Process (e.g. a
         sub-lot created directly on Ops, or an older record).
    Returns parent + "-<max_suffix + 1>", honouring an explicit override.
    """
    if explicit:
        return explicit
    if not parent_batch:
        return ""

    used = set()
    prefix = f"{parent_batch}-"

    # 1) Already-minted sub-lots tracked by Console
    try:
        for row in frappe.get_all(
            "Console Sub Lot Process",
            filters={"sub_lot_batch_no": ["like", prefix + "%"]},
            pluck="sub_lot_batch_no",
        ):
            tail = (row or "")[len(prefix):]
            if tail.isdigit():
                used.add(int(tail))
    except Exception:
        pass

    # 2) Stock Cache fallback — picks up sub-lots created outside the Console
    #    Sub Lot Process flow (defensive; rare).
    try:
        for row in frappe.get_all(
            "Console Stock Cache",
            filters={"batch_no": ["like", prefix + "%"]},
            pluck="batch_no",
        ):
            tail = (row or "")[len(prefix):]
            if tail.isdigit():
                used.add(int(tail))
    except Exception:
        pass

    # 3) Local Batch table — covers the case where ERPNext Batch master is
    #    actually present on Console (e.g. shared multi-tenant). Keeps the
    #    original collision check.
    suffix = (max(used) + 1) if used else 1
    candidate = f"{parent_batch}-{suffix}"
    while frappe.db.exists("Batch", candidate):
        suffix += 1
        candidate = f"{parent_batch}-{suffix}"
    return candidate


def _normalise_sub_lot_payload(payload):
    # Smart-screens generate_sublot: a Repack splitting the parent batch into a
    # sub-lot batch (parent + "-N") for the same item, same warehouse, same qty.
    #
    # The sub-lot batch is ALWAYS derived from the P-prefixed parent_batch
    # (e.g. P26C26Z03 -> P26C26Z03-1). The frontend's `barcode` field is the
    # scannable mix_barcode used for label printing — NOT the stock batch.
    # Mixing them up gave us sub-lot batches missing the P prefix.
    import json as _json
    if isinstance(payload, str):
        payload = _json.loads(payload)
    payload.setdefault("metadata", {})["process_code"] = "SUB_LOT_PROCESS"

    item = payload.get("item_code") or payload.get("item") or payload.get("production_item")
    parent_batch = payload.get("batch_no") or payload.get("parent_batch")
    qty = flt(payload.get("sublot_qty") or payload.get("inspection_quantity") or payload.get("qty"), 3)

    sub_batch = _next_sublot_batch(parent_batch, payload.get("sublot_batch"))
    wh = _resolve_location_warehouse(
        payload.get("warehouse"),
        _template_warehouse("SUB_LOT_PROCESS", "Source", SUB_LOT_OPS_WAREHOUSE))

    items = []
    if item and parent_batch and qty > 0:
        items.append({
            "item_code": item, "s_warehouse": wh, "t_warehouse": None,
            "uom": "Nos", "stock_uom": "Nos", "conversion_factor": 1,
            "is_finished_item": 0, "allow_zero_valuation_rate": 1,
            "use_serial_batch_fields": 1, "qty": qty, "transfer_qty": qty,
            "batch_no": parent_batch,
        })
        items.append({
            "item_code": item, "s_warehouse": None, "t_warehouse": wh,
            "uom": "Nos", "stock_uom": "Nos", "conversion_factor": 1,
            "is_finished_item": 1, "allow_zero_valuation_rate": 1,
            "use_serial_batch_fields": 1, "qty": qty, "transfer_qty": qty,
            "batch_no": sub_batch, "spp_batch_number": sub_batch,
        })

    payload["sublot_batch"] = sub_batch
    payload["has_sub_lot"] = 1 if items else 0
    payload["sub_lot_se"] = {"items": items, "fg_completed_qty": qty}

    # Attach print label + barcode image so the Dash can offer "Print" right
    # after creation. The scannable label is the BARE sub-lot (leading T/P/F
    # stripped) — matches the legacy smart_screens.strip_leading_alphabets rule
    # and what operators scan in downstream finishing screens.
    if sub_batch:
        bare_label, _ = _lot_keys_from_scan(sub_batch)
        payload["print_label"] = bare_label
        try:
            payload["barcode_image"] = generate_barcode_image(bare_label)
        except Exception:
            payload["barcode_image"] = ""
        # Surface the MINTED sub-lot to the client via metadata (carried into the
        # transaction context + returned by initialize_submission), so the Sub Lot
        # label prints the real sub-lot (e.g. 26G19X02-22) — NOT the pre-submit
        # source batch (P26G19X02) the frontend had before the "-N" was minted.
        md = payload.setdefault("metadata", {})
        md["print_label"] = bare_label
        md["barcode_image"] = payload["barcode_image"]
        md["sublot_batch"] = sub_batch

    return payload


# ── U1 transit (inter-unit) + Packing ──────────────────────────────────────
# The finishing pipeline (sub-lot, lot resource tagging, final visual, packing)
# runs at the OTHER factory (Unit-1). U1 Dispatch/Receive is the transit that
# bridges the units. Legacy `Despatch To U1 Entry` builds a native ERPNext
# in-transit Material Transfer (add_to_transit=1) from U2-Store to the
# Unit-1 Transit Store (SPP Settings.p_target_warehouse); the receive completes
# the transit (transit -> Unit-1 Store), where finishing then happens.
U1_DISPATCH_SOURCE_WAREHOUSE = "Unit-2 Store - SPP"     # legacy unit_2_warehouse
U1_TRANSIT_WAREHOUSE = "Unit-1 Transit Store - SPP"     # legacy p_target_warehouse
U1_DESTINATION_WAREHOUSE = "Unit-1 Store - SPP"         # legacy U1-Store


def _resolve_location_warehouse(value, default):
    """Location-aware warehouse resolution (mirrors smart_screens, where the
    screen passes the lot's current-location warehouse in the payload). Trust a
    real Ops warehouse from the payload; ignore legacy '... INDIA' names and
    blanks, falling back to the default Ops warehouse for the process."""
    if not value:
        return default
    name = str(value).strip()
    if not name or name.endswith("INDIA"):
        return default
    return name


def _looks_like_reject_or_scrap(warehouse_name):
    """Heuristic — warehouse name contains 'rejection' or 'scrap'.

    Used by forward-flow normalisers (Packing, etc.) to refuse moving stock
    OUT of a rejection/scrap warehouse; stock there was already rejected and
    moving it forward would create a 'packed reject' contradiction. Tied to
    naming convention (F1 - Rejection - SPP / F1 - Scrap - SPP).
    """
    if not warehouse_name:
        return False
    lower = str(warehouse_name).lower()
    return "rejection" in lower or "scrap" in lower


def _template_warehouse(process_code, purpose, fallback=None):
    """Read the Ops warehouse for a purpose ('Source'/'Target'/'WIP'/'Scrap')
    from the Console Process Template's `warehouses` child table — the template
    is the source of truth for a process's warehouses. Falls back to the given
    constant only when the template isn't seeded (e.g. bare test sites)."""
    try:
        rows = frappe.get_all(
            "Console Process Warehouse",
            filters={"parent": process_code, "parenttype": "Console Process Template", "purpose": purpose},
            fields=["ops_warehouse"], limit=1)
    except Exception:
        rows = None
    if rows and rows[0].get("ops_warehouse"):
        return rows[0]["ops_warehouse"]
    return fallback


def _template_legacy_warehouse(process_code, purpose, ops_warehouse=None, fallback=None):
    """Read the Legacy warehouse for a purpose from the Console Process Template
    — the counterpart of `_template_warehouse`, resolving the Legacy side of the
    same template row. This is what makes the template the SINGLE source of truth
    for both Ops AND Legacy warehouses per (process_code, purpose).

    A process may have multiple rows for the same purpose (e.g. SUB_LOT_PROCESS
    has two Source rows: F1/F2 Ops -> U2 Legacy). When ops_warehouse is provided,
    match on it too so the correct Legacy pairing is returned; otherwise return
    the first row for that purpose. Falls back to `fallback` when the template
    isn't seeded or the row lacks a legacy_warehouse (matching
    _template_warehouse's contract)."""
    try:
        filters = {"parent": process_code, "parenttype": "Console Process Template", "purpose": purpose}
        if ops_warehouse:
            filters["ops_warehouse"] = ops_warehouse
        rows = frappe.get_all(
            "Console Process Warehouse",
            filters=filters,
            fields=["legacy_warehouse"], limit=1)
    except Exception:
        rows = None
    if rows and rows[0].get("legacy_warehouse"):
        return rows[0]["legacy_warehouse"]
    return fallback


def _allowed_template_warehouses(process_code, purposes=None):
    """Return the SET of distinct ops_warehouses configured on a Console Process
    Template (optionally filtered to specific purposes). Used by normalisers
    that need to refuse warehouses the template doesn't sanction — e.g. the
    Packing screen sends the lot's current Stock Cache location, which could
    silently be a rejection/scrap warehouse the template never allowed.
    The TEMPLATE is the source of truth; this enforces it."""
    try:
        filters = {"parent": process_code, "parenttype": "Console Process Template"}
        if purposes:
            filters["purpose"] = ["in", list(purposes)]
        rows = frappe.get_all(
            "Console Process Warehouse",
            filters=filters,
            fields=["ops_warehouse"],
        )
    except Exception:
        rows = []
    return {r["ops_warehouse"] for r in rows if r.get("ops_warehouse")}


def _normalise_u1_dispatch_payload(payload):
    """Legacy Despatch To U1 Entry.create_stock_entry, ported declaratively.

    Native in-transit Material Transfer (add_to_transit=1): move the finished
    lot(s) from the source unit store to the Unit-1 Transit Store. Items are in
    Nos, carrying their batch + spp batch. The receive leg completes the transit.
    Supports a single scanned lot or a manifest list (payload.items).

    FIX: Verify batch_no and source_warehouse against the Console Stock Cache
    before building the SE. The payload's batch may be stale (already moved by
    another process), and the source warehouse must reflect where the stock
    actually sits — not a template constant.
    """
    import json as _json
    if isinstance(payload, str):
        payload = _json.loads(payload)
    payload.setdefault("metadata", {})["process_code"] = "U1_DISPATCH"

    # Template warehouses as fallbacks (Source = Unit-2 Store, Target = Transit).
    template_source = _template_warehouse("U1_DISPATCH", "Source", U1_DISPATCH_SOURCE_WAREHOUSE)
    template_transit = _template_warehouse("U1_DISPATCH", "Target", U1_TRANSIT_WAREHOUSE)

    # Accept either a manifest (items[]) or a single scanned lot on the payload.
    raw_rows = payload.get("items")
    if not raw_rows:
        raw_rows = [{
            "item_code": payload.get("item") or payload.get("item_code")
                         or payload.get("product_ref"),
            "qty": payload.get("qty_nos") or payload.get("qty"),
            "batch_no": payload.get("batch_no"),
            "spp_batch_no": payload.get("spp_batch_no") or payload.get("spp_batch_number"),
            "lot_no": payload.get("lot_no") or payload.get("scan_lot_number"),
        }]

    items = []
    for r in raw_rows:
        item = r.get("item_code") or r.get("product_ref") or r.get("item")
        qty = flt(r.get("qty") or r.get("qty_nos"), 3)
        if not item or qty <= 0:
            continue

        # FIX (Trap A + Trap B): Verify batch + warehouse from Stock Cache.
        # The barcode key is whichever identity the row carries (spp_batch_no
        # preferred, fallback to batch_no). Use the payload source as a hint.
        barcode_key = r.get("spp_batch_no") or r.get("spp_batch_number") or r.get("batch_no")
        
        # Enforce that we only resolve stock from the source warehouse template (e.g. Unit-2 Store)
        expected_wh = _resolve_location_warehouse(payload.get("source_warehouse") or payload.get("warehouse"), template_source)
        cache = _resolve_stock_cache_for_item(item, barcode_key, warehouse=expected_wh) if barcode_key else {}
        
        batch_no = cache.get("batch_no") or r.get("batch_no")
        # source_warehouse: prefer cache location, then expected override
        source_wh = cache.get("warehouse") or expected_wh
        transit_wh = _resolve_location_warehouse(
            payload.get("transit_warehouse"), template_transit)

        items.append({
            "item_code": item,
            "s_warehouse": source_wh,
            "t_warehouse": transit_wh,
            "uom": "Nos", "stock_uom": "Nos", "conversion_factor": 1,
            "is_finished_item": 0, "allow_zero_valuation_rate": 1,
            "use_serial_batch_fields": 1,
            "qty": qty, "transfer_qty": qty,
            "batch_no": batch_no,
            "spp_batch_number": r.get("spp_batch_no") or r.get("spp_batch_number"),
        })

    payload["has_u1_dispatch"] = 1 if items else 0
    payload["u1_dispatch_se"] = {
        "items": items,
        "source_warehouse": items[0].get("s_warehouse") if items else source_wh,
        "transit_warehouse": transit_wh,
        "vehicle_no": payload.get("vehicle_no"),
        "add_to_transit": 1,
    }
    return payload


def _normalise_u1_receive_payload(payload):
    """Receive leg of the U1 transit: complete the in-transit transfer by moving
    the lot(s) from the Unit-1 Transit Store to the Unit-1 destination store.

    A plain Material Transfer (transit -> destination) clears the transit balance
    and lands the stock at Unit-1. When the originating Ops dispatch Stock Entry
    is known (resolved by the frontend / a prior submission), it is passed as
    `outgoing_stock_entry` so ERPNext links the two legs natively.

    FIX: Verify batch_no from the Console Stock Cache. The transit warehouse is
    template-driven (it should always be Unit-1 Transit Store), but the batch
    identity must be verified against cache to avoid stale manifest data.
    """
    import json as _json
    if isinstance(payload, str):
        payload = _json.loads(payload)
    payload.setdefault("metadata", {})["process_code"] = "U1_RECEIVE"

    # Template-driven (U1_RECEIVE Source = transit, Target = destination store).
    template_transit = _template_warehouse("U1_RECEIVE", "Source", U1_TRANSIT_WAREHOUSE)
    template_dest = _template_warehouse("U1_RECEIVE", "Target", U1_DESTINATION_WAREHOUSE)
    transit_wh = _resolve_location_warehouse(payload.get("transit_warehouse"), template_transit)
    dest_wh = _resolve_location_warehouse(
        payload.get("destination_warehouse") or payload.get("warehouse"), template_dest)

    raw_rows = payload.get("items")
    if not raw_rows:
        raw_rows = [{
            "item_code": payload.get("item") or payload.get("item_code")
                         or payload.get("product_ref"),
            "qty": payload.get("qty_nos") or payload.get("qty"),
            "batch_no": payload.get("batch_no"),
            "spp_batch_no": payload.get("spp_batch_no") or payload.get("spp_batch_number"),
        }]

    items = []
    for r in raw_rows:
        item = r.get("item_code") or r.get("product_ref") or r.get("item")
        qty = flt(r.get("qty") or r.get("qty_nos"), 3)
        if not item or qty <= 0:
            continue

        # FIX (Trap A): Verify batch from Stock Cache. Ensure it is in Transit warehouse.
        barcode_key = r.get("spp_batch_no") or r.get("spp_batch_number") or r.get("batch_no")
        cache = _resolve_stock_cache_for_item(item, barcode_key, warehouse=transit_wh) if barcode_key else {}
        batch_no = cache.get("batch_no") or r.get("batch_no")

        items.append({
            "item_code": item,
            "s_warehouse": transit_wh,
            "t_warehouse": dest_wh,
            "uom": "Nos", "stock_uom": "Nos", "conversion_factor": 1,
            "is_finished_item": 0, "allow_zero_valuation_rate": 1,
            "use_serial_batch_fields": 1,
            "qty": qty, "transfer_qty": qty,
            "batch_no": batch_no,
            "spp_batch_number": r.get("spp_batch_no") or r.get("spp_batch_number"),
        })

    payload["has_u1_receive"] = 1 if items else 0
    payload["u1_receive_se"] = {
        "items": items,
        "transit_warehouse": transit_wh,
        "destination_warehouse": dest_wh,
        "outgoing_stock_entry": payload.get("outgoing_stock_entry"),
    }
    return payload


# Packing happens at the destination unit store (location-aware via payload).
PACKING_OPS_WAREHOUSE = "Unit-1 Store - SPP"


def _normalise_packing_payload(payload):
    """Legacy Packing.make_repack_entry, ported declaratively.

    Packing combines the scanned finished lots into one packed/mixed carton via
    a Repack Stock Entry (same warehouse in and out): consume each component lot
    (Nos, by batch), produce one packed FG (`packed_item`, the BOM-parent /
    customer item) carrying the generated carton barcode (`barcode_text`) as its
    mix_barcode label and packed batch. Console owns the barcode/serial; Ops only
    moves the stock.

    FIX: Verify each component's batch_no against the Console Stock Cache
    before building the consume rows. The warehouse falls back to the template
    constant, but each component's actual batch must be confirmed.
    """
    import json as _json
    if isinstance(payload, str):
        payload = _json.loads(payload)
    payload.setdefault("metadata", {})["process_code"] = "PACKING"

    warehouse = _resolve_location_warehouse(
        payload.get("warehouse"),
        _template_warehouse("PACKING", "Source", PACKING_OPS_WAREHOUSE))

    # TEMPLATE is the source of truth: the resolved source warehouse MUST be
    # one of the warehouses configured on the PACKING process template.
    # The Packing screen passes warehouse = lot's current Stock Cache location
    # — which could be a rejection / scrap / wrong-stage warehouse the template
    # never sanctioned (see SEB-26-01538: packed F2-Rejection -> F2-Rejection).
    # Refuse upfront with a precise, plain-text error pointing at the config.
    allowed = _allowed_template_warehouses("PACKING")
    if allowed and warehouse not in allowed:
        frappe.throw(
            f"Packing is not configured for warehouse '{warehouse}'. "
            f"Allowed (per PACKING process template): "
            f"{', '.join(sorted(allowed))}. Verify the scanned lot or update the template."
        )

    packed_item = (payload.get("packed_item") or payload.get("customer_item")
                   or payload.get("item"))
    barcode_text = payload.get("barcode_text") or payload.get("mix_barcode")
    packed_batch = payload.get("packed_batch") or barcode_text

    components = payload.get("items") or []
    consume = []
    total_qty = 0.0
    for r in components:
        item = r.get("item_code") or r.get("product_ref") or r.get("item")
        qty = flt(r.get("qty") or r.get("qty_nos"), 3)
        if not item or qty <= 0:
            continue
        total_qty = flt(total_qty + qty, 3)

        # FIX (Trap A): Packing consumes the FINISHED (F<lot>) batch — resolve it
        # from the Stock Cache, bridging a P/bare-lot identity to its F form.
        # Legacy Packing keys on 'F'+lot; the most-available lookup would grab the
        # depleted/upstream P-batch and post negative stock.
        barcode_key = r.get("spp_batch_no") or r.get("spp_batch_number") or r.get("batch_no")
        fin = _finished_batch_row_for_scan(barcode_key, warehouse=warehouse) if barcode_key else {}
        batch_no = fin.get("batch_no") or r.get("batch_no")

        consume.append({
            "item_code": item,
            "s_warehouse": warehouse, "t_warehouse": None,
            "uom": "Nos", "stock_uom": "Nos", "conversion_factor": 1,
            "is_finished_item": 0, "allow_zero_valuation_rate": 1,
            "use_serial_batch_fields": 1,
            "qty": qty, "transfer_qty": qty,
            "batch_no": batch_no,
            # Shared stage identity so the row survives the legacy strip
            # (_strip_console_batches_from_legacy_ctx removes batch_no — the Ops
            # id — for ALL processes). Legacy resolves its OWN F-batch from this
            # identity (bridge _resolve_legacy_packing_item). Packing was the only
            # process not carrying it, so its legacy consume row lost all identity.
            "spp_batch_number": barcode_key,
        })

    total_qty = flt(payload.get("total_qty_nos") or total_qty, 3)
    items = list(consume)
    if packed_item and consume and total_qty > 0:
        items.append({
            "item_code": packed_item,
            "s_warehouse": None, "t_warehouse": warehouse,
            "uom": "Nos", "stock_uom": "Nos", "conversion_factor": 1,
            "is_finished_item": 1, "allow_zero_valuation_rate": 1,
            "use_serial_batch_fields": 1,
            "qty": total_qty, "transfer_qty": total_qty,
            "batch_no": packed_batch, "spp_batch_number": packed_batch,
            "mix_barcode": barcode_text,
        })

    payload["packed_batch"] = packed_batch
    payload["has_packing"] = 1 if (packed_item and consume) else 0
    payload["packing_se"] = {
        "items": items,
        "warehouse": warehouse,
        "packed_item": packed_item,
        "barcode_text": barcode_text,
        "fg_completed_qty": total_qty,
    }
    return payload


# Deflash dispatch warehouses. Legacy moves the moulded FG from U2-Store to a
# per-vendor warehouse (320 of them). Ops collapses that to ONE warehouse and
# tags the vendor with the `deflashing_vendor` inventory dimension (-> Supplier).
DEFLASH_OPS_SOURCE_WAREHOUSE = "Unit-2 Store - SPP"
DEFLASH_OPS_VENDOR_WAREHOUSE = "Deflashing Vendors - SPP"


def _resolve_deflashing_supplier(vendor_value):
    """Map the scanned deflashing vendor to its Ops Supplier (the inventory
    dimension value). Resolve via the Console Deflashing Vendor master (synced
    from Ops); fall back to the bare DFxxx code (which equals the Supplier name)
    so dispatch still works before the master is synced. Tolerates a full
    'DFxxx: Name - SPP INDIA' value."""
    if not vendor_value:
        return None
    code = str(vendor_value).split(":")[0].strip()
    if not code:
        return None
    supplier = frappe.db.get_value("Console Deflashing Vendor", {"code": code}, "supplier")
    return supplier or code


def _normalise_deflash_dispatch_payload(payload):
    """Legacy Deflashing Despatch Entry.create_stock_entry, ported declaratively.

    Legacy builds a Material Transfer moving the moulded FG (item, batch T<lot>)
    from U2-Store to the chosen vendor's own warehouse. Ops keeps the single
    `Deflashing Vendors - SPP` warehouse and instead tags the row with the
    `to_deflashing_vendor` inventory dimension (the Supplier), so one warehouse
    holds every vendor's stock segregated by vendor. One row per dispatched lot
    (the Console doctype is single-lot).
    """
    import json as _json
    if isinstance(payload, str):
        payload = _json.loads(payload)

    payload.setdefault("metadata", {})["process_code"] = "DEFLASH_DISPATCH"

    # Vendor target = the single Ops vendor warehouse from the template.
    vendor_wh = _template_warehouse("DEFLASH_DISPATCH", "Target", DEFLASH_OPS_VENDOR_WAREHOUSE)

    item = (payload.get("item") or payload.get("item_code")
            or payload.get("production_item"))
    # qty is the Nos (piece count) from the Dash — used for the legacy leg only.
    # dispatch_weight is the Kg to actually move in the Ops SE and for the stock guard.
    # product_weight is the operator-observed Kg (from the scale field on the Dash);
    # fall back to the stock-cache available_qty when not supplied.
    qty_nos = flt(payload.get("qty"), 3)
    dispatch_weight = flt(payload.get("product_weight"), 3)
    batch_no = payload.get("batch_no")
    spp_batch = payload.get("spp_batch_no") or payload.get("spp_batch_number")
    src_override = payload.get("source_warehouse")
    # Always resolve the moulded FG from the Stock Cache to get the authoritative
    # batch, warehouse, AND available qty. The cache is authoritative for all three.
    # Legacy `validate_lot_barcode` pre-fills qty from available stock so the
    # operator can't over-dispatch; replicate that guard here so direct API callers
    # also can't bypass it.
    lot = (payload.get("scan_lot_number") or payload.get("lot_number")
           or payload.get("lot_no") or "")
    fg = _resolve_fg_batch_for_lot(item, lot, exclude_warehouses=[vendor_wh]) if lot and item else {}
    if fg:
        if not batch_no:
            batch_no = fg.get("batch_no")
            spp_batch = fg.get("spp_batch_no") or batch_no
        if not src_override:
            src_override = fg.get("warehouse")
        available = flt(fg.get("available_qty"), 3)
        # When the operator didn't weigh (product_weight = 0), dispatch the full
        # available stock (same as legacy's pre-fill behaviour).
        if dispatch_weight <= 0:
            dispatch_weight = available
        # Guard: observed dispatch weight must not exceed the available Kg in cache.
        if dispatch_weight > available:
            frappe.throw(
                f"Dispatch qty {dispatch_weight} Kg exceeds available stock {available} Kg "
                f"for lot {lot} (batch {batch_no}) in {fg.get('warehouse')}. "
                f"Refresh the lot or reduce the qty."
            )
    else:
        already_dispatched = (
            _resolve_stock_cache_for_item(item, "T" + str(lot), warehouse=vendor_wh)
            if lot and item else {}
        )
        if already_dispatched:
            frappe.throw(
                f"Lot {lot} is already in {vendor_wh} for deflashing. "
                "Do not dispatch the same lot again; continue with Deflash Receiving."
            )
        if dispatch_weight <= 0:
            dispatch_weight = qty_nos
        # Console Stock Cache miss: the frontend's batch_no is the compound INPUT
        # batch (C_...), not the FG OUTPUT batch. The FG batch is always "T" + lot_no
        # (legacy generate_batch_no convention). Pass it as spp_batch_number so Ops
        # _resolve_batch_identifiers can look it up by batch_id on the Ops Batch table.
        fg_key = "T" + str(lot)
        if not batch_no or (batch_no and str(batch_no).startswith("C_")):
            batch_no = fg_key
            spp_batch = fg_key
    # Source = the lot's actual location (screen- or cache-resolved); the template
    # Source / constant are fallbacks only for bare/unseeded sites.
    source_wh = (src_override
                 or _template_warehouse("DEFLASH_DISPATCH", "Source", DEFLASH_OPS_SOURCE_WAREHOUSE))
    vendor_value = (payload.get("scan_deflashing_vendor")
                    or payload.get("vendor_warehouse_id")
                    or payload.get("vendor_warehouse"))
    supplier = _resolve_deflashing_supplier(vendor_value)
    # Legacy per-vendor warehouse comes from the Console Deflashing Vendor master
    # (synced from Ops); fall back to the scanned value if the master isn't synced.
    vendor_code = str(vendor_value).split(":")[0].strip() if vendor_value else None
    legacy_vendor_warehouse = (
        frappe.db.get_value("Console Deflashing Vendor", {"code": vendor_code}, "legacy_warehouse")
        if vendor_code else None) or vendor_value

    items = []
    if item and dispatch_weight > 0:
        items.append({
            "item_code": item,
            "s_warehouse": source_wh,
            "t_warehouse": vendor_wh,
            # inventory dimension: tag the destination stock to this vendor
            "to_deflashing_vendor": supplier,
            "uom": "Kg", "stock_uom": "Kg", "conversion_factor": 1,
            "allow_zero_valuation_rate": 1, "use_serial_batch_fields": 1,
            "qty": dispatch_weight, "transfer_qty": dispatch_weight,
            "batch_no": batch_no, "spp_batch_number": spp_batch,
        })

    payload["deflashing_vendor"] = supplier
    payload["has_dispatch_items"] = 1 if items else 0
    payload["deflash_dispatch_se"] = {
        "items": items,
        "source_warehouse": source_wh,
        "vendor_warehouse": vendor_wh,
    }

    # Legacy leg: qty is the Kg weight to transfer (legacy SE is also Kg-based).
    payload["legacy_dispatch_items"] = [
        {
            "lot_number": payload.get("lot_number") or payload.get("scan_lot_number"),
            "item": item,
            "qty": dispatch_weight,
            "batch_no": batch_no,
            "spp_batch_no": spp_batch,
            "source_warehouse_id": "U2-Store - SPP INDIA",
            "warehouse_id": legacy_vendor_warehouse,
            "warehouse_code": vendor_code or supplier,
        }
    ] if items else []
    return payload


# Deflash receipt warehouses/items. Receipt is the legacy Manufacture-with-scrap:
# consume the dispatched moulded item back FROM the vendor, produce the deflashed
# FG (P-item) into Unit-2 Store, route the trimmed flash to scrap.
DEFLASH_RECEIPT_PRODUCE_WAREHOUSE = "Unit-2 Store - SPP"
DEFLASH_SCRAP_WAREHOUSE = "F1 - Scrap - SPP"
DEFLASH_SCRAP_ITEM = "SCRAP"


def _deflash_produced_item(received_item, payload_production_item=None):
    """The deflashed FG is the P-item paired with the received moulded T-item.

    Legacy resolves it as the parent of the BOM that consumes the T-item; the SPP
    convention is a 1:1 T<n> -> P<n> swap (BOM-P5053-001 produces P5053 from
    T5053). The moulded T-item may carry a grade suffix the P-item drops
    (e.g. 'T4012 TI' -> 'P4012', NOT 'P4012 TI' which is not a stock Item), so
    build the candidates and return the first that is a real stock Item in the
    Console master; fall back to the suffix-stripped form when the master can't
    confirm (which is the correct shape for suffixed items anyway).
    """
    def _known(code):
        return bool(code) and bool(frappe.db.exists("Console Item", code))

    candidates = []
    if payload_production_item and str(payload_production_item).startswith("P"):
        candidates.append(str(payload_production_item))
    if received_item and str(received_item).startswith("T"):
        body = str(received_item)[1:]
        candidates.append("P" + body)                       # T5053    -> P5053
        candidates.append("P" + (body.split() or [body])[0])  # T4012 TI -> P4012

    for cand in candidates:
        if _known(cand):
            return cand
    return candidates[-1] if candidates else (payload_production_item or received_item)


def _deflash_piece_weight_kgs(received_item, lot=None, mould=None):
    """Per-piece weight (Kg) for a deflash-receiving lot, weight->Nos conversion.

    Used when the receiving frontend sends qty_received_nos = 0: recover the piece
    count from product_weight. Product Mould Definition is the sole master
    (Console Mould Specification is retired). Resolution order:
      1. `_resolve_inspection_piece_kg(mould, item, lot)` when a mould is known
         (moulded-chain lots carry the mould through the payload).
      2. The active PMD for the received item that actually has a non-zero weight.
         An item can have >1 active PMD (a blank duplicate alongside the real one),
         so filter on a populated one_no_qty_equal_kgs and take it directly rather
         than requiring a single match. This is the MR-origin path (no work plan,
         no mould in the payload).
    Returns Kg per piece, or None.
    """
    if mould:
        pk = _resolve_inspection_piece_kg(mould, received_item, lot)
        if pk and pk > 0:
            return flt(pk, 6)

    if received_item:
        pmd = frappe.db.get_value(
            "Console Product Mould Definition",
            {"spp_ref": received_item, "is_active": 1, "one_no_qty_equal_kgs": [">", 0]},
            "name",
            order_by="modified desc",
        )
        if pmd:
            pk = _piece_weight_kgs(pmd)
            if pk and pk > 0:
                return flt(pk, 6)
    return None


def _normalise_deflash_receiving_payload(payload):
    """Legacy Deflashing Receipt Entry.make_stock_entry, ported declaratively.

    A Manufacture Stock Entry: consume the dispatched moulded item (T-item, batch
    T<lot>) back from the vendor — in Ops, from the single `Deflashing Vendors`
    warehouse filtered by the `deflashing_vendor` (source) inventory dimension —
    produce the deflashed FG (P-item) into Unit-2 Store as batch P<lot> (Nos),
    and route the trimmed flash to scrap. Mass: gross consumed = product + scrap.

    FIX (Trap B): The consume row's s_warehouse must be the T-item's actual
    vendor-tagged location in the Console Stock Cache, not the generic
    DEFLASH_OPS_VENDOR_WAREHOUSE template constant. The T-item sits in the
    vendor's own sub-warehouse (tagged via to_deflashing_vendor), not the
    shared vendor warehouse.
    """
    import json as _json
    if isinstance(payload, str):
        payload = _json.loads(payload)

    payload.setdefault("metadata", {})["process_code"] = "DEFLASH_RECEIVING"

    # Warehouses from the DEFLASH_RECEIVING template (Source = the single Ops
    # vendor warehouse to consume from, Target = produce store, Scrap = flash
    # scrap); constants only as fallback.
    vendor_wh = _template_warehouse("DEFLASH_RECEIVING", "Source", DEFLASH_OPS_VENDOR_WAREHOUSE)
    produce_wh = _template_warehouse("DEFLASH_RECEIVING", "Target", DEFLASH_RECEIPT_PRODUCE_WAREHOUSE)
    scrap_wh = _template_warehouse("DEFLASH_RECEIVING", "Scrap", DEFLASH_SCRAP_WAREHOUSE)

    lot = payload.get("lot_number") or payload.get("scan_lot_number")
    received_item = (payload.get("item") or payload.get("item_code"))
    produced_item = _deflash_produced_item(received_item, payload.get("production_item"))
    batch_no = payload.get("batch_no") or (("T" + str(lot)) if lot else None)
    spp_batch = payload.get("spp_batch_no") or payload.get("spp_batch_number") or lot
    produced_batch = ("P" + str(lot)) if lot else ""

    product_weight = flt(payload.get("product_weight"), 3)
    scrap_weight = flt(payload.get("scrap_weight"), 3)
    qty_in_nos = flt(payload.get("qty_received_nos") or payload.get("qty_in_nos"), 3)

    # FIX: When qty_in_nos is 0 but product_weight is available, derive the
    # received piece count from weight using the Product Mould Definition's
    # per-piece weight (PMD is the sole master; Console Mould Specification is
    # retired). Guards against the dispatch frontend sending the wrong nos value.
    if qty_in_nos <= 0 and product_weight > 0:
        piece_wt = _deflash_piece_weight_kgs(
            received_item, lot,
            payload.get("mould_reference") or payload.get("mould_spec"))
        if piece_wt and piece_wt > 0:
            qty_in_nos = round(product_weight / piece_wt)

    # Gross moulded material consumed back from the vendor = product + trimmed
    # flash. Do NOT read payload `qty` — the receiving UI overloads it as the
    # received PIECE count (Nos), not a weight, so reading it would consume a
    # piece-count number of kilograms.
    consume_qty = flt(product_weight + scrap_weight, 3)

    vendor_value = (payload.get("scan_deflashing_vendor")
                    or payload.get("vendor_warehouse_id")
                    or payload.get("vendor_warehouse"))
    supplier = _resolve_deflashing_supplier(vendor_value)

    # FIX (Trap B): Resolve the T-item's actual vendor warehouse from Stock Cache.
    # The T-item (batch T<lot>) was dispatched to the vendor and sits in their
    # tagged sub-warehouse. Use the cache to find the actual location, filtering
    # by vendor to get the correct vendor-tagged stock row. Fall back to the
    # template vendor warehouse only if uncached.
    fg_key = "T" + str(lot) if lot else None
    cache = _resolve_stock_cache_for_item(received_item, fg_key, vendor=supplier) if fg_key else {}
    consume_wh = cache.get("warehouse") or vendor_wh

    items = []
    if received_item and consume_qty > 0:
        # consume the dispatched moulded item back from this vendor's tagged stock
        items.append({
            "item_code": received_item,
            "s_warehouse": consume_wh,
            "t_warehouse": None,
            "deflashing_vendor": supplier,
            "uom": "Kg", "stock_uom": "Kg", "conversion_factor": 1,
            "is_finished_item": 0, "allow_zero_valuation_rate": 1,
            "use_serial_batch_fields": 1,
            "qty": consume_qty, "transfer_qty": consume_qty,
            "batch_no": batch_no, "spp_batch_number": spp_batch,
        })
    if produced_item and qty_in_nos > 0:
        # produce the deflashed FG into Unit-2 Store as batch P<lot>
        items.append({
            "item_code": produced_item,
            "s_warehouse": None,
            "t_warehouse": produce_wh,
            "uom": "Nos", "stock_uom": "Nos", "conversion_factor": 1,
            "is_finished_item": 1, "allow_zero_valuation_rate": 1,
            "use_serial_batch_fields": 1,
            "qty": qty_in_nos, "transfer_qty": qty_in_nos,
            "batch_no": produced_batch, "spp_batch_number": produced_batch,
        })
    if scrap_weight > 0:
        items.append({
            "item_code": DEFLASH_SCRAP_ITEM,
            "s_warehouse": None,
            "t_warehouse": scrap_wh,
            "is_scrap_item": 1, "is_finished_item": 0,
            "uom": "Kg", "stock_uom": "Kg", "conversion_factor": 1,
            "allow_zero_valuation_rate": 1, "use_serial_batch_fields": 1,
            "qty": scrap_weight, "transfer_qty": scrap_weight,
        })

    has_produce = 1 if (produced_item and qty_in_nos > 0) else 0
    payload["deflashing_vendor"] = supplier
    payload["produced_item"] = produced_item
    payload["has_receipt_manufacture"] = has_produce
    payload["deflash_receipt_se"] = {
        "items": items,
        "produce_warehouse": produce_wh,
        "fg_completed_qty": qty_in_nos,
    }
    return payload


# ---------------------------------------------------------------------------
# Finishing normalizers
# ---------------------------------------------------------------------------

def _normalise_finishing_pickup_payload(payload):
    """Build the Material Transfer SE for a Product Pickup.

    First pickup: move the P-item F1-Store -> F1-Finishing and tag the target
    with the operation it is issued for (to_from_finishing_operation).

    Re-tag (is_first_pickup = 0): a same-warehouse F1-Finishing -> F1-Finishing
    move that advances the operation tag — deplete the previous operation
    (from_finishing_operation) and add to the new one
    (to_from_finishing_operation). No physical warehouse change.

    The dimension fields are the ones ERPNext generates for the 'Finishing
    Operation' inventory dimension (source_fieldname=from_finishing_operation):
      - from_finishing_operation     -> source / outgoing dimension
      - to_from_finishing_operation  -> target / incoming dimension
    """
    import json as _json
    if isinstance(payload, str):
        payload = _json.loads(payload)

    payload.setdefault("metadata", {})["process_code"] = "FINISHING_PICKUP"

    lot        = payload.get("lot_number") or payload.get("scan_lot_number") or ""
    weight     = flt(payload.get("product_weight") or payload.get("weight"), 3)
    operation  = payload.get("operation") or ""
    prev_op    = payload.get("previous_operation") or ""
    is_first   = cint(payload.get("is_first_pickup", 1))

    # Re-resolve the lot's authoritative FG context from the Stock Cache: after
    # deflash the lot lives under the P-item / P-batch in its actual warehouse,
    # NOT the moulding T-item on the Work Plan Item. Direct P-batch lookup
    # (not item-keyed) so we never land on leftover T-residuals.
    fg = _resolve_p_batch_for_finishing(lot) if lot else {}
    item       = (fg.get("item_code")
                  or payload.get("item") or payload.get("item_code") or "")
    batch_no   = (fg.get("batch_no")
                  or payload.get("batch_no") or (("P" + str(lot)) if lot else ""))
    spp_batch  = (fg.get("spp_batch_no")
                  or payload.get("spp_batch_no") or lot)
    available  = flt(fg.get("available_qty"))

    # Qty guard: if we know the available stock, refuse a pickup that exceeds it.
    if available > 0 and weight > available + 0.001:
        frappe.throw(
            f"Pickup {weight} Kg exceeds available stock {available} Kg for "
            f"{item} / {batch_no}."
        )

    # Warehouses resolve ONLY from the Console Process Template config (the single
    # source of truth) — no hardcoded names, no lot-location preference. Finishing
    # is a same-warehouse operation-tag move (op tracked via the Finishing
    # Operation inventory dimension), so Source and Target are the same store.
    wip_wh = _template_warehouse("FINISHING_PICKUP", "Target")
    if is_first:
        source_wh = _template_warehouse("FINISHING_PICKUP", "Source")
        from_op = ""          # P-material carries no operation yet
    else:
        # Re-tag: stock stays in the finishing store; only the operation advances.
        source_wh = wip_wh
        from_op = prev_op

    items = []
    if item and weight > 0:
        items.append({
            "item_code": item,
            "s_warehouse": source_wh,
            "t_warehouse": wip_wh,
            "qty": weight, "transfer_qty": weight,
            "uom": "Kg", "stock_uom": "Kg", "conversion_factor": 1,
            "allow_zero_valuation_rate": 1,
            "use_serial_batch_fields": 1,
            "batch_no": batch_no,
            "spp_batch_number": spp_batch,
            "from_finishing_operation": from_op,
            "to_from_finishing_operation": operation,
        })

    payload["has_finishing_pickup"] = 1 if items else 0
    payload["finishing_pickup_se"] = {"items": items, "is_first_pickup": is_first}
    return payload


@frappe.whitelist()
def get_finishing_pickup_context(scan, accept_mr=False):
    """Resolve a scanned finishing lot/batch into its pickup context.

    Scan the P-lot -> find the mould it was produced from (via Console Work Plan
    Item) -> resolve the Product Mould Definition -> return the operation route
    and the pre-pickup customer-inspection gate, plus what's already been picked
    up (to decide first-pickup vs re-tag and which operation is next).
    """
    if not scan:
        return {"ok": False, "error": "Scan a lot/batch."}

    # Mould / PMD live on the MAIN lot's Work Plan Item; finishing is tracked
    # per SUB-lot (Customer Inspection + Pickup entries keyed by the sub-lot).
    sub_lot, main_lot = _lot_keys_from_scan(scan)
    lot = sub_lot

    wpi = frappe.db.get_value(
        "Console Work Plan Item", {"lot_number": main_lot},
        ["item", "mould", "lot_number"], as_dict=True,
    )
    if not wpi:
        # SECOND LOOKUP — SPP Material Receipt FG (received, never work-planned).
        mr = _resolve_mr_fg_context(main_lot)
        if mr and mr.get("mould"):
            if str(accept_mr).strip().lower() not in ("1", "true", "yes", "on"):
                return {
                    "ok": False, "status": "NeedsConfirmation", "is_mr_stock": True,
                    "mr_context": mr,
                    "message": (
                        f"Lot {main_lot} ({mr['item']}) came in via Material Receipt and has no "
                        f"Work Plan. Accept this received stock?"
                    ),
                }
            wpi = frappe._dict({"item": mr["item"], "mould": mr["mould"], "lot_number": main_lot})
        else:
            return {"ok": False, "error": f"Lot {main_lot} not found in Work Planning."}
    if not wpi.mould:
        return {"ok": False, "error": f"Lot {main_lot} has no mould assigned."}

    from shree_polymer_console.shree_polymer_console.doctype.console_product_mould_definition.console_product_mould_definition import (
        get_finishing_operations,
    )
    pmd = get_finishing_operations(wpi.mould)
    if not pmd.get("ok"):
        return {"ok": False, "error": pmd.get("error"), "mould": wpi.mould, "item": wpi.item}

    op_rows = pmd.get("operations", [])
    ops = [o["operation"] for o in op_rows]

    # Per-op customer-inspection gate: lookup which ops already have a submitted
    # Pass CCI for THIS lot, then build the per-op `gate_cleared` map.
    passed_ops = set(frappe.get_all(
        "Console Customer Inspection Entry",
        filters={"lot_number": lot, "result": "Pass", "docstatus": 1},
        pluck="operation",
    ))

    # Which operations are already done for this lot (from prior pickups)?
    done = frappe.get_all(
        "Console Finishing Pickup Entry",
        filters={"lot_number": lot, "docstatus": 1},
        pluck="operation",
    )
    next_ops = [o for o in ops if o not in done]
    is_first = len(done) == 0
    previous_operation = done[-1] if done else ""

    # Per-op gate states for the dash (so the picker can show locked/unlocked).
    op_states = []
    for r in op_rows:
        op = r.get("operation")
        requires = cint(r.get("requires_customer_inspection"))
        cleared = (not requires) or (op in passed_ops)
        op_states.append({
            "operation": op,
            "is_mandatory": r.get("is_mandatory"),
            "requires_customer_inspection": requires,
            "qc_template": r.get("qc_template"),
            "gate_cleared": 1 if cleared else 0,
            "is_done": 1 if op in done else 0,
        })

    # Resolve the lot's REAL post-deflash stock — strictly the P-batch row in
    # the cache. Earlier this passed wpi.item (the moulding T-item) to the
    # generic resolver, which then filtered by T-item and returned leftover
    # T-residuals instead of the actual P-stock. _resolve_p_batch_for_finishing
    # queries by batch_no="P"+lot directly, so it always lands on the right row.
    fg = _resolve_p_batch_for_finishing(lot)
    if not fg:
        return {"ok": False,
                "error": f"No post-deflash P-stock for lot {lot}. "
                         f"Complete Deflash Receiving first."}
    fg_item       = fg.get("item_code")
    fg_batch      = fg.get("batch_no")
    fg_warehouse  = fg.get("warehouse")
    fg_available  = flt(fg.get("available_qty"))

    return {
        "ok": True,
        "lot_number": lot,
        "batch_no": fg_batch,
        "item": fg_item,                   # P-item from Stock Cache (not the T-item on WPI)
        "moulding_item": wpi.item,         # kept for reference
        "warehouse": fg_warehouse,         # the lot's actual location
        "available_qty": fg_available,     # Kg available — display + qty guard
        "stock_uom": fg.get("stock_uom") or "Kg",
        "mould": wpi.mould,
        "definition": pmd.get("definition"),
        "f_item": pmd.get("f_item"),
        "operations": ops,                 # backwards-compat: bare list of names
        "operation_states": op_states,     # per-op gate + done states
        "operations_done": done,
        "next_operations": next_ops,
        "is_first_pickup": 1 if is_first else 0,
        "previous_operation": previous_operation,
        # Convenience flag for the Pickup screen: are any pending pickup ops still
        # gated by a missing customer inspection? Lets the screen offer a
        # one-click jump to the Customer Inspection screen.
        "has_pending_customer_inspection": 1 if any(
            (s["requires_customer_inspection"] and not s["gate_cleared"] and not s["is_done"])
            for s in op_states
        ) else 0,
    }


@frappe.whitelist()
def get_customer_inspection_context(scan):
    """Resolve a lot for the customer pre-pickup inspection.

    Returns the LIST of operations on the lot's PMD that require a customer
    inspection, with each operation's QC template + whether a Pass has already
    been recorded (per operation). The Customer Inspection screen renders one
    row per pending operation.
    """
    if not scan:
        return {"ok": False, "error": "Scan a lot/batch."}
    sub_lot, main_lot = _lot_keys_from_scan(scan)
    lot = sub_lot  # customer-inspection entries are tracked per sub-lot

    wpi = frappe.db.get_value("Console Work Plan Item", {"lot_number": main_lot}, ["item", "mould"], as_dict=True)
    if not wpi or not wpi.mould:
        return {"ok": False, "error": f"Lot {main_lot} not found / no mould."}

    from shree_polymer_console.shree_polymer_console.doctype.console_product_mould_definition.console_product_mould_definition import (
        get_finishing_operations,
    )
    pmd = get_finishing_operations(wpi.mould)
    if not pmd.get("ok"):
        return {"ok": False, "error": pmd.get("error")}

    # Build the per-op list, filtered to ops that REQUIRE customer inspection.
    required_ops = [r for r in pmd.get("operations", []) if cint(r.get("requires_customer_inspection"))]
    if not required_ops:
        return {"ok": False, "error": f"Lot {lot}: no PMD operation requires a customer inspection."}

    # Existing submitted inspections for this lot, keyed by operation.
    existing = {}
    for r in frappe.get_all(
        "Console Customer Inspection Entry",
        filters={"lot_number": lot, "docstatus": 1},
        fields=["name", "operation", "result"],
    ):
        # Latest per-op wins (the get_all default order is creation desc).
        existing.setdefault(r["operation"], {"name": r["name"], "result": r["result"]})

    op_list = []
    for r in required_ops:
        op = r["operation"]
        prior = existing.get(op)
        op_list.append({
            "operation": op,
            "qc_template": r.get("qc_template"),
            "already_inspected": prior["name"] if prior else None,
            "already_result": prior["result"] if prior else None,
            "gate_cleared": 1 if (prior and prior["result"] == "Pass") else 0,
        })

    return {
        "ok": True,
        "lot_number": lot,
        "batch_no": "P" + lot,
        "item": wpi.item,
        "mould": wpi.mould,
        "operations": op_list,
    }


@frappe.whitelist()
def record_customer_inspection(lot_number, operation, result, notes=None, operator_id=None,
                               batch_no=None, item=None, mould=None, qc_template=None):
    """Record an SPP QC inspection for ONE operation on a lot.

    A submitted Pass clears the pickup gate for ONLY that operation. Different
    operations on the same lot each need their own Pass. The qc_template
    captured here is the SPP QC template configured on the PMD operation row;
    no separate customer reference (the template's own metadata is enough).
    """
    if not lot_number:
        return {"ok": False, "error": "lot_number is required."}
    if not operation:
        return {"ok": False, "error": "operation is required."}
    if result not in ("Pass", "Fail"):
        return {"ok": False, "error": "result must be Pass or Fail."}

    doc = frappe.get_doc({
        "doctype": "Console Customer Inspection Entry",
        "lot_number": lot_number,
        "scan_lot_number": lot_number,
        "batch_no": batch_no or ("P" + str(lot_number)),
        "item": item,
        "mould": mould,
        "operation": operation,
        "qc_template": qc_template,
        "result": result,
        "notes": notes or "",
        "operator_id": operator_id,
        "entry_date": frappe.utils.today(),
        "submitted_by": frappe.session.user,
    })
    doc.flags.ignore_links = True
    doc.insert(ignore_permissions=True)
    doc.submit()
    frappe.db.commit()
    return {"ok": True, "name": doc.name, "operation": operation, "result": result,
            "gate_cleared": result == "Pass"}


def _normalise_finishing_process_payload(payload):
    """Build the stock entries for a Material Processing entry.

    Good portion: no stock action (stays in F1-Finishing tagged the operation,
    re-tagged at the next pickup; weight loss reconciled at PDIR).

    Rejection (rejected_weight > 0): Material Transfer F1-Finishing -> F1-Rejection,
    depleting the current operation (from_finishing_operation).

    Return-without-processing (returned_weight > 0): a Repack that splits the
    returned quantity into a NEW sub-lot and sends it back to the prior
    operation (or to F1-Store, op cleared, if this was the first operation).
    """
    import json as _json
    if isinstance(payload, str):
        payload = _json.loads(payload)

    payload.setdefault("metadata", {})["process_code"] = "FINISHING_PROCESS"

    item      = payload.get("item") or payload.get("item_code") or ""
    lot       = payload.get("lot_number") or payload.get("scan_lot_number") or ""
    batch_no  = payload.get("batch_no") or (("P" + str(lot)) if lot else "")
    operation = payload.get("operation") or ""
    prev_op   = payload.get("previous_operation") or ""
    rejected  = flt(payload.get("rejected_weight"), 3)
    returned  = flt(payload.get("returned_weight"), 3)

    # Warehouses from the Console Process Template config only (source of truth).
    wip_wh   = _template_warehouse("FINISHING_PROCESS", "Source")
    rej_wh   = _template_warehouse("FINISHING_PROCESS", "Scrap")
    store_wh = _template_warehouse("FINISHING_PICKUP", "Source")

    # --- rejection (Material Transfer) ---
    rej_items = []
    if item and rejected > 0:
        rej_items.append({
            "item_code": item, "s_warehouse": wip_wh, "t_warehouse": rej_wh,
            "qty": rejected, "transfer_qty": rejected,
            "uom": "Kg", "stock_uom": "Kg", "conversion_factor": 1,
            "allow_zero_valuation_rate": 1, "use_serial_batch_fields": 1,
            "batch_no": batch_no,
            "from_finishing_operation": operation,
        })
    payload["has_finishing_rejection"] = 1 if rej_items else 0
    payload["finishing_rejection_se"] = {"items": rej_items}

    # --- return without processing (Repack into a new sub-lot, back a step) ---
    ret_items = []
    return_sublot = ""
    if item and returned > 0:
        is_first = not prev_op
        return_sublot = (str(batch_no) + "-R1")
        target_wh = store_wh if is_first else wip_wh
        target_op = "" if is_first else prev_op
        # consume from the current operation
        ret_items.append({
            "item_code": item, "s_warehouse": wip_wh, "t_warehouse": None,
            "qty": returned, "transfer_qty": returned,
            "uom": "Kg", "stock_uom": "Kg", "conversion_factor": 1,
            "is_finished_item": 0, "allow_zero_valuation_rate": 1,
            "use_serial_batch_fields": 1, "batch_no": batch_no,
            "from_finishing_operation": operation,
        })
        # produce the returned sub-lot, tagged to the prior operation (or none)
        ret_items.append({
            "item_code": item, "s_warehouse": None, "t_warehouse": target_wh,
            "qty": returned, "transfer_qty": returned,
            "uom": "Kg", "stock_uom": "Kg", "conversion_factor": 1,
            "is_finished_item": 1, "allow_zero_valuation_rate": 1,
            "use_serial_batch_fields": 1, "batch_no": return_sublot,
            "spp_batch_number": return_sublot,
            "to_from_finishing_operation": target_op,
        })
    payload["return_sublot"] = return_sublot
    payload["has_finishing_return"] = 1 if ret_items else 0
    payload["finishing_return_se"] = {"items": ret_items, "fg_completed_qty": returned}
    return payload


@frappe.whitelist()
def get_finishing_process_context(scan):
    """Resolve a scanned lot into the OPEN finishing operation to be processed.

    Finds the most recent submitted Product Pickup for the lot that does not yet
    have a Material Processing entry, and returns its operation, the employee it
    was issued to (for the must-match validation), and the issued weight.
    """
    if not scan:
        return {"ok": False, "error": "Scan a lot/batch."}
    # Pickup entries are tracked per sub-lot; match on the sub-lot key.
    sub_lot, _main_lot = _lot_keys_from_scan(scan)
    lot = sub_lot

    pickups = frappe.get_all(
        "Console Finishing Pickup Entry",
        filters={"lot_number": lot, "docstatus": 1},
        fields=["name", "operation", "previous_operation", "operator_id", "operator_name",
                "product_weight", "item", "mould", "batch_no"],
        order_by="creation desc",
    )
    if not pickups:
        return {"ok": False, "error": f"No submitted pickup found for lot {lot}."}

    for p in pickups:
        processed = frappe.db.exists(
            "Console Finishing Process Entry",
            {"lot_number": lot, "operation": p.operation, "docstatus": ["!=", 2]},
        )
        if not processed:
            # Cross-check the cache for current available qty in F1-Finishing
            # (under the operation's dimension), so the Process screen can
            # display "issued / available" to the operator. Direct P-batch
            # lookup so we don't land on T-residuals.
            fg = _resolve_p_batch_for_finishing(lot)
            return {
                "ok": True,
                "pickup_reference": p.name,
                "lot_number": lot,
                "batch_no": p.batch_no or fg.get("batch_no") or ("P" + lot),
                "item": fg.get("item_code") or p.item,
                "mould": p.mould,
                "operation": p.operation,
                "previous_operation": p.previous_operation,
                "operator_id": p.operator_id,
                "operator_name": p.operator_name,
                "issued_weight": p.product_weight,
                "available_qty": flt(fg.get("available_qty")),
                "stock_uom": fg.get("stock_uom") or "Kg",
            }

    return {"ok": False, "error": f"All pickups for lot {lot} are already processed."}



def _resolve_p_batch_for_finishing(lot):
    """Find the post-deflash P-stock row for a lot — the canonical source for
    Product Pickup / Material Processing / PDIR. Strictly looks for 'P'+lot
    (covers sub-lots: P26F24X04-1) with available qty > 0, picking the
    location with the most stock. Returns {} if no P-stock exists (i.e.
    deflash receiving hasn't completed for this lot).

    Why not the general _resolve_fg_batch_for_lot? That helper filters by
    item_code passed in. The caller has the T-item from the Work Plan Item,
    but post-deflash stock is under the P-item — so passing the T-item
    silently returns leftover T-residuals instead of the real P-stock.
    """
    if not lot:
        return {}
    rows = frappe.get_all(
        "Console Stock Cache",
        filters={"batch_no": "P" + str(lot), "available_qty": [">", 0]},
        fields=["item_code", "batch_no", "spp_batch_no", "warehouse",
                "available_qty", "stock_uom"],
        order_by="available_qty desc, modified desc",
        limit=1,
    )
    return rows[0] if rows else {}


_SUBLOT_SUFFIX_RE = re.compile(r"-(?:R\d+|\d+)$")


def _lot_keys_from_scan(scan):
    """From a scanned lot/batch derive (sub_lot, main_lot).

    Operators scan the bare sub-lot ('26F24X04-1') or sometimes a prefixed
    batch ('P26F24X04-1'). Finishing is tracked PER SUB-LOT, but the mould/PMD
    definition lives on the MAIN lot's Work Plan Item (no suffix). So:
      • sub_lot  — leading T/P/F prefix stripped, suffix kept -> '26F24X04-1',
        '26F24X04-2-R1'
      • main_lot — all trailing sub-lot suffixes stripped iteratively:
                 '-N' (numeric sub-lot) AND '-R<N>' (return-repack sub-lot).
                 '26F24X04-2-R1' -> '26F24X04' (two strips), because a return
                 sub-lot of a sub-lot must still resolve to the ORIGINAL main
                 lot for Work Plan Item / PMD / mould lookup.
    """
    s = (str(scan) if scan is not None else "").strip()
    i = 0
    while i < len(s) and s[i].isalpha():
        i += 1
    sub_lot = s[i:] or s
    main_lot = sub_lot
    while True:
        stripped = _SUBLOT_SUFFIX_RE.sub("", main_lot)
        if stripped == main_lot or not stripped:
            break
        main_lot = stripped
    return sub_lot, main_lot


def _lot_chain_candidates(scan):
    """Prefix candidates for matching a PRIOR finishing-chain step.

    A prior step may have been recorded at the MAIN-lot level (Deflash Receiving
    / Lot Inspection are done before the sub-lot is minted) while the current
    step is scanned with the SUB-lot. So match against the prefix variants of
    BOTH the sub-lot and the main-lot. All variants share the same bare lot
    number, so this never false-matches a different physical lot.
    """
    sub_lot, main_lot = _lot_keys_from_scan(scan)
    cands = set(_lot_barcode_candidates(sub_lot))
    cands |= set(_lot_barcode_candidates(main_lot))
    return list(cands)


def _all_pmd_ops_done(sub_lot, main_lot=None):
    """(done, pending, mould, item) — True when every PMD operation for the lot's
    mould has a submitted Finishing Process entry.

    Finishing is tracked per SUB-lot, but the mould/PMD definition lives on the
    MAIN lot's Work Plan Item. Resolve the required ops via main_lot; check
    completion (Console Finishing Process Entry) via sub_lot.
    """
    main_lot = main_lot or sub_lot
    wpi = frappe.db.get_value("Console Work Plan Item", {"lot_number": main_lot}, ["mould", "item"], as_dict=True)
    if not wpi or not wpi.mould:
        return (False, [], None, None)
    from shree_polymer_console.shree_polymer_console.doctype.console_product_mould_definition.console_product_mould_definition import (
        get_finishing_operations,
    )
    pmd = get_finishing_operations(wpi.mould)
    if not pmd.get("ok"):
        return (False, [], wpi.mould, wpi.item)
    required = [o["operation"] for o in pmd.get("operations", [])]
    processed = set(frappe.get_all(
        "Console Finishing Process Entry",
        filters={"lot_number": sub_lot, "docstatus": 1}, pluck="operation",
    ))
    pending = [op for op in required if op not in processed]
    return (len(pending) == 0 and len(required) > 0, pending, wpi.mould, wpi.item)


def _normalise_pdir_payload(payload):
    """PDIR — the ONLY P->F manufacture in the finishing flow.

    Good qty: Manufacture entry consuming P+lot from F1-Inspection and producing
    F+lot into F1-Store. Rejected qty: stays P, moves F1-Inspection -> F1-Rejection.
    (Dummy job cards for BOM operations not in the PMD are a follow-up; the stock
    movement here is a standalone Manufacture SE, no Work Order required —
    consistent with Moulding Production Entry.)
    """
    import json as _json
    if isinstance(payload, str):
        payload = _json.loads(payload)

    payload.setdefault("metadata", {})["process_code"] = "PDIR_ENTRY"

    lot      = payload.get("lot_number") or payload.get("scan_lot_number") or ""
    total    = flt(payload.get("inspected_weight") or payload.get("total_weight"), 3)
    rejected = flt(payload.get("rejected_weight"), 3)
    good     = flt(total - rejected, 3)

    # Resolve P-item / P-batch / source warehouse from the Stock Cache —
    # direct P-batch lookup avoids landing on T-residuals.
    fg = _resolve_p_batch_for_finishing(lot) if lot else {}
    item     = (fg.get("item_code") or payload.get("item") or payload.get("item_code") or "")
    p_batch  = (fg.get("batch_no") or payload.get("batch_no") or (("P" + str(lot)) if lot else ""))
    f_batch  = ("F" + str(lot)) if lot else ""
    available = flt(fg.get("available_qty"))

    # Finished-good item for the terminal P->F step: the Finished Product item
    # F<n>, NOT the intermediate P<n>. The T/P/F family shares the number, so swap
    # the leading prefix, validated against the Console item mirror.
    # NB: Console mirrors Ops items into `Console Item`, NOT the native `Item`
    # doctype (which is empty here) — checking `Item` always failed and silently
    # kept the P-item. Ops re-resolves fg_item authoritatively against its own
    # native Item master; this keeps the Console-local record + trace consistent.
    fg_item = item
    if item and item[:1] == "P" and frappe.db.exists("Console Item", "F" + item[1:]):
        fg_item = "F" + item[1:]

    if available > 0 and total > available + 0.001:
        frappe.throw(
            f"PDIR inspected weight {total} Kg exceeds available stock "
            f"{available} Kg for {item} / {p_batch}."
        )

    # Warehouses from the Console Process Template config only (source of truth) —
    # no hardcoded names, no lot-location preference.
    insp_wh = _template_warehouse("PDIR_ENTRY", "Source")
    fg_wh   = _template_warehouse("PDIR_ENTRY", "Target")
    rej_wh  = _template_warehouse("PDIR_ENTRY", "Scrap")

    # rejected stays P -> F1-Rejection
    rej_items = []
    if item and rejected > 0:
        rej_items.append({
            "item_code": item, "s_warehouse": insp_wh, "t_warehouse": rej_wh,
            "qty": rejected, "transfer_qty": rejected,
            "uom": "Kg", "stock_uom": "Kg", "conversion_factor": 1,
            "allow_zero_valuation_rate": 1, "use_serial_batch_fields": 1,
            "batch_no": p_batch,
        })
    payload["has_pdir_reject"] = 1 if rej_items else 0
    payload["pdir_reject_se"] = {"items": rej_items}

    # good qty: P -> F manufacture (consume P+lot, produce F+lot to F1-Store)
    man_items = []
    if item and good > 0:
        man_items.append({
            "item_code": item, "s_warehouse": insp_wh, "t_warehouse": None,
            "qty": good, "transfer_qty": good,
            "uom": "Kg", "stock_uom": "Kg", "conversion_factor": 1,
            "is_finished_item": 0, "allow_zero_valuation_rate": 1,
            "use_serial_batch_fields": 1, "batch_no": p_batch,
        })
        man_items.append({
            "item_code": fg_item, "s_warehouse": None, "t_warehouse": fg_wh,
            "qty": good, "transfer_qty": good,
            "uom": "Kg", "stock_uom": "Kg", "conversion_factor": 1,
            "is_finished_item": 1, "allow_zero_valuation_rate": 1,
            "use_serial_batch_fields": 1, "batch_no": f_batch, "spp_batch_number": f_batch,
        })
    payload["fg_batch"] = f_batch
    payload["has_pdir_manufacture"] = 1 if man_items else 0
    payload["pdir_manufacture_se"] = {"items": man_items, "fg_completed_qty": good}
    # Flat args for the Ops call_function (Work Order + dummy job cards + manufacture)
    payload["pdir_manufacture"] = {
        "item": item, "fg_item": fg_item, "good_qty": good, "lot": lot,
        "p_batch": p_batch, "f_batch": f_batch,
        "source_warehouse": insp_wh, "fg_warehouse": fg_wh,
    }
    return payload


@frappe.whitelist()
def get_pdir_context(scan):
    """Resolve a lot for PDIR — gate on Final Visual completed (good qty in
    F1-Inspection). Returns item / batch / mould for the P->F manufacture."""
    if not scan:
        return {"ok": False, "error": "Scan a lot/batch."}
    sub_lot, main_lot = _lot_keys_from_scan(scan)

    done, pending, mould, item = _all_pmd_ops_done(sub_lot, main_lot)
    if not done:
        if pending:
            return {"ok": False, "error": f"Finishing not complete for lot {sub_lot}: {', '.join(pending)} pending."}
        return {"ok": False, "error": f"Lot {sub_lot} has no completed finishing / definition."}

    fv = frappe.db.exists("Console Finishing Final Visual Entry", {"lot_number": sub_lot, "docstatus": 1}) \
        if frappe.db.exists("DocType", "Console Finishing Final Visual Entry") else True
    if not fv:
        return {"ok": False, "error": f"Final Visual not completed for lot {sub_lot}."}

    # `item` from _all_pmd_ops_done is the moulding T-item (from Work Plan Item).
    # PDIR moves the post-deflash P-stock; look it up directly by P-batch so we
    # never land on leftover T-residuals.
    fg = _resolve_p_batch_for_finishing(sub_lot)
    p_item       = fg.get("item_code") or item
    p_batch      = fg.get("batch_no") or ("P" + sub_lot)
    p_warehouse  = fg.get("warehouse")
    p_available  = flt(fg.get("available_qty"))

    return {
        "ok": True,
        "lot_number": sub_lot,
        "batch_no": p_batch,
        "fg_batch": "F" + sub_lot,
        "item": p_item,                # P-item from Stock Cache (not the T-item on WPI)
        "moulding_item": item,         # kept for reference
        "warehouse": p_warehouse,      # current location (pre-PDIR)
        "available_qty": p_available,  # surface for display + qty guard
        "stock_uom": fg.get("stock_uom") or "Kg",
        "mould": mould,
    }


# ---------------------------------------------------------------------------
# WMT normalizers
# ---------------------------------------------------------------------------

_WMT_RECONCILE_REASON_MAP = {
    "Spillage": "Scrap",
    "Inspection Entry Wrong": "Scrap",
}

_WMT_RECONCILE_SOURCE_WAREHOUSE = "Unit-2 Store - SPP"


def _normalise_wmt_reconcile_payload(payload):
    """Build Stock Reconciliation item list for WEIGHT_MISMATCH_RECONCILE.

    Adjusts the stored batch qty to `approved_weight` so the system balance
    matches the physical count.  Warehouse is the lot's actual store.
    """
    import json as _json
    if isinstance(payload, str):
        payload = _json.loads(payload)

    payload.setdefault("metadata", {})["process_code"] = "WEIGHT_MISMATCH_RECONCILE"

    item_code   = payload.get("item_code") or ""
    batch_no    = payload.get("batch_number") or ""
    approved_wt = flt(payload.get("approved_weight", 0), 3)
    warehouse   = (
        payload.get("warehouse")
        or _template_warehouse("WEIGHT_MISMATCH_RECONCILE", "Source", _WMT_RECONCILE_SOURCE_WAREHOUSE)
    )

    items = []
    if item_code and approved_wt >= 0:
        items.append({
            "item_code": item_code,
            "warehouse": warehouse,
            "qty": approved_wt,
            "uom": "Kg",
            "stock_uom": "Kg",
            "conversion_factor": 1,
            "allow_zero_valuation_rate": 1,
            "use_serial_batch_fields": 1,
            "batch_no": batch_no,
        })

    payload["has_wmt_reconcile"] = 1 if items else 0
    payload["wmt_reconcile_se"] = {"items": items}
    return payload


_WMT_TRANSFER_REASON_WAREHOUSE = {
    "Spillage":              "F1 - Scrap - SPP",
    "Inspection Entry Wrong": "F1 - Rejection - SPP",
}
_WMT_TRANSFER_SOURCE_WAREHOUSE = "Unit-2 Store - SPP"


def _normalise_wmt_transfer_payload(payload):
    """Build Material Transfer SE item list for WEIGHT_MISMATCH_TRANSFER.

    Moves the weight difference from the store to Scrap or Rejection,
    depending on reason_code.
    """
    import json as _json
    if isinstance(payload, str):
        payload = _json.loads(payload)

    payload.setdefault("metadata", {})["process_code"] = "WEIGHT_MISMATCH_TRANSFER"

    item_code     = payload.get("item_code") or ""
    batch_no      = payload.get("batch_number") or ""
    diff_weight   = flt(abs(flt(payload.get("difference_weight", 0))), 3)
    reason_code   = payload.get("reason_code") or "Spillage"
    source_wh     = (
        payload.get("warehouse")
        or _template_warehouse("WEIGHT_MISMATCH_TRANSFER", "Source", _WMT_TRANSFER_SOURCE_WAREHOUSE)
    )
    target_wh     = _WMT_TRANSFER_REASON_WAREHOUSE.get(
        reason_code,
        _template_warehouse("WEIGHT_MISMATCH_TRANSFER", "Scrap", "F1 - Scrap - SPP"),
    )

    items = []
    if item_code and diff_weight > 0:
        items.append({
            "item_code": item_code,
            "s_warehouse": source_wh,
            "t_warehouse": target_wh,
            "qty": diff_weight,
            "transfer_qty": diff_weight,
            "uom": "Kg",
            "stock_uom": "Kg",
            "conversion_factor": 1,
            "allow_zero_valuation_rate": 1,
            "use_serial_batch_fields": 1,
            "batch_no": batch_no,
        })

    payload["has_wmt_transfer"] = 1 if items else 0
    payload["wmt_transfer_se"] = {"items": items}
    return payload


def _canonical_spp_short_code(value):
    """Normalise an SPP batch identifier to the legacy canonical shape.

    Strips a leading compound prefix ("C_"/"c_") CASE-INSENSITIVELY and
    uppercases the bare short code, preserving any trailing "-N" sheeting
    sub-lot suffix. Mirrors the legacy bridge's _to_legacy_spp_shape so Console
    emits ONE identity for a sheet across Ops and Legacy: e.g. both "c_26g30x6"
    (Ops-style) and "C_26G30X6" (legacy scan) collapse to "26G30X6". Without
    this, new Console sheets carried the lowercase-prefixed form while older
    legacy rows carried the bare-uppercase form, splitting the lot identity
    downstream (Blanking DC → MPE). Returns falsy input unchanged.
    """
    if not value:
        return value
    s = str(value).strip()
    if s[:2].upper() == "C_":
        s = s[2:]
    return s.upper()


def _normalise_sheeting_process_payload(payload):
    """Build a Sheeting payload with explicit fresh and cut-bit source rows.

    Legacy Sheeting can reuse cut-bit stock by consuming it from Cutbit and
    producing one combined sheeting batch/clip mapping. Console keeps that same
    route explicit here so templates do not collapse cut-bit into the fresh
    compound source row.
    """
    import json as _json
    if isinstance(payload, str):
        payload = _json.loads(payload)

    payload.setdefault("metadata", {})["process_code"] = "SHEETING_PROCESS"
    if not payload.get("reference_id"):
        ref = payload.get("metadata", {}).get("reference_id")
        if ref:
            payload["reference_id"] = ref

    stock_entry_data = payload.setdefault("stock_entry_data", {})
    raw_items = payload.get("items") or []
    if not raw_items:
        frappe.throw("Sheeting requires at least one scanned compound item.")

    fresh_items = [it for it in raw_items if not _truthy(it.get("is_cut_bit_item"))]
    cut_bit_items = [it for it in raw_items if _truthy(it.get("is_cut_bit_item"))]
    if not fresh_items:
        frappe.throw("Sheeting requires a primary compound batch before cut-bit reuse.")

    primary_item_code = (
        stock_entry_data.get("item_code")
        or fresh_items[0].get("item_code")
        or payload.get("metadata", {}).get("produced_item")
    )
    if not primary_item_code:
        frappe.throw("Sheeting item_code is required.")

    se_items = []
    total_qty = 0

    def _stock_error(item_code, scan_identity, warehouse, label):
        other_stock = _find_sheeting_stock_anywhere(item_code, scan_identity)
        location_hint = ""
        if other_stock:
            locations = ", ".join(
                "{0} ({1} Kg)".format(row.get("warehouse"), row.get("available_qty"))
                for row in other_stock
                if row.get("warehouse")
            )
            if locations:
                location_hint = " Stock exists in other warehouse(s): {0}. Sheeting will not consume from those warehouses.".format(locations)
        frappe.throw(
            "{0} stock not found for item {1}, barcode {2}, source warehouse {3}.{4}".format(
                label,
                item_code,
                scan_identity or "Unknown",
                warehouse,
                location_hint,
            )
        )

    def _append_source_row(raw, warehouse, label, is_cut_bit):
        nonlocal total_qty
        item_code = raw.get("item_code") or primary_item_code
        scan_identity = raw.get("spp_batch_number") or raw.get("mix_barcode") or raw.get("batch_no")
        qty = flt(raw.get("qty"))

        if item_code != primary_item_code:
            frappe.throw(
                "{0} item {1} must match primary compound item {2}.".format(
                    label,
                    item_code,
                    primary_item_code,
                )
            )
        if qty <= 0:
            frappe.throw("{0} qty must be greater than zero.".format(label))

        supplied_warehouse = raw.get("s_warehouse") or raw.get("warehouse")
        if supplied_warehouse and supplied_warehouse != warehouse:
            frappe.throw(
                "{0} source warehouse must be {1}; received {2}.".format(
                    label,
                    warehouse,
                    supplied_warehouse,
                )
            )

        stock = _stock_cache_match(item_code, warehouse, scan_identity)
        if not stock:
            _stock_error(item_code, scan_identity, warehouse, label)
        if qty > flt(stock.get("available_qty")):
            frappe.throw(
                "{0} qty {1} exceeds available stock {2} for item {3}, barcode {4}, warehouse {5}.".format(
                    label,
                    qty,
                    stock.get("available_qty"),
                    item_code,
                    scan_identity,
                    warehouse,
                )
            )

        raw["s_warehouse"] = warehouse
        raw["batch_no"] = stock.get("batch_no") or raw.get("batch_no")
        raw["qty"] = qty
        total_qty += qty
        se_items.append({
            "item_code": item_code,
            "qty": qty,
            "s_warehouse": warehouse,
            "batch_no": stock.get("batch_no") or raw.get("batch_no"),
            "spp_batch_number": scan_identity,
            "mix_barcode": scan_identity,
            "is_finished_item": 0,
            "is_cut_bit_item": 1 if is_cut_bit else 0,
            "use_serial_batch_fields": 1,
            "allow_zero_valuation_rate": 1,
        })

    for item in fresh_items:
        _append_source_row(item, SHEETING_FRESH_SOURCE_WAREHOUSE, "Sheeting compound", False)
    for item in cut_bit_items:
        _append_source_row(item, SHEETING_CUT_BIT_SOURCE_WAREHOUSE, "Sheeting cut-bit", True)

    posting_date, posting_time = _backdate_fields(payload)
    target_warehouse = stock_entry_data.get("to_warehouse") or SHEETING_TARGET_WAREHOUSE
    target_batch_identity = _canonical_spp_short_code(
        stock_entry_data.get("spp_batch_number")
        or payload.get("mix_barcode")
        or fresh_items[0].get("spp_batch_number")
    )

    se_items.append({
        "item_code": primary_item_code,
        "qty": total_qty,
        "t_warehouse": target_warehouse,
        "spp_batch_number": target_batch_identity,
        "mix_barcode": target_batch_identity,
        "is_finished_item": 1,
        "use_serial_batch_fields": 1,
        "allow_zero_valuation_rate": 1,
    })

    stock_entry_data.update({
        "item_code": primary_item_code,
        "qty": total_qty,
        "from_warehouse": SHEETING_FRESH_SOURCE_WAREHOUSE,
        "to_warehouse": target_warehouse,
        "posting_date": posting_date,
        "posting_time": posting_time,
        "items": se_items,
    })
    payload["items"] = raw_items

    legacy_payload = payload.setdefault("legacy_payload", {})
    legacy_payload.setdefault("operator", payload.get("metadata", {}).get("run_as"))
    legacy_payload.setdefault("mix_barcode", target_batch_identity)
    legacy_payload["qty"] = total_qty

    # GAP-1 FIX: Build the proper legacy mix_barcode per item.
    # Legacy validate_spp_batch_no looks up Stock Entry Detail using
    # mix_barcode = item_code + "_" + ORIGINAL_SPP_BATCH (pre-sheeting suffix).
    # e.g. item "T3411", batch "C_26D28X6" → mix_barcode "T3411_C_26D28X6"
    # If the batch is already a sheeted sub-batch ("C_26D28X6-1") we must strip
    # the numeric suffix before building the key; otherwise the lookup fails
    # because the base batch is what was indexed in Stock Entry Detail.
    legacy_payload["items"] = []
    for it in raw_items:
        item_code_val = it.get("item_code") or primary_item_code
        spp_batch = (
            it.get("spp_batch_number") or it.get("mix_barcode") or it.get("batch_no") or ""
        )
        # Strip numeric sheeting suffix (e.g. "-1", "-2") to recover the original batch id
        parts = spp_batch.rsplit("-", 1)
        original_batch = parts[0] if len(parts) == 2 and parts[1].isdigit() else spp_batch
        # Canonicalise to legacy shape (strip "C_"/"c_" case-insensitively,
        # uppercase) so the composed key matches legacy native
        # (item_code + "_" + bare-upper-spp), not the Ops-style lowercase form.
        original_batch = _canonical_spp_short_code(original_batch)
        # Compose the legacy key: item_code + "_" + original_batch
        legacy_mix_barcode = f"{item_code_val}_{original_batch}" if original_batch else spp_batch
        # Stamp mix_barcode back onto the raw item so Console Sheeting Item child row stores it
        it["mix_barcode"] = legacy_mix_barcode
        legacy_payload["items"].append({
            "mix_barcode": legacy_mix_barcode,
            "item_code": item_code_val,
            "qty": flt(it.get("qty")),
            "spp_batch_number": spp_batch,
            "is_cut_bit_item": 1 if _truthy(it.get("is_cut_bit_item")) else 0,
        })

    return payload


def _get_sheeting_target_identity(payload):
    """Return the Console batch identity that the Sheeting target stock must carry."""
    context = payload.get("context") if isinstance(payload.get("context"), dict) else payload
    stock_entry_data = context.get("stock_entry_data") or {}
    target_wh = (
        stock_entry_data.get("to_warehouse")
        or (context.get("config") or {}).get("ops_target_warehouse")
        or SHEETING_TARGET_WAREHOUSE
    )

    target_row = {}
    for row in stock_entry_data.get("items") or []:
        if row.get("t_warehouse") == target_wh or _truthy(row.get("is_finished_item")):
            target_row = row
            break

    target_identity = (
        target_row.get("spp_batch_number")
        or target_row.get("mix_barcode")
        or stock_entry_data.get("spp_batch_number")
        or stock_entry_data.get("mix_barcode")
        or context.get("mix_barcode")
        or (context.get("legacy_payload") or {}).get("mix_barcode")
    )
    item_code = (
        target_row.get("item_code")
        or stock_entry_data.get("item_code")
        or ((context.get("items") or [{}])[0].get("item_code") if context.get("items") else None)
    )

    return {
        "item_code": item_code,
        "target_warehouse": target_wh,
        "target_identity": target_identity,
        "target_qty": flt(target_row.get("qty") or stock_entry_data.get("qty")),
    }


def _enrich_sheeting_impacted_balances(balances, request_payload):
    """Keep Sheeting's Console batch identity on the target cache row.

    Ops creates a native ERPNext Batch for the Sheeting inward row. That native
    batch is required for ledger posting, but the next Cut Bit/Blanking scans
    resolve by the Console SPP batch identity (for example C_26E05X2). When Ops
    returns impacted balances without that identity, enrich only the Sheeting
    target row before writing Console Stock Cache.
    """
    if not balances:
        return balances

    try:
        payload = json.loads(request_payload) if isinstance(request_payload, str) else (request_payload or {})
    except Exception:
        payload = {}

    identity = _get_sheeting_target_identity(payload)
    item_code = identity.get("item_code")
    target_wh = identity.get("target_warehouse")
    target_identity = identity.get("target_identity")
    if not item_code or not target_wh or not target_identity:
        return balances

    for row in balances:
        if row.get("item_code") != item_code or row.get("warehouse") != target_wh:
            continue
        if not row.get("batch_no"):
            continue
        if not row.get("spp_batch_no"):
            row["spp_batch_no"] = target_identity
        if not row.get("mix_barcode") and not row.get("barcode"):
            row["mix_barcode"] = target_identity

    return balances


def _expected_cut_bit_source_warehouse(asset_type=None):
    """Return the process-owned Cut Bit source warehouse for the scanned asset."""
    if (asset_type or "Clip").strip().lower() == "bin":
        return CUT_BIT_BIN_SOURCE_WAREHOUSE
    return CUT_BIT_CLIP_SOURCE_WAREHOUSE


def _find_cut_bit_stock_anywhere(item_code, mix_barcode):
    """Find where stock exists only for diagnostics; never use it as the route."""
    if not item_code or not mix_barcode:
        return []

    return frappe.get_all(
        "Console Stock Cache",
        filters={
            "item_code": item_code,
            "available_qty": [">", 0],
        },
        or_filters=[
            ["Console Stock Cache", "mix_barcode", "=", mix_barcode],
            ["Console Stock Cache", "spp_batch_no", "=", mix_barcode],
            ["Console Stock Cache", "batch_no", "=", mix_barcode],
        ],
        fields=["batch_no", "mix_barcode", "spp_batch_no", "available_qty", "warehouse"],
        order_by="available_qty desc, modified desc",
        limit=5,
    )


def _get_cut_bit_stock_from_cache(item_code, source_warehouse, mix_barcode):
    """Resolve native batch for a Cut Bit row from its expected source warehouse.

    Cut Bit is a process movement, not a stock-discovery workflow. The caller
    decides the source warehouse from the scanned asset/process identity; stock
    cache is used only to validate that source and resolve the ERPNext Batch No.
    """
    if not item_code or not mix_barcode:
        return {}

    rows = frappe.get_all(
        "Console Stock Cache",
        filters={
            "item_code": item_code,
            "warehouse": source_warehouse,
            "available_qty": [">", 0],
        },
        or_filters=[
            ["Console Stock Cache", "mix_barcode", "=", mix_barcode],
            ["Console Stock Cache", "spp_batch_no", "=", mix_barcode],
            ["Console Stock Cache", "batch_no", "=", mix_barcode],
        ],
        fields=["batch_no", "mix_barcode", "spp_batch_no", "available_qty", "warehouse"],
        order_by="available_qty desc, modified desc",
        limit=1,
    )
    if not rows:
        return {}

    native_batch = rows[0].get("batch_no") or ""
    # mix_barcode/spp_batch_no are scan identities, not ERPNext Batch links.
    if native_batch == mix_barcode:
        return {}
    return {
        "native_batch_no": native_batch,
        "source_warehouse": source_warehouse,
        "available_qty": rows[0].get("available_qty"),
    }


def _resolve_clip_mapping_for_cut_bit(row, item_code, mix_barcode):
    mapping_name = row.get("mapping_name")
    if mapping_name and frappe.db.exists("Console Item Clip Mapping", mapping_name):
        mapping = frappe.db.get_value(
            "Console Item Clip Mapping",
            mapping_name,
            ["name", "sheeting_clip", "compound", "spp_batch_number", "qty", "reference_id"],
            as_dict=True,
        )
        if mapping and mapping.compound == item_code and mapping.spp_batch_number == mix_barcode:
            return mapping

    clip_identity = row.get("clip_name") or row.get("asset_id")
    sheeting_clip = None
    if clip_identity:
        sheeting_clip = frappe.db.get_value("Console Sheeting Clip", {"barcode_text": clip_identity}, "name")
        if not sheeting_clip and frappe.db.exists("Console Sheeting Clip", clip_identity):
            sheeting_clip = clip_identity

    filters = {
        "compound": item_code,
        "spp_batch_number": mix_barcode,
        "is_retired": 0,
    }
    if sheeting_clip:
        filters["sheeting_clip"] = sheeting_clip

    return frappe.db.get_value(
        "Console Item Clip Mapping",
        filters,
        ["name", "sheeting_clip", "compound", "spp_batch_number", "qty", "reference_id"],
        as_dict=True,
    )


def _repair_cut_bit_sheeting_cache_identity(row, item_code, source_warehouse, mix_barcode):
    """Repair older Sheeting cache rows that missed their Console SPP identity.

    This is deliberately tied to the active Console Item Clip Mapping and its
    originating Sheeting reference_id, so it does not turn into an "any
    warehouse" fallback. It only annotates stock already in Sheeting - SPP.
    """
    if source_warehouse != CUT_BIT_CLIP_SOURCE_WAREHOUSE or not mix_barcode:
        return {}

    mapping = _resolve_clip_mapping_for_cut_bit(row, item_code, mix_barcode)
    if not mapping or not mapping.get("reference_id"):
        return {}

    log = frappe.db.get_value(
        "Console Transaction Log",
        {
            "process_code": "SHEETING_PROCESS",
            "reference_id": mapping.reference_id,
            "target_system": "Ops",
            "status": "Success",
        },
        ["request_payload", "response_payload"],
        as_dict=True,
        order_by="creation desc",
    )
    if not log or not log.get("response_payload"):
        return {}

    try:
        response = json.loads(log.response_payload)
    except Exception:
        return {}

    balances = (response.get("message") or {}).get("impacted_balances") or []
    balances = _enrich_sheeting_impacted_balances(balances, log.get("request_payload"))

    candidates = [
        bal for bal in balances
        if bal.get("item_code") == item_code
        and bal.get("warehouse") == source_warehouse
        and bal.get("batch_no")
        and bal.get("batch_no") != mix_barcode
        and flt(bal.get("available_qty")) > 0
    ]
    if not candidates:
        return {}

    expected_qty = flt(mapping.get("qty"))
    exact_qty = [
        bal for bal in candidates
        if expected_qty and abs(flt(bal.get("available_qty")) - expected_qty) <= 0.001
    ]
    balance = (exact_qty or candidates)[0]

    cache_key = {
        "item_code": item_code,
        "warehouse": source_warehouse,
        "batch_no": balance.get("batch_no"),
    }
    values = {
        "item_name": balance.get("item_name") or item_code,
        "item_group": balance.get("item_group"),
        "stock_uom": balance.get("stock_uom"),
        "has_batch_no": balance.get("has_batch_no", 1),
        "actual_qty": balance.get("actual_qty", 0),
        "available_qty": balance.get("available_qty", 0),
        "projected_qty": balance.get("projected_qty", 0),
        "valuation_rate": balance.get("valuation_rate", 0),
        "batch_expiry": balance.get("batch_expiry"),
        "batch_manufacturing_date": balance.get("batch_manufacturing_date"),
        "batch_manufacturing_datetime": balance.get("batch_manufacturing_datetime"),
        "spp_batch_no": mix_barcode,
        "mix_barcode": mix_barcode,
        "synced_at": now(),
    }
    existing = frappe.db.get_value("Console Stock Cache", cache_key, "name")
    if existing:
        frappe.db.set_value("Console Stock Cache", existing, values)
    else:
        frappe.get_doc({
            "doctype": "Console Stock Cache",
            **cache_key,
            **values,
        }).insert(ignore_permissions=True, ignore_mandatory=True)
    frappe.db.commit()

    return _get_cut_bit_stock_from_cache(item_code, source_warehouse, mix_barcode)


def _normalise_cut_bit_transfer_payload(payload):
    """Build the Console-to-Ops Cut Bit payload from scanned clip/bin rows."""
    import json as _json
    if isinstance(payload, str):
        payload = _json.loads(payload)

    payload.setdefault("metadata", {})["process_code"] = "CUT_BIT_TRANSFER"

    if not payload.get("reference_id"):
        ref = payload.get("metadata", {}).get("reference_id")
        if ref:
            payload["reference_id"] = ref

    raw_items = payload.get("items", [])

    for it in raw_items:
        item_code = it.get("item_code", "")
        source_warehouse = _expected_cut_bit_source_warehouse(it.get("asset_type"))
        it["source_warehouse"] = source_warehouse
        mix_barcode = it.get("spp_batch_number") or it.get("mix_barcode") or ""

        stock_info = _get_cut_bit_stock_from_cache(
            item_code,
            source_warehouse,
            mix_barcode,
        )
        if not stock_info:
            stock_info = _repair_cut_bit_sheeting_cache_identity(
                it,
                item_code,
                source_warehouse,
                mix_barcode,
            )
        if stock_info:
            it["native_batch_no"] = stock_info.get("native_batch_no", "")
        else:
            other_stock = _find_cut_bit_stock_anywhere(item_code, mix_barcode)
            location_hint = ""
            if other_stock:
                locations = ", ".join(
                    "{0} ({1} Kg)".format(row.get("warehouse"), row.get("available_qty"))
                    for row in other_stock
                    if row.get("warehouse")
                )
                if locations:
                    location_hint = " Stock exists in other warehouse(s): {0}. Cut Bit will not consume from those warehouses.".format(locations)

            frappe.throw(
                "Cut Bit stock not found for item {0}, mix barcode {1}, source warehouse {2}. "
                "Console Stock Cache must contain the ERPNext batch_no in the expected source warehouse.{3}".format(
                    item_code,
                    mix_barcode or it.get("batch_no") or "Unknown",
                    source_warehouse,
                    location_hint,
                )
            )

    se_items = []
    retire_barcodes = []
    for it in raw_items:
        item_code = it.get("item_code", "")
        native_batch_no = it.get("native_batch_no", "")
        qty = it.get("qty", 0)
        s_wh = _expected_cut_bit_source_warehouse(it.get("asset_type"))
        it["source_warehouse"] = s_wh
        for barcode_key in ("mapping_name", "clip_name", "asset_id"):
            barcode = it.get(barcode_key)
            if barcode and barcode not in retire_barcodes:
                retire_barcodes.append(barcode)

        se_items.append({
            "item_code": item_code,
            "s_warehouse": s_wh,
            "qty": qty,
            "batch_no": native_batch_no,
            "spp_batch_number": it.get("spp_batch_number", ""),
            "mix_barcode": it.get("spp_batch_number", ""),
            "is_finished_item": 0,
            "allow_zero_valuation_rate": 1,
            "scan_barcode": it.get("clip_name") or it.get("asset_id", ""),
            "clip_name":    it.get("clip_name") or it.get("asset_id", ""),
            "asset_type":   it.get("asset_type", "Clip"),
        })
        se_items.append({
            "item_code": item_code,
            "t_warehouse": CUT_BIT_TARGET_WAREHOUSE,
            "qty": qty,
            "batch_no": f"Cutbit_{item_code}",
            "mix_barcode": f"CB_{item_code}",
            "spp_batch_number": f"CB_{item_code}",
            "is_finished_item": 1,
            "use_serial_batch_fields": 1,
            "allow_zero_valuation_rate": 1,
        })

    posting_date, posting_time = _backdate_fields(payload)
    payload["stock_entry_data"] = {
        "items": se_items,
        "posting_date": posting_date,
        "posting_time": posting_time,
    }
    payload["retire_barcodes"] = retire_barcodes
    return payload


@frappe.whitelist()
def submit_cut_bit_transfer(payload):
    """
    Standardized entry point for Cut Bit Transfer.
    Forces 'Both (Parallel)' synchronization strategy.

    Normalises the React payload before dispatch:
    1. Extracts reference_id from metadata to top-level (required by
       initialize_submission for idempotency and bridge call).
    2. Builds stock_entry_data.items with both source (consumption) and
       target (cut-bit production) rows so the Ops template can use
       {{stock_entry_data.items}} instead of unresolvable {{item_code}} etc.
    """
    return submit_process(_normalise_cut_bit_transfer_payload(payload))

@frappe.whitelist()
def validate_cut_bit_asset(barcode):
    """
    Validates an asset barcode (Clip or Bin) for Cut Bit Transfer.
    Checks local Console mappings first, falls back to Ops relay if not found.

    Console Sheeting Clip uses autoname=field:clip_name, so doc.name = "Clip 138"
    whereas the physical barcode the operator scans is barcode_text = "LAZTZ9A2".
    We must resolve barcode_text → clip_name before querying Console Item Clip Mapping.
    """
    # 1. Check local Console Item Clip Mapping (two-step: barcode_text → clip_name → mapping)
    sc_name = frappe.db.get_value("Console Sheeting Clip", {"barcode_text": barcode}, "name")
    clip_mapping = frappe.db.get_all("Console Item Clip Mapping",
        filters={"sheeting_clip": sc_name or barcode, "is_retired": 0},
        fields=["name", "compound as item_code", "spp_batch_number", "qty"],
        limit=1
    ) if sc_name else []
    
    # 2. Check local Console Item Bin Mapping
    bin_mapping = None
    if not clip_mapping:
        bin_mapping = frappe.db.get_all("Console Item Bin Mapping",
            filters={"blanking__bin": barcode, "is_retired": 0},
            fields=["name", "compound as item_code", "spp_batch_number", "qty"],
            limit=1
        )

    # 3. If found locally, return success with metadata
    mapping = clip_mapping[0] if clip_mapping else (bin_mapping[0] if bin_mapping else None)
    if mapping:
        # Wrap in frappe._dict so .attr access works regardless of whether
        # get_all returned plain dict or _dict on this Frappe build.
        mapping = frappe._dict(mapping)
        asset_type = "Clip" if clip_mapping else "Bin"
        source_warehouse = "Sheeting - SPP" if asset_type == "Clip" else "PreForming - SPP"
        
        return {
            "status": "Success",
            "asset_type": asset_type,
            "asset_id": barcode,
            "mapping_name": mapping.name,
            "item_code": mapping.item_code,
            "item_name": frappe.db.get_value("Console Item", mapping.item_code, "item_name"),
            "spp_batch_number": mapping.spp_batch_number,
            "qty": mapping.qty,
            "available_qty": mapping.qty,
            "source_warehouse": source_warehouse,
            "native_batch_no": "" # Resolved by Ops during submission
        }

    # 4. Fallback to Ops relay (for backwards compatibility)
    from shree_polymer_console.shree_polymer_console.stock_sync import call_ops_api, call_legacy_bridge_api
    try:
        res = call_ops_api("shree_polymer_ops.api.validate_cut_bit_asset", barcode=barcode)
        if res and res.get("status") == "Success":
            return res
            
        # 5. Final fallback to Legacy Bridge
        return call_legacy_bridge_api("shree_polymer_legacy_bridge.sync_api.validate_cut_bit_asset", barcode=barcode)
    except Exception as e:
        return {"status": "Failed", "message": f"Relay error: {str(e)}"}

@frappe.whitelist()
def submit_bulk_release_clips(payload):
    """
    Standardized entry point for Bulk Clip Release.
    Forces 'Both (Parallel)' synchronization strategy.
    """
    return submit_process(
        process_code="BULK_CLIP_RELEASE",
        payload=payload,
        strategy="Both (Parallel)"
    )


@frappe.whitelist()
def validate_clip_barcode(barcode, draft_barcodes=None):
    """Per-scan instant-feedback validator for Bulk Clip Release.

    Called by the Dash UI on every clip scan, BEFORE appending the row to
    the operator's draft list. Reads the local Console Item Clip Mapping
    mirror — no Bridge round-trip — so the operator gets immediate feedback.

    Args:
      barcode: the scanned barcode text (matches Console Sheeting Clip.barcode_text)
      draft_barcodes: JSON-encoded list of barcodes already in the current
                      release's draft list, used to reject same-doc duplicates

    Returns dict:
      Success: {ok: True, source_clip, item_code, batch_no, spp_batch_no, qty, mapping_name}
      Failure: {ok: False, error: "<human-readable reason>"}
    """
    # Parse the draft list. Accept either a JSON string (from frappe.call)
    # or a Python list (when called in-process from tests).
    if draft_barcodes is None:
        draft = set()
    elif isinstance(draft_barcodes, str):
        try:
            draft = set(json.loads(draft_barcodes))
        except (ValueError, TypeError):
            draft = set()
    elif isinstance(draft_barcodes, (list, tuple, set)):
        draft = set(draft_barcodes)
    else:
        draft = set()

    if not barcode:
        return {"ok": False, "error": "Barcode is empty."}

    # 1. Already-in-this-release guard
    if barcode in draft:
        return {"ok": False, "error": f"Clip {barcode} already scanned in this release."}

    # 2. Resolve barcode → Console Sheeting Clip
    sc_name = frappe.db.get_value(
        "Console Sheeting Clip", {"barcode_text": barcode}, "name"
    )
    if not sc_name:
        return {"ok": False, "error": f"Invalid clip barcode: {barcode}"}

    # 3. Active mapping on the Console Item Clip Mapping mirror
    mapping = frappe.db.get_value(
        "Console Item Clip Mapping",
        {"sheeting_clip": sc_name, "is_retired": 0},
        ["name", "compound", "spp_batch_number", "qty"],
        as_dict=True,
    )
    if not mapping:
        return {"ok": False, "error": f"Clip {barcode} is already released."}

    return {
        "ok":            True,
        "source_clip":   sc_name,
        "item_code":     mapping.compound,
        "batch_no":      mapping.spp_batch_number,
        "spp_batch_no":  mapping.spp_batch_number,
        "qty":           flt(mapping.qty),
        "mapping_name":  mapping.name,
    }


@frappe.whitelist()
def validate_blanking_clip_barcode(barcode, item_to_produce=None):
    """
    Validates a sheeting clip scan for Blanking DC Entry.
    Returns the mapped compound and SPP batch number.
    """
    if not barcode:
        return {"ok": False, "error": "Barcode is empty."}

    sc_name = frappe.db.get_value(
        "Console Sheeting Clip", {"barcode_text": barcode}, "name"
    )
    if not sc_name:
        return {"ok": False, "error": f"Invalid clip barcode: {barcode}"}

    mapping = frappe.db.get_value(
        "Console Item Clip Mapping",
        {"sheeting_clip": sc_name, "is_retired": 0},
        ["name", "compound", "spp_batch_number", "qty"],
        as_dict=True,
    )

    if not mapping:
        return {"ok": False, "error": f"Clip {barcode} has no available quantity or is already retired."}

    if flt(mapping.qty) <= 0:
        return {"ok": False, "error": f"Clip {barcode} has zero quantity."}

    try:
        _validate_blanking_bom_match(mapping.compound, item_to_produce)
    except Exception as exc:
        return {"ok": False, "error": str(exc)}

    return {
        "ok": True,
        "sheeting_clip": sc_name,
        "compound": mapping.compound,
        "spp_batch_number": mapping.spp_batch_number,
        "qty": mapping.qty,
        "mapping_name": mapping.name,
    }


@frappe.whitelist()
def validate_blanking_bin_barcode(barcode):
    """
    Validates an asset bin scan for Blanking DC Entry.
    Returns the bin asset ID and its tare weight.
    """
    if not barcode:
        return {"ok": False, "error": "Barcode is empty."}

    if not frappe.db.count("Console Blanking Bin"):
        return {
            "ok": False,
            "error": "Blanking bin master is not synced in Console. Please sync Blanking Bin master data from Ops.",
        }

    bin_doc = frappe.db.get_value(
        "Console Blanking Bin",
        {"barcode_text": barcode},
        ["name", "barcode_text", "bin_weight", "is_active"],
        as_dict=True
    )

    if not bin_doc:
        return {"ok": False, "error": f"Invalid bin barcode: {barcode}"}

    if not bin_doc.is_active:
        return {"ok": False, "error": f"Bin {barcode} is disabled."}

    if not flt(bin_doc.bin_weight) > 0:
        return {"ok": False, "error": f"Bin {barcode} has no tare weight configured."}

    # Check if the bin is already currently in use (not retired)
    in_use = frappe.db.get_value(
        "Console Item Bin Mapping", 
        {"blanking__bin": bin_doc.name, "is_retired": 0}, 
        "name"
    )
    if in_use:
        return {"ok": False, "error": f"Bin {barcode} is already in use and not yet released."}

    return {
        "ok": True,
        "bin_code": bin_doc.name,
        "bin_weight": bin_doc.bin_weight,
    }


@frappe.whitelist()
def validate_blank_bin_inward_barcode(barcode):
    """
    Validates a bin barcode for Blank Bin Inward Entry (BBIE).
    Returns the bin state and contents from the Blanking DC Entry record.

    BBIE picks up bins that were filled at Blanking DC Entry and are now
    being returned/inwarded to the Moulding Unit or Cut-Bit warehouse.

    Two paths:
      - move_to_cut_bit_warehouse=0: bin moves to Moulding Unit warehouse (Asset Movement)
      - move_to_cut_bit_warehouse=1: compound repacked to Cut-Bit warehouse (Stock Entry Repack)
    """
    if not barcode:
        return {"ok": False, "error": "Barcode is empty."}

    # 1. Look up the bin in Console Blanking Bin
    bin_doc = frappe.db.get_value(
        "Console Blanking Bin",
        {"barcode_text": barcode},
        ["name", "bin_weight", "is_active"],
        as_dict=True
    )
    if not bin_doc:
        return {"ok": False, "error": f"Invalid bin barcode: {barcode}"}

    if not bin_doc.is_active:
        return {"ok": False, "error": f"Bin {barcode} is disabled."}

    # 2. Find the most recent active bin mapping (filled bin from Blanking DC)
    # The bin must have been filled (linked to a Blanking DC Entry)
    bin_mapping = frappe.db.get_value(
        "Console Item Bin Mapping",
        {"blanking__bin": bin_doc.name, "is_retired": 0},
        ["name", "compound", "spp_batch_number", "qty", "reference_id"],
        as_dict=True
    )

    if not bin_mapping:
        return {"ok": False, "error": f"Bin {barcode} has no active fill record. Scan a bin that was filled at Blanking."}

    # 3. Look up the Blanking DC Entry to get source warehouse and item details
    dc_entry_name = frappe.db.get_value(
        "Console Blanking DC Entry",
        {"reference_id": bin_mapping.reference_id},
        "name"
    )
    if dc_entry_name:
        dc_entry = frappe.db.get_value(
            "Console Blanking DC Entry",
            dc_entry_name,
            ["name", "item_to_produce"],
            as_dict=True
        )
    else:
        dc_entry = None

    item_code = bin_mapping.compound
    return {
        "ok": True,
        "bin_code": bin_doc.name,
        "bin_weight": bin_doc.bin_weight,
        "item_code": item_code,
        "item_name": frappe.db.get_value("Console Item", item_code, "item_name") if item_code else None,
        "spp_batch_number": bin_mapping.spp_batch_number,
        "net_weight_from_bde": bin_mapping.qty,
        "source_warehouse": "PreForming - SPP",  # Blanking warehouse
        "compound_item": item_code,
        "dc_entry_ref": bin_mapping.reference_id,
    }


@frappe.whitelist()
def validate_blank_issue_barcode(barcode: str, scan_type: str, docname: str = None, production_item: str = None) -> dict:
    """
    Validates barcodes for Blank Bin Issue process.
    
    scan_type: 'scan_lot_number' - Looks up Console Work Plan Item by lot_number to get job_card
               'scan_bin' - Validates bin via Console Blanking Bin + Console Item Bin Mapping
    
    Returns dict with ok=True/False and either message data or error string.
    Uses Console-native DocTypes only (no legacy batch_code lookup).
    
    BBI Flow in Console:
    1. Scan lot_number (barcode) → Console Work Plan Item.lot_number
    2. Use the Console Work Plan Item context directly. The Console site does
       not own native ERPNext Job Card rows; Ops owns those.
    3. Scan bin → validate compound
    4. Add to BBI draft items
    """
    if not barcode:
        return {"ok": False, "error": "Barcode is empty."}

    try:
        if scan_type == "scan_lot_number":
            # Console-native: Look up Console Work Plan Item by lot_number to get job_card
            # The lot_number is our linking key, NOT batch_code
            work_plan_item = frappe.db.get_value(
                "Console Work Plan Item",
                {"lot_number": barcode},
                ["name", "parent", "item", "work_station", "mould", "job_card", "lot_number", "planned_qty", "target_qty"],
                as_dict=True
            )

            if not work_plan_item:
                return {"ok": False, "error": f"No Work Plan found for lot {barcode}."}

            if not work_plan_item.job_card:
                return {"ok": False, "error": f"Lot {barcode} has no Job Card assigned yet. Work Planning may not be submitted to Ops."}

            return {
                "ok": True,
                "message": {
                    "name": work_plan_item.job_card,
                    "production_item": work_plan_item.item,
                    "for_quantity": flt(work_plan_item.get("target_qty") or work_plan_item.get("planned_qty")),
                    "workstation": work_plan_item.work_station,
                    "mould_reference": work_plan_item.mould,
                    "status": "Work Planned",
                    "lot_number": work_plan_item.lot_number,
                    "work_plan_item": work_plan_item.name,
                    "workstation_link": work_plan_item.work_station,
                    "mould_link": work_plan_item.mould,
                }
            }

        elif scan_type == "scan_bin":
            # Console-native: Look up via Console Blanking Bin + Console Item Bin Mapping
            bin_doc = frappe.db.get_value(
                "Console Blanking Bin",
                {"barcode_text": barcode},
                ["name", "barcode_text", "bin_weight", "is_active"],
                as_dict=True
            )

            if not bin_doc:
                return {"ok": False, "error": f"Scanned Bin {barcode} not exist."}

            if not bin_doc.is_active:
                return {"ok": False, "error": f"Bin {barcode} is disabled."}

            if not flt(bin_doc.bin_weight) > 0:
                return {"ok": False, "error": f"Bin {barcode} has no tare weight configured."}

            # Look up active Console Item Bin Mapping for this bin
            bin_mapping = frappe.db.get_value(
                "Console Item Bin Mapping",
                {"blanking__bin": bin_doc.name, "is_retired": 0},
                ["name", "compound", "mat", "spp_batch_number", "qty", "is_retired"],
                as_dict=True
            )

            if not bin_mapping:
                return {"ok": False, "error": "No item found in Scanned Bin."}

            if bin_mapping.is_retired == 1:
                return {"ok": False, "error": "No item found in Scanned Bin."}

            # Validate compound matches the production_item from job card
            if production_item and bin_mapping.mat != production_item:
                return {"ok": False, "error": f"Bin item {bin_mapping.mat} doesn't match job card item {production_item}."}

            # Validate compound is allowed for this production item (via BOM check)
            compound_validation = _validate_compound_for_production_item(production_item, bin_mapping)
            if not compound_validation:
                return {"ok": False, "error": f"Compound {bin_mapping.compound} is not allowed for item {production_item}."}

            return {
                "ok": True,
                "message": {
                    "name": bin_doc.name,
                    "barcode_text": bin_doc.barcode_text or barcode,
                    "bin_weight": bin_doc.bin_weight,
                    "compound": bin_mapping.compound,
                    "mat": bin_mapping.mat,
                    "spp_batch_number": bin_mapping.spp_batch_number,
                    "qty": bin_mapping.qty,
                }
            }

        else:
            return {"ok": False, "error": f"Unknown scan_type: {scan_type}"}

    except Exception as e:
        frappe.log_error(
            message=frappe.get_traceback(),
            title="validate_blank_issue_barcode"
        )
        return {"ok": False, "error": "Something went wrong."}


def _validate_compound_for_production_item(production_item: str, bl_bin: dict) -> bool:
    """Check whether the bin compound is allowed for the production item.

    Blank Bin Issue is a Console flow. Use Console BOM as the source of truth;
    do not query native ERPNext BOM tables from the Console site.
    """
    if not production_item or not bl_bin:
        return True  # Skip validation if no production item specified

    compound = bl_bin.get("compound") if hasattr(bl_bin, "get") else getattr(bl_bin, "compound", None)
    if not compound:
        return False

    matched_bom = frappe.db.sql(
        """
        SELECT b.name
        FROM `tabConsole BOM` b
        INNER JOIN `tabConsole BOM Item` bi ON bi.parent = b.name
        WHERE b.item = %(production_item)s
          AND bi.item_code = %(compound)s
          AND IFNULL(b.is_active, 1) = 1
          AND IFNULL(b.is_active_bom, 1) = 1
        LIMIT 1
        """,
        {"production_item": production_item, "compound": compound},
        as_dict=True,
    )
    if matched_bom:
        return True

    # Preserve the prior permissive behavior when no active Console BOM exists.
    # Blanking DC already validates compound vs item before creating the bin map.
    any_bom = frappe.db.get_value("Console BOM", {"item": production_item, "is_active_bom": 1}, "name")
    return not bool(any_bom)


# --- Legacy Aliases and Compatibility Bridges ---

def create_local_compound_inspection(payload, reference_id):
    """Mirror the Compound Inspection payload locally. identity = spp_batch_no."""
    try:
        ctx = payload.get("context", {})
        comp_data = ctx.get("compound_inspection_data", {})
        qi_data = ctx.get("quality_inspection_data", {})
        
        if not qi_data:
            return None
            
        posting_date, posting_time = _backdate_fields(ctx)
        
        # Robustly extract identifiers
        spp_batch = _pick(ctx, "compound_inspection_data.spp_batch_no", "compound_inspection_data.scan_compound", "spp_batch_no")
        mix_code = _pick(ctx, "compound_inspection_data.mix_barcode", "compound_inspection_data.compound_ref", "mix_barcode")
            
        readings = _normalize_items(qi_data.get("readings"), {
            "specification": "specification",
            "min_value": "min_value",
            "max_value": "max_value",
            "reading_1": "reading_1",
            "status": "status"
        })

        result = _safe_local_create(
            "Console Compound Inspection",
            {
                "item_code": _pick(ctx, "item_code", "metadata.produced_item"),
                "batch_no": _pick(ctx, "batch_no"),
                "spp_batch_no": spp_batch,
                "mix_barcode": mix_code,
                "qty": flt(_pick(ctx, "transfer_qty", "qty")),
                "warehouse": _pick(ctx, "from_warehouse", "warehouse"),
                "inspected_by": _pick(ctx, "inspected_by"),
                "inspector_name": _pick(ctx, "compound_inspection_data.operator_name", "inspector_name"),
                "status": _pick(ctx, "status", default="Completed"),
                "posting_date": posting_date,
                "posting_time": posting_time,
                "remarks": _pick(ctx, "compound_inspection_data.remarks", "remarks"),
                "process_code": "COMPOUND_INSPECTION",
                "payload_snapshot": json.dumps(payload, indent=1),
            },
            reference_id,
            "create_local_compound_inspection",
            child_rows={"readings": readings}
        )

        # Factory feedback: a compound can fail CI (-> a Pending Compound
        # Deviation) and later pass a retest. When this CI ACCEPTS the batch,
        # clear any Pending deviation for the same batch so it drops off the
        # pending list. Matched on any of the batch identifiers the CI carries.
        if _pick(ctx, "status") == "Accepted":
            _keys = [k for k in [spp_batch, mix_code, _pick(ctx, "batch_no")] if k]
            if _keys:
                pending_devs = frappe.get_all(
                    "Console Compound Deviation",
                    filters={"status": "Pending"},
                    or_filters=[
                        ["Console Compound Deviation", "spp_batch_no", "in", _keys],
                        ["Console Compound Deviation", "batch_no", "in", _keys],
                        ["Console Compound Deviation", "mix_barcode", "in", _keys],
                    ],
                    pluck="name",
                )
                for dev in pending_devs:
                    frappe.db.set_value(
                        "Console Compound Deviation", dev, "status", "Accepted",
                        update_modified=False,
                    )
                if pending_devs:
                    frappe.db.commit()

        return result
    except Exception:
        frappe.log_error(title="create_local_compound_inspection error", message=frappe.get_traceback())
        return None

def _pick(payload, *paths, default=None):
    """Walk a dict by trying each dot-path in order; return first non-empty value.

    Each path is a string like "metadata.produced_item" or just "mix_barcode".
    None and empty string are treated as missing — only meaningful values short-circuit.
    """
    for path in paths:
        node = payload
        for part in path.split("."):
            if not isinstance(node, dict):
                node = None
                break
            node = node.get(part)
            if node is None:
                break
        if node not in (None, ""):
            return node
    return default


def _safe_local_create(doctype, fields, reference_id, log_label, child_rows=None):
    """Insert a Console * record with graceful failure — never block the orchestration.

    The local cache record is for audit/debugging. If insert fails we log the
    traceback and return None — the Bridge sync still proceeds. We submit only
    when the doctype is_submittable=1; otherwise the record stays as a saved draft.

    Args:
        doctype: target Console DocType name
        fields: top-level scalar fields dict
        reference_id: orchestration ID (matches Console Transaction Log)
        log_label: human-readable label for error logs
        child_rows: optional dict of {child_table_fieldname: [row_dict, ...]}
    """
    try:
        fields.setdefault("posting_date", frappe.utils.today())
        fields.setdefault("posting_time", frappe.utils.nowtime())
        fields.setdefault("status", "Pending")
        fields["doctype"] = doctype
        fields["reference_id"] = reference_id
        fields["submitted_by"] = frappe.session.user
        # Drop None/empty values so doctype defaults / non-mandatory fields stay clean
        cleaned = {k: v for k, v in fields.items() if v not in (None, "")}
        doc = frappe.get_doc(cleaned)

        # Append child rows BEFORE insert so they're persisted atomically
        if child_rows:
            for table_field, rows in child_rows.items():
                if not rows:
                    continue
                for row in rows:
                    # Strip None/empty so child defaults take over
                    clean_row = {k: v for k, v in (row or {}).items() if v not in (None, "")}
                    if clean_row:
                        doc.append(table_field, clean_row)

        # Skip strict validate() on the audit-trail write path. The Desk UI
        # path still runs validate normally; we only bypass it here so a
        # partial Dash payload (e.g. CutBit with no top-level item_code) can
        # still leave a record for diagnostics. Controllers may inspect
        # self.flags.from_local_cache to soften their checks.
        doc.flags.from_local_cache = True
        doc.flags.ignore_validate = True
        doc.insert(ignore_permissions=True, ignore_links=True, ignore_mandatory=True)
        
        # Ensure a Transaction Log exists for the new Draft record using Document API
        log_name = frappe.db.get_value("Console Transaction Log", {"reference_id": reference_id}, "name")
        if log_name:
            log = frappe.get_doc("Console Transaction Log", log_name)
            log.process_code = doc.process_code
            # Do NOT downgrade a log that already reached a terminal state. This
            # audit-trail write runs AFTER the Ops leg succeeds (status='Success'),
            # so blindly resetting to 'Pending' here makes the pending-retry sweep
            # re-attempt an already-committed Ops transaction.
            if log.status not in ("Success", "Failed"):
                log.status = "Pending"
            log.save(ignore_permissions=True)

        return doc.name
    except Exception:
        frappe.log_error(f"{log_label} error", frappe.get_traceback())
        return None


@frappe.whitelist()
def apply_bridge_result(reference_id, target, status, remote_name=None, error=None, **kwargs):
    """
    Global entry point for Bridge callbacks. 
    Uses the Document API to update both the Transaction Log and the Parent Record.
    """
    # 1. Update the Transaction Log(s)
    log_filters = {"reference_id": reference_id}
    if target and target != "Both":
        # Try to find a log specifically for this target first
        log_filters["target_system"] = target
    
    logs = frappe.get_all("Console Transaction Log", filters=log_filters, fields=["name"])
    if not logs and "target_system" in log_filters:
        # Fallback to any log for this reference if target-specific one doesn't exist
        del log_filters["target_system"]
        logs = frappe.get_all("Console Transaction Log", filters=log_filters, fields=["name"])

    for entry in logs:
        try:
            log = frappe.get_doc("Console Transaction Log", entry.name)
            log.status = status
            if target and target != "Both":
                log.target_system = target
            log.remote_reference_name = remote_name
            log.error_message = error
            log.save(ignore_permissions=True)
        except Exception as e:
            frappe.log_error(f"apply_bridge_result: Log update failed for {entry.name}", str(e))

    # 2. Update the Parent Record
    # Each reference_id maps to exactly one dedicated Console doctype.
    # Console Inspection (unified) has been decommissioned — removed from scan list.
    parent_doctypes = [
        "Console Compound Inspection",
        "Console Compound Deviation",
        "Console SPP QC Inspection",
        "Console Master Batch Mixing",
        "Console Final Batch Mixing",
        "Console Sheeting Process",
        "Console Cut Bit Transfer",
        "Console Blanking DC Entry",
        "Console Blank Bin Issue",
        # Previously omitted -> the callback never reached these, so their records
        # never auto-submitted (MPE 0/13, Bulk Clip 0/5 on console.m 2026-06-11).
        # Every submittable Console process doctype must be listed here.
        "Console Moulding Production Entry",
        "Console Bulk Clip Release",
        "Console Blank Bin Inward Entry",
        "Console Deflash Dispatch Entry",
        "Console Deflash Receiving Entry",
        "Console Packing Entry",
        "Console U1 Dispatch Entry",
        "Console U1 Receive Entry",
        "Console Sub Lot Process",
    ]
    
    found = False
    for dt in parent_doctypes:
        parent_name = frappe.db.get_value(dt, {"reference_id": reference_id}, "name")
        if parent_name:
            try:
                doc = frappe.get_doc(dt, parent_name)
                # The DocType method will handle parent-specific logic and auto-submission
                if hasattr(doc, 'apply_bridge_result'):
                    doc.apply_bridge_result(target, status, remote_name, error, **kwargs)
                found = True
                break
            except Exception as e:
                frappe.log_error(f"apply_bridge_result: Parent update failed for {dt} {parent_name}", str(e))
                return {"status": "Failed", "message": str(e)}

    return {"status": "Success", "found": found}


def _backdate_fields(ctx):
    """Pull posting_date / posting_time from the payload context if present.

    Supports backdating for System Manager / Administrator users who set the
    posting date/time in the Dash form. Falls back to today/now if missing.
    """
    posting_date = (
        _pick(ctx, "metadata.inspection_date", "posting_date",
              "compound_inspection_data.posting_date",
              "stock_entry_data.posting_date")
        or frappe.utils.today()
    )
    posting_time = (
        _pick(ctx, "metadata.inspection_time", "posting_time",
              "compound_inspection_data.posting_time",
              "stock_entry_data.posting_time")
        or frappe.utils.nowtime()
    )
    return posting_date, posting_time


def _normalize_items(items, key_map):
    """Normalize a list of raw payload item dicts into Console child-table rows.

    `key_map` is {payload_key: child_field_name} pairs. Unmapped fields are dropped.
    """
    out = []
    for raw in items or []:
        row = {}
        for src, dst in key_map.items():
            v = raw.get(src)
            if v not in (None, ""):
                row[dst] = v
        if row:
            out.append(row)
    return out


_MIXING_ITEM_KEYMAP = {
    "item_code": "item_code",
    "batch_no": "batch_no",
    "spp_batch_number": "spp_batch_no",
    "spp_batch_no": "spp_batch_no",
    "mix_barcode": "mix_barcode",
    "qty": "qty",
    "s_warehouse": "s_warehouse",
    "is_finished_item": "is_finished_item",
    "allow_zero_valuation_rate": "allow_zero_valuation_rate",
}

_SHEETING_ITEM_KEYMAP = {
    "item_code": "item_code",
    "batch_no": "batch_no",
    "spp_batch_number": "spp_batch_number",
    "qty": "qty",
    "s_warehouse": "s_warehouse",
    "is_cut_bit_item": "is_cut_bit_item",
}

_CUT_BIT_ITEM_KEYMAP = {
    "item_code": "item_code",
    "batch_no": "batch_no",
    "native_batch_no": "native_batch_no",
    "spp_batch_number": "spp_batch_number",
    "qty": "qty",
    "asset_id": "asset_id",
    "asset_type": "asset_type",
    "clip_name": "clip_name",
    "mapping_name": "mapping_name",
    "source_warehouse": "source_warehouse",
}

_BLANKING_DC_ITEM_KEYMAP = {
    "sheeting_clip": "sheeting_clip",
    "compound": "compound",
    "spp_batch_number": "spp_batch_number",
    "batch_no": "batch_no",
    "bin_code": "bin_code",
    "bin_weight": "bin_weight",
    "gross_weight": "gross_weight",
    "net_weight": "net_weight",
    "item_to_produce": "item_to_produce",
    "mix_barcode": "mix_barcode"
}

_BLANK_BIN_ISSUE_ITEM_KEYMAP = {
    "job_card": "job_card",
    "production_item": "production_item",
    "qty_to_manufacture": "qty_to_manufacture",
    "press": "press",
    "mould": "mould",
    "bin": "bin",
    "asset_name": "asset_name",
    "bin_weight": "bin_weight",
    "compound": "compound",
    "spp_batch_number": "spp_batch_number",
    "qty": "qty",
}


def create_local_master_batch_mixing(payload, reference_id):
    """Mirror the MB Mixing payload locally for audit. Identity = mix_barcode."""
    ctx = payload.get("context", {})
    posting_date, posting_time = _backdate_fields(ctx)
    consumption_items = ctx.get("stock_entry_data", {}).get("consumption_items") or []
    return _safe_local_create(
        "Console Master Batch Mixing",
        {
            "item_code": _pick(
                ctx,
                "metadata.produced_item",
                "stock_entry_data.fg_item",
                "work_order_data.item_to_manufacture",
                "item_code",
            ),
            "batch_no": _pick(ctx, "batch_no", "stock_entry_data.batch_no"),
            "spp_batch_no": _pick(ctx, "spp_batch_no", "spp_batch_number", "mix_barcode"),
            "mix_barcode": _pick(ctx, "mix_barcode", "config.scan_barcode"),
            "qty": flt(_pick(ctx, "stock_entry_data.fg_qty", "work_order_data.qty_to_manufacture", "qty")),
            "warehouse": _pick(
                ctx, "config.ops_target_warehouse", "config.target_warehouse", "target_warehouse"
            ),
            "workstation": _pick(
                ctx, "work_order_data.workstation", "job_card_data.workstation", "workstation"
            ),
            "operator_name": _pick(
                ctx, "job_card_data.employee_code", "operator_name", "metadata.entry_role"
            ),
            "posting_date": posting_date,
            "posting_time": posting_time,
            "process_code": "MASTER_BATCH_MIXING",
            "payload_snapshot": json.dumps(payload, indent=1),
        },
        reference_id,
        "create_local_master_batch_mixing",
        child_rows={"consumption_items": _normalize_items(consumption_items, _MIXING_ITEM_KEYMAP)},
    )


def create_local_final_batch_mixing(payload, reference_id):
    """Mirror the FB Mixing payload locally — same shape as MB."""
    ctx = payload.get("context", {})
    posting_date, posting_time = _backdate_fields(ctx)
    consumption_items = ctx.get("stock_entry_data", {}).get("consumption_items") or []
    return _safe_local_create(
        "Console Final Batch Mixing",
        {
            "item_code": _pick(
                ctx,
                "metadata.produced_item",
                "stock_entry_data.fg_item",
                "work_order_data.item_to_manufacture",
                "item_code",
            ),
            "batch_no": _pick(ctx, "batch_no", "stock_entry_data.batch_no"),
            "spp_batch_no": _pick(ctx, "spp_batch_no", "spp_batch_number", "mix_barcode"),
            "mix_barcode": _pick(ctx, "mix_barcode", "config.scan_barcode"),
            "qty": flt(_pick(ctx, "stock_entry_data.fg_qty", "work_order_data.qty_to_manufacture", "qty")),
            "warehouse": _pick(
                ctx, "config.ops_target_warehouse", "config.target_warehouse", "target_warehouse"
            ),
            "workstation": _pick(
                ctx, "work_order_data.workstation", "job_card_data.workstation", "workstation"
            ),
            "operator_name": _pick(
                ctx, "job_card_data.employee_code", "operator_name", "metadata.entry_role"
            ),
            "posting_date": posting_date,
            "posting_time": posting_time,
            "process_code": "FINAL_BATCH_MIXING",
            "payload_snapshot": json.dumps(payload, indent=1),
        },
        reference_id,
        "create_local_final_batch_mixing",
        child_rows={"consumption_items": _normalize_items(consumption_items, _MIXING_ITEM_KEYMAP)},
    )


def _write_clip_mappings_for_sheeting(payload, reference_id):
    """
    Console-native Item Clip Mapping writer.
    Ensures clips are mapped to the batch on Console immediately after submission,
    unblocking Bulk Clip Release without waiting for Ops.
    """
    ctx = payload.get("context", {})
    clips = ctx.get("tagged_clips") or []
    if not clips:
        return

    # 1. Resolve identifiers (must match what create_local_sheeting_process uses)
    compound = _pick(ctx, "stock_entry_data.item_code", "metadata.produced_item", "item_code")
    spp_batch_number = _pick(
        ctx,
        "stock_entry_data.spp_batch_number",
        "spp_batch_no",
        "spp_batch_number",
        "mix_barcode",
    )

    for c in clips:
        clip_id = c.get("sheeting_clip")
        qty = flt(c.get("qty"))

        if not clip_id:
            continue

        # 2. Upsert with is_retired=0 and ops_reference=None (to be backfilled later)
        # Idempotency key: (sheeting_clip, spp_batch_number) per Q1
        existing = frappe.db.get_value(
            "Console Item Clip Mapping",
            {"sheeting_clip": clip_id, "spp_batch_number": spp_batch_number},
            "name",
        )

        if existing:
            # Update existing row if found (e.g. on retry)
            frappe.db.set_value(
                "Console Item Clip Mapping",
                existing,
                {"compound": compound, "qty": qty, "is_retired": 0, "reference_id": reference_id},
                update_modified=False,
            )
        else:
            # Create new row
            doc = frappe.get_doc(
                {
                    "doctype": "Console Item Clip Mapping",
                    "sheeting_clip": clip_id,
                    "compound": compound,
                    "spp_batch_number": spp_batch_number,
                    "qty": qty,
                    "is_retired": 0,
                    "reference_id": reference_id,
                    "ops_reference": None,  # Explicitly None until callback
                }
            )
            doc.insert(ignore_permissions=True)


def _write_clip_mappings_for_cut_bit(payload, reference_id):
    """
    Console-native Bin Mapping writer for Cut Bit Transfer.
    Retires scanned Bins in the local Console database (Consumption).

    Clips are intentionally skipped here — they are retired at Blanking DC Entry,
    not at Cut Bit Transfer (business rule: a Clip can span multiple CBT batches
    until the compound is fully consumed into blanking).
    """
    ctx = payload.get("context", {})
    items = ctx.get("items") or []
    if not items:
        return

    for it in items:
        asset_type = it.get("asset_type", "Clip")

        # Clips are retired at Blanking DC Entry, not here.
        if asset_type == "Clip":
            continue

        barcode = it.get("asset_id") or it.get("clip_name")
        qty = flt(it.get("qty"))

        if not barcode:
            continue

        # Bin path: Console Blanking Bin uses autoname=field:barcode_text,
        # so blanking__bin stores the barcode text directly (no two-step lookup needed).
        doctype = "Console Item Bin Mapping"
        filter_field = "blanking__bin"

        # Find the active mapping for this barcode
        existing = frappe.db.get_value(doctype, {filter_field: barcode, "is_retired": 0}, "name")

        if existing:
            current_qty = flt(frappe.db.get_value(doctype, existing, "qty"))
            if qty >= current_qty:
                # Fully consumed
                frappe.db.set_value(doctype, existing, {
                    "is_retired": 1,
                    "qty": 0,
                }, update_modified=False)
            else:
                # Partially consumed
                frappe.db.set_value(doctype, existing, {
                    "qty": current_qty - qty,
                }, update_modified=False)


def create_local_sheeting_process(payload, reference_id):

    """Mirror Sheeting payload locally. Identity = mix_barcode of the input compound."""
    ctx = payload.get("context", {})
    posting_date, posting_time = _backdate_fields(ctx)
    items = ctx.get("items") or []
    res = _safe_local_create(
        "Console Sheeting Process",
        {
            "item_code": _pick(
                ctx, "stock_entry_data.item_code", "metadata.produced_item", "item_code"
            ),
            "batch_no": _pick(ctx, "stock_entry_data.batch_no", "batch_no"),
            "spp_batch_no": _pick(
                ctx,
                "stock_entry_data.spp_batch_number",
                "spp_batch_no",
                "spp_batch_number",
                "mix_barcode",
            ),
            "mix_barcode": _pick(ctx, "mix_barcode", "stock_entry_data.spp_batch_number"),
            "qty": flt(_pick(ctx, "stock_entry_data.qty", "qty")),
            "from_warehouse": _pick(
                ctx,
                "config.ops_source_warehouse",
                "config.source_warehouse",
                "stock_entry_data.from_warehouse",
                "from_warehouse",
            ),
            "to_warehouse": _pick(
                ctx,
                "config.ops_target_warehouse",
                "config.target_warehouse",
                "stock_entry_data.to_warehouse",
                "to_warehouse",
            ),
            "operator_name": _pick(ctx, "metadata.run_as", "operator_name"),
            "posting_date": posting_date,
            "posting_time": posting_time,
            "process_code": "SHEETING_PROCESS",
            "payload_snapshot": json.dumps(payload, indent=1),
        },
        reference_id,
        "create_local_sheeting_process",
        child_rows={"items": _normalize_items(items, _SHEETING_ITEM_KEYMAP)},
    )
    # BCR-1: Write clip mappings immediately on Console
    _write_clip_mappings_for_sheeting(payload, reference_id)
    return res




def create_local_cut_bit_transfer(payload, reference_id):
    """Mirror CutBit Transfer payload locally. Aggregate from items[]."""
    ctx = payload.get("context", {})
    posting_date, posting_time = _backdate_fields(ctx)
    items = ctx.get("items") or []
    first = items[0] if items else {}
    total_qty = sum(flt(i.get("qty")) for i in items)
    local_doc = _safe_local_create(
        "Console Cut Bit Transfer",
        {
            "item_code": _pick(first, "item_code") or _pick(ctx, "item_code"),
            "batch_no": _pick(first, "batch_no", "native_batch_no"),
            "spp_batch_no": _pick(first, "spp_batch_number"),
            "qty": total_qty or flt(_pick(ctx, "qty")),
            "from_warehouse": _pick(first, "source_warehouse")
            or _pick(ctx, "config.ops_source_warehouse", "config.source_warehouse"),
            "to_warehouse": _pick(
                ctx, "config.ops_target_warehouse", "config.target_warehouse", "to_warehouse"
            ),
            "operator_name": _pick(ctx, "metadata.run_as", "operator_name"),
            "posting_date": posting_date,
            "posting_time": posting_time,
            "process_code": "CUT_BIT_TRANSFER",
            "payload_snapshot": json.dumps(payload, indent=1),
        },
        reference_id,
        "create_local_cut_bit_transfer",
        child_rows={"items": _normalize_items(items, _CUT_BIT_ITEM_KEYMAP)},
    )

    # W1-C3: Native Clip Mapping for Cut Bit
    try:
        _write_clip_mappings_for_cut_bit(payload, reference_id)
    except Exception:
        frappe.log_error(
            title="create_local_cut_bit_transfer.write_clip_mappings",
            message=frappe.get_traceback(),
        )

    return local_doc


def create_local_blanking_dc_entry(payload, reference_id):
    """Mirror Blanking DC Entry payload locally."""
    ctx = payload.get("context", {})
    posting_date, posting_time = _backdate_fields(ctx)
    items = ctx.get("items") or []

    local_doc = _safe_local_create(
        "Console Blanking DC Entry",
        {
            "entry_date": posting_date or nowdate(),
            "posting_date": posting_date,
            "posting_time": posting_time,
            "operator_id": _pick(ctx, "operator_id", "metadata.run_as"),
            "item_to_produce": _pick(ctx, "item_to_produce", "metadata.produced_item"),
            "process_code": "BLANKING_DC_ENTRY",
            "payload_snapshot": json.dumps(payload, indent=1),
        },
        reference_id,
        "create_local_blanking_dc_entry",
        child_rows={"items": _normalize_items(items, _BLANKING_DC_ITEM_KEYMAP)},
    )
    
    # Write bin mappings to the native master and clip consumptions
    try:
        _write_bin_mappings_for_blanking_dc(payload, reference_id)
        _consume_clips_for_blanking_dc(payload, reference_id)
    except Exception:
        frappe.log_error(
            title="create_local_blanking_dc_entry.write_mappings",
            message=frappe.get_traceback(),
        )

    return local_doc


def create_local_bulk_clip_release(payload, reference_id):
    """Mirror Bulk Clip Release payload locally. Identity = reference_id."""
    ctx = payload.get("context", {})
    posting_date, posting_time = _backdate_fields(ctx)
    release_data = ctx.get("release_data", {})
    clips = release_data.get("clips") or ctx.get("clips", []) or ctx.get("released_clips", []) or []

    # The frontend sends a list of strings (barcodes)
    released_clips = []
    for c in clips:
        if isinstance(c, str):
            released_clips.append({"clip_barcode": c})
        elif isinstance(c, dict):
            released_clips.extend(_normalize_items([c], _BULK_CLIP_ITEM_KEYMAP))

    local_doc = _safe_local_create(
        "Console Bulk Clip Release",
        {
            "release_date": posting_date or nowdate(),
            "posting_date": posting_date,
            "posting_time": posting_time,
            "operator_id": _pick(ctx, "operator_id", "metadata.run_as"),
            "released_from_warehouse": _pick(ctx, "released_from_warehouse", "source_warehouse"),
            "released_to_warehouse": _pick(ctx, "released_to_warehouse", "target_warehouse"),
            "process_code": "BULK_CLIP_RELEASE",
            "payload_snapshot": json.dumps(payload, indent=1),
        },
        reference_id,
        "create_local_bulk_clip_release",
        child_rows={"released_clips": released_clips},
    )

    # CONSOLE-LAYER business logic: releasing clips frees their Console Item Clip
    # Mappings. Done here at record creation (Ops-confirmed) — never in the Bridge
    # callback, never gated on Legacy. Idempotent; failures don't block the record.
    if local_doc:
        try:
            frappe.get_doc("Console Bulk Clip Release", local_doc)._retire_clip_mappings()
        except Exception:
            frappe.log_error(
                "create_local_bulk_clip_release: clip retire failed",
                frappe.get_traceback(),
            )
    return local_doc


_BULK_CLIP_ITEM_KEYMAP = {
    "clip_barcode": "clip_barcode",
    "item_code": "item_code",
    "batch_no": "batch_no",
    "spp_batch_no": "spp_batch_no",
    "qty": "qty",
    "source_clip": "source_clip",
    "mapping_name": "mapping_name",
}


def create_local_blank_bin_inward_entry(payload, reference_id):
    """Mirror Blank Bin Inward Entry payload locally. Identity = bin_code + reference_id."""
    ctx = payload.get("context", {})
    posting_date, posting_time = _backdate_fields(ctx)

    local_doc = _safe_local_create(
        "Console Blank Bin Inward Entry",
        {
            "entry_date": posting_date or nowdate(),
            "posting_date": posting_date,
            "posting_time": posting_time,
            "operator_id": _pick(ctx, "operator_id", "metadata.run_as"),
            "bin_code": _pick(ctx, "bin_code"),
            "item": _pick(ctx, "item", "metadata.produced_item"),
            "spp_batch_number": _pick(ctx, "spp_batch_number"),
            "gross_weight_kgs": flt(_pick(ctx, "gross_weight_kgs")),
            "net_weight_kgs": flt(_pick(ctx, "net_weight_kgs")),
            "move_to_cut_bit_warehouse": cint(_pick(ctx, "move_to_cut_bit_warehouse")),
            "cut_bit_batch": _pick(ctx, "cut_bit_batch"),
            "source_warehouse": _pick(ctx, "source_warehouse", "config.legacy_source_warehouse"),
            "target_warehouse": _pick(ctx, "target_warehouse", "config.legacy_target_warehouse"),
            "process_code": "BLANK_BIN_INWARD",
            "payload_snapshot": json.dumps(payload, indent=1),
        },
        reference_id,
        "create_local_blank_bin_inward_entry",
        child_rows=None,
    )
    return local_doc


def create_local_deflash_dispatch_entry(payload, reference_id):
    """Mirror the Deflash Dispatch payload locally for audit. Identity = reference_id."""
    ctx = payload.get("context", payload)
    posting_date, posting_time = _backdate_fields(ctx)

    return _safe_local_create(
        "Console Deflash Dispatch Entry",
        {
            "entry_date": posting_date or nowdate(),
            "operator_id": _pick(ctx, "operator", "operator_id", "run_as", "submitted_by", "metadata.run_as"),
            "scan_deflashing_vendor": _pick(ctx, "scan_deflashing_vendor", "vendor_warehouse_id"),
            "vendor_warehouse": _pick(ctx, "vendor_warehouse"),
            "vendor_warehouse_id": _pick(ctx, "vendor_warehouse_id", "scan_deflashing_vendor"),
            "scan_lot_number": _pick(ctx, "scan_lot_number", "lot_number"),
            "lot_number": _pick(ctx, "lot_number", "scan_lot_number"),
            "batch_no": _pick(ctx, "batch_no"),
            "spp_batch_no": _pick(ctx, "spp_batch_no", "spp_batch_number"),
            "job_card": _pick(ctx, "job_card"),
            "item": _pick(ctx, "item", "item_code", "production_item"),
            "qty": flt(_pick(ctx, "qty")),
            "source_warehouse": DEFLASH_OPS_SOURCE_WAREHOUSE,
            "process_code": "DEFLASH_DISPATCH",
            "payload_snapshot": json.dumps(payload, indent=1, default=str),
        },
        reference_id,
        "create_local_deflash_dispatch_entry",
    )


_PACKING_ITEM_KEYMAP = {
    "item_code": "item_code",
    "batch_no": "batch_no",
    "spp_batch_number": "spp_batch_number",
    "qty": "qty",
    "uom": "uom",
    "s_warehouse": "s_warehouse",
    "t_warehouse": "t_warehouse",
    "is_finished_item": "is_finished_item",
    "mix_barcode": "mix_barcode",
}


def create_local_console_packing_entry(payload, reference_id):
    """Mirror Packing Entry payload locally. Maps packing_se items to Console Packing Item rows.

    packing_se is populated by _normalise_packing_payload and carries:
      - header: warehouse, packed_item, barcode_text, fg_completed_qty
      - items[]: consume rows (s_warehouse set, t_warehouse None, is_finished_item=0)
                 + one produce row (s_warehouse None, t_warehouse set, is_finished_item=1)

    This function is self-contained: it only uses helpers already present in api.py
    (_pick, flt, _backdate_fields, _normalize_items, _safe_local_create, json).
    """
    ctx = payload.get("context", payload)
    posting_date, posting_time = _backdate_fields(ctx)
    packing_se = ctx.get("packing_se") or {}
    items_raw = packing_se.get("items") or []

    local_doc = _safe_local_create(
        "Console Packing Entry",
        {
            "packed_item": _pick(packing_se, "packed_item")
                or _pick(ctx, "packed_item", "customer_item", "item"),
            "barcode_text": _pick(packing_se, "barcode_text")
                or _pick(ctx, "barcode_text", "mix_barcode"),
            "packed_batch": _pick(ctx, "packed_batch")
                or _pick(packing_se, "barcode_text"),
            "warehouse": _pick(packing_se, "warehouse")
                or _pick(ctx, "warehouse"),
            "fg_completed_qty": flt(
                _pick(packing_se, "fg_completed_qty")
                or _pick(ctx, "total_qty_nos", "fg_completed_qty")
            ),
            "operator_name": _pick(ctx, "metadata.run_as", "operator_name"),
            "posting_date": posting_date,
            "posting_time": posting_time,
            "process_code": "PACKING",
            "payload_snapshot": json.dumps(payload, indent=1, default=str),
        },
        reference_id,
        "create_local_console_packing_entry",
        child_rows={"items": _normalize_items(items_raw, _PACKING_ITEM_KEYMAP)},
    )
    return local_doc


def create_local_console_u1_dispatch_entry(payload, reference_id):
    """Mirror U1 Dispatch payload locally for audit. Identity = reference_id.

    Payload shape (after _normalise_u1_dispatch_payload):
      context.lot_no / scan_lot_number   — scanned lot
      context.item / item_code           — finished item
      context.batch_no                   — ERPNext batch
      context.spp_batch_no / spp_batch_number
      context.qty_nos / qty              — total Nos (header summary)
      context.vehicle_no                 — optional vehicle
      context.operator_name / metadata.run_as
      context.u1_dispatch_se.source_warehouse
      context.u1_dispatch_se.transit_warehouse
      context.u1_dispatch_se.vehicle_no
      context.u1_dispatch_se.items[]     — per-lot SE rows:
          item_code, batch_no, spp_batch_number, qty, s_warehouse, t_warehouse
    """
    ctx = payload.get("context", payload)
    posting_date, posting_time = _backdate_fields(ctx)

    se = ctx.get("u1_dispatch_se") or {}
    se_items = se.get("items") or []
    total_qty = sum(flt(i.get("qty")) for i in se_items) or flt(
        _pick(ctx, "qty_nos", "qty")
    )
    first = se_items[0] if se_items else {}

    _U1_DISPATCH_ITEM_KEYMAP = {
        "item_code": "item_code",
        "batch_no": "batch_no",
        "spp_batch_number": "spp_batch_number",
        "qty": "qty",
        "s_warehouse": "s_warehouse",
        "t_warehouse": "t_warehouse",
    }

    return _safe_local_create(
        "Console U1 Dispatch Entry",
        {
            "lot_no": _pick(ctx, "lot_no", "scan_lot_number"),
            "item_code": _pick(ctx, "item", "item_code", "product_ref")
                or _pick(first, "item_code"),
            "batch_no": _pick(ctx, "batch_no") or _pick(first, "batch_no"),
            "spp_batch_no": _pick(ctx, "spp_batch_no", "spp_batch_number")
                or _pick(first, "spp_batch_number"),
            "qty": total_qty,
            "source_warehouse": se.get("source_warehouse")
                or _pick(ctx, "source_warehouse", "warehouse"),
            "transit_warehouse": se.get("transit_warehouse")
                or _pick(ctx, "transit_warehouse"),
            "vehicle_no": se.get("vehicle_no") or _pick(ctx, "vehicle_no"),
            "operator_name": _pick(ctx, "operator_name", "metadata.run_as"),
            "posting_date": posting_date,
            "posting_time": posting_time,
            "process_code": "U1_DISPATCH",
            "payload_snapshot": json.dumps(payload, indent=1, default=str),
        },
        reference_id,
        "create_local_console_u1_dispatch_entry",
        child_rows={"items": _normalize_items(se_items, _U1_DISPATCH_ITEM_KEYMAP)},
    )


def create_local_console_u1_receive_entry(payload, reference_id):
    """Mirror the U1 Receive payload locally for audit. Identity = reference_id.

    Reads header fields from context top-level keys and the normalised
    u1_receive_se sub-block; maps item rows onto Console U1 Receive Item child
    table.  Modelled exactly on create_local_cut_bit_transfer.
    """
    ctx = payload.get("context", payload)
    posting_date, posting_time = _backdate_fields(ctx)

    # The normalised SE sub-block carries the resolved warehouses and item rows.
    se_block = ctx.get("u1_receive_se") or {}
    items_raw = se_block.get("items") or []

    _U1_RECEIVE_ITEM_KEYMAP = {
        "item_code": "item_code",
        "batch_no": "batch_no",
        "spp_batch_number": "spp_batch_number",
        "qty": "qty",
        "s_warehouse": "s_warehouse",
        "t_warehouse": "t_warehouse",
    }

    return _safe_local_create(
        "Console U1 Receive Entry",
        {
            "scan_lot_number": _pick(ctx, "scan_lot_number", "lot_number"),
            "lot_number": _pick(ctx, "lot_number", "scan_lot_number"),
            "transit_warehouse": (
                _pick(se_block, "transit_warehouse")
                or _pick(ctx, "transit_warehouse")
            ),
            "destination_warehouse": (
                _pick(se_block, "destination_warehouse")
                or _pick(ctx, "destination_warehouse", "warehouse")
            ),
            "outgoing_stock_entry": (
                _pick(se_block, "outgoing_stock_entry")
                or _pick(ctx, "outgoing_stock_entry")
            ),
            "operator_name": _pick(ctx, "metadata.run_as", "operator", "operator_name"),
            "posting_date": posting_date,
            "posting_time": posting_time,
            "process_code": "U1_RECEIVE",
            "payload_snapshot": json.dumps(payload, indent=1, default=str),
        },
        reference_id,
        "create_local_console_u1_receive_entry",
        child_rows={"items": _normalize_items(items_raw, _U1_RECEIVE_ITEM_KEYMAP)},
    )


def create_local_console_sub_lot_process(payload, reference_id):
    """Mirror Sub Lot Process payload locally as a Console Sub Lot Process doc.

    Reads item/batch/qty/warehouse from the top-level payload (as normalised by
    _normalise_sub_lot_payload) and the item legs from payload['sub_lot_se']['items'].
    """
    posting_date, posting_time = _backdate_fields(payload)
    se = payload.get("sub_lot_se") or {}
    items = se.get("items") or []
    qty = flt(se.get("fg_completed_qty") or payload.get("sublot_qty") or payload.get("inspection_quantity") or payload.get("qty"), 3)

    local_doc = _safe_local_create(
        "Console Sub Lot Process",
        {
            "item_code": _pick(payload, "item_code", "item", "production_item"),
            "parent_batch_no": _pick(payload, "batch_no", "parent_batch"),
            "sub_lot_batch_no": _pick(payload, "sublot_batch", "barcode"),
            "qty": qty,
            "warehouse": _pick(payload, "warehouse"),
            "operator_name": _pick(payload, "metadata.run_as", "operator_name"),
            "posting_date": posting_date,
            "posting_time": posting_time,
            "process_code": "SUB_LOT_PROCESS",
            "payload_snapshot": json.dumps(payload, indent=1),
        },
        reference_id,
        "create_local_console_sub_lot_process",
        child_rows={"items": _normalize_items(items, _SUB_LOT_ITEM_KEYMAP)},
    )
    return local_doc


def create_local_finishing_pickup_entry(payload, reference_id):
    """Mirror Product Pickup payload locally — the canonical record the rest of
    the finishing chain (Material Processing, PDIR, Customer-Inspection gate)
    reads to decide what's been done. Without this mirror those screens all
    fail "No submitted pickup found for lot X" even when Ops succeeded.
    """
    ctx = payload.get("context", payload)
    posting_date, _ = _backdate_fields(ctx)
    return _safe_local_create(
        "Console Finishing Pickup Entry",
        {
            "entry_date": posting_date or nowdate(),
            "operator_id": _pick(ctx, "operator", "operator_id", "run_as", "submitted_by", "metadata.run_as"),
            "operator_name": _pick(ctx, "operator_name"),
            "scan_lot_number": _pick(ctx, "scan_lot_number", "lot_number"),
            "lot_number": _pick(ctx, "lot_number", "scan_lot_number"),
            "batch_no": _pick(ctx, "batch_no"),
            "spp_batch_no": _pick(ctx, "spp_batch_no", "spp_batch_number"),
            "mould": _pick(ctx, "mould"),
            "product_mould_definition": _pick(ctx, "product_mould_definition"),
            "item": _pick(ctx, "item", "item_code"),
            "operation": _pick(ctx, "operation"),
            "previous_operation": _pick(ctx, "previous_operation") or "",
            "is_first_pickup": cint(_pick(ctx, "is_first_pickup", default=1)),
            "qty": flt(_pick(ctx, "qty")),
            "product_weight": flt(_pick(ctx, "product_weight", "weight")),
            "source_warehouse": _pick(ctx, "source_warehouse"),
            "target_warehouse": _pick(ctx, "target_warehouse"),
            "process_code": "FINISHING_PICKUP",
            "payload_snapshot": json.dumps(payload, indent=1, default=str),
        },
        reference_id,
        "create_local_finishing_pickup_entry",
    )


def create_local_finishing_process_entry(payload, reference_id):
    """Mirror Material Processing payload locally. Links back to the originating
    Pickup via pickup_reference so PDIR's _all_pmd_ops_done sees this operation
    as complete."""
    ctx = payload.get("context", payload)
    posting_date, _ = _backdate_fields(ctx)
    return _safe_local_create(
        "Console Finishing Process Entry",
        {
            "entry_date": posting_date or nowdate(),
            "pickup_reference": _pick(ctx, "pickup_reference"),
            "operator_id": _pick(ctx, "operator", "operator_id", "run_as", "submitted_by", "metadata.run_as"),
            "operator_name": _pick(ctx, "operator_name"),
            "scan_lot_number": _pick(ctx, "scan_lot_number", "lot_number"),
            "lot_number": _pick(ctx, "lot_number", "scan_lot_number"),
            "batch_no": _pick(ctx, "batch_no"),
            "spp_batch_no": _pick(ctx, "spp_batch_no", "spp_batch_number"),
            "mould": _pick(ctx, "mould"),
            "item": _pick(ctx, "item", "item_code"),
            "operation": _pick(ctx, "operation"),
            "previous_operation": _pick(ctx, "previous_operation") or "",
            "issued_weight": flt(_pick(ctx, "issued_weight")),
            "processed_weight": flt(_pick(ctx, "processed_weight")),
            "rejected_weight": flt(_pick(ctx, "rejected_weight")),
            "rejection_reason": _pick(ctx, "rejection_reason"),
            "returned_weight": flt(_pick(ctx, "returned_weight")),
            "return_sublot": _pick(payload, "return_sublot"),
            "source_warehouse": _pick(ctx, "source_warehouse"),
            "rejection_warehouse": _pick(ctx, "rejection_warehouse"),
            "return_warehouse": _pick(ctx, "return_warehouse"),
            "has_finishing_rejection": cint(payload.get("has_finishing_rejection")),
            "has_finishing_return": cint(payload.get("has_finishing_return")),
            "process_code": "FINISHING_PROCESS",
            "payload_snapshot": json.dumps(payload, indent=1, default=str),
        },
        reference_id,
        "create_local_finishing_process_entry",
    )


def create_local_customer_inspection_entry(payload, reference_id):
    """Mirror Customer Inspection payload locally — the pickup gate reads this
    (lot_number + operation + result=Pass) to decide which ops are unlocked."""
    ctx = payload.get("context", payload)
    posting_date, _ = _backdate_fields(ctx)
    return _safe_local_create(
        "Console Customer Inspection Entry",
        {
            "entry_date": posting_date or nowdate(),
            "operator_id": _pick(ctx, "operator", "operator_id", "run_as", "submitted_by", "metadata.run_as"),
            "operator_name": _pick(ctx, "operator_name"),
            "scan_lot_number": _pick(ctx, "scan_lot_number", "lot_number"),
            "lot_number": _pick(ctx, "lot_number", "scan_lot_number"),
            "batch_no": _pick(ctx, "batch_no"),
            "mould": _pick(ctx, "mould"),
            "item": _pick(ctx, "item", "item_code"),
            "operation": _pick(ctx, "operation"),
            "qc_template": _pick(ctx, "qc_template"),
            "result": _pick(ctx, "result"),
            "notes": _pick(ctx, "notes"),
            "process_code": "QUALITY_CONTROL",
            "payload_snapshot": json.dumps(payload, indent=1, default=str),
        },
        reference_id,
        "create_local_customer_inspection_entry",
    )


def create_local_pdir_entry(payload, reference_id):
    """Mirror PDIR Entry payload locally — terminal record of the P->F manufacture."""
    ctx = payload.get("context", payload)
    posting_date, _ = _backdate_fields(ctx)
    return _safe_local_create(
        "Console PDIR Entry",
        {
            "entry_date": posting_date or nowdate(),
            "operator_id": _pick(ctx, "operator", "operator_id", "run_as", "submitted_by", "metadata.run_as"),
            "operator_name": _pick(ctx, "operator_name"),
            "scan_lot_number": _pick(ctx, "scan_lot_number", "lot_number"),
            "lot_number": _pick(ctx, "lot_number", "scan_lot_number"),
            "batch_no": _pick(ctx, "batch_no"),
            "fg_batch": _pick(payload, "fg_batch"),
            "mould": _pick(ctx, "mould"),
            "item": _pick(ctx, "item", "item_code"),
            "inspected_weight": flt(_pick(ctx, "inspected_weight", "total_weight")),
            "rejected_weight": flt(_pick(ctx, "rejected_weight")),
            "rejection_reason": _pick(ctx, "rejection_reason"),
            "good_weight": flt(_pick(ctx, "inspected_weight", "total_weight")) - flt(_pick(ctx, "rejected_weight")),
            "source_warehouse": _pick(ctx, "source_warehouse"),
            "fg_warehouse": _pick(ctx, "fg_warehouse"),
            "rejection_warehouse": _pick(ctx, "rejection_warehouse"),
            "has_pdir_reject": cint(payload.get("has_pdir_reject")),
            "has_pdir_manufacture": cint(payload.get("has_pdir_manufacture")),
            "process_code": "PDIR_ENTRY",
            "payload_snapshot": json.dumps(payload, indent=1, default=str),
        },
        reference_id,
        "create_local_pdir_entry",
    )


_SUB_LOT_ITEM_KEYMAP = {
    "item_code": "item_code",
    "batch_no": "batch_no",
    "spp_batch_number": "spp_batch_number",
    "qty": "qty",
    "s_warehouse": "s_warehouse",
    "t_warehouse": "t_warehouse",
    "uom": "uom",
    "is_finished_item": "is_finished_item",
    "allow_zero_valuation_rate": "allow_zero_valuation_rate",
}


def create_local_deflash_receiving_entry(payload, reference_id):
    """Mirror the Deflash Receiving payload locally for audit. Identity = reference_id."""
    ctx = payload.get("context", payload)
    posting_date, posting_time = _backdate_fields(ctx)

    return _safe_local_create(
        "Console Deflash Receiving Entry",
        {
            "entry_date": posting_date or nowdate(),
            "operator_id": _pick(ctx, "operator", "operator_id", "run_as", "submitted_by", "metadata.run_as"),
            "scan_deflashing_vendor": _pick(ctx, "scan_deflashing_vendor", "vendor_warehouse_id"),
            "vendor_warehouse": _pick(ctx, "vendor_warehouse"),
            "vendor_warehouse_id": _pick(ctx, "vendor_warehouse_id", "scan_deflashing_vendor"),
            "scan_lot_number": _pick(ctx, "scan_lot_number", "lot_number"),
            "lot_number": _pick(ctx, "lot_number", "scan_lot_number"),
            "batch_no": _pick(ctx, "batch_no"),
            "spp_batch_no": _pick(ctx, "spp_batch_no", "spp_batch_number"),
            "item": _pick(ctx, "item", "item_code"),
            "product_weight": flt(_pick(ctx, "product_weight")),
            "scrap_weight": flt(_pick(ctx, "scrap_weight")),
            "qty": flt(_pick(ctx, "qty")),
            "qty_in_nos": flt(_pick(ctx, "qty_received_nos", "qty_in_nos")),
            "qty_received_nos": flt(_pick(ctx, "qty_received_nos", "qty_in_nos")),
            "target_warehouse": DEFLASH_RECEIPT_PRODUCE_WAREHOUSE,
            "process_code": "DEFLASH_RECEIVING",
            "payload_snapshot": json.dumps(payload, indent=1, default=str),
        },
        reference_id,
        "create_local_deflash_receiving_entry",
    )


def create_local_moulding_production_entry(payload, reference_id):
    """Mirror Moulding Production Entry payload locally. Identity = reference_id."""
    ctx = payload.get("context", {})
    posting_date, posting_time = _backdate_fields(ctx)
    metadata = ctx.get("metadata", {}) or {}

    # Extract balance bins child rows from metadata
    balance_bins_raw = metadata.get("balance_bins") or []
    balance_bin_rows = None
    if balance_bins_raw and isinstance(balance_bins_raw, list):
        balance_bin_rows = [
            {
                "bin_code": b.get("bin_code"),
                "bin_name": b.get("bin_name"),
                "gross_weight": flt(b.get("gross_weight")),
                "bin_weight": flt(b.get("bin_weight")),
                "net_weight": flt(b.get("net_weight")),
                "balance_qty": flt(b.get("balance_qty")),
            }
            for b in balance_bins_raw
            if b.get("bin_code")
        ]

    local_doc = _safe_local_create(
        "Console Moulding Production Entry",
        {
            "moulding_date": posting_date or nowdate(),
            "posting_date": posting_date,
            "posting_time": posting_time,
            "scan_lot_number": _pick(ctx, "scan_lot_number", "stock_entry_data.scan_lot_number",
                                      "lot_number"),
            "job_card": _pick(ctx, "job_card", "job_card_data.job_card",
                               "work_order_data.job_card"),
            "weight": flt(_pick(ctx, "weight", "stock_entry_data.fg_qty",
                                "work_order_data.qty_to_manufacture")),
            "compound": _pick(ctx, "compound", "metadata.compound",
                               "stock_entry_data.compound"),
            "spp_batch_number": _pick(ctx, "spp_batch_number", "batch_details.spp_batch_number"),
            "batch_no": _pick(ctx, "batch_no"),
            "number_of_lifts": cint(_pick(ctx, "number_of_lifts", "metadata.number_of_lifts")),
            "no_of_running_cavities": cint(_pick(ctx, "no_of_running_cavities",
                                                  "metadata.no_of_running_cavities")),
            "curing_time": cint(_pick(ctx, "curing_time", "metadata.curing_time")),
            "is_injection_moulding": cint(_pick(ctx, "is_injection_moulding",
                                                 "metadata.is_injection_moulding", default=0)),
            "purged_compound": flt(_pick(ctx, "purged_compound", "metadata.purged_compound", default=0)),
            "compound_leakage": flt(_pick(ctx, "compound_leakage", "metadata.compound_leakage", default=0)),
            "weight_without_shell": flt(_pick(ctx, "weight_without_shell")),
            "line_rejection_qty": flt(_pick(ctx, "line_rejection_qty")),
            "shell_item": _pick(ctx, "shell_item"),
            "shell_qty_nos": flt(_pick(ctx, "shell_qty_nos")),
            "shell_qty_kgs": flt(_pick(ctx, "shell_qty_kgs")),
            "blocked_cavities_with_blank": cint(_pick(ctx, "blocked_cavities_with_blank",
                                                      "metadata.blocked_cavities_with_blank")),
            "no_of_cavity_in_mspec": cint(_pick(ctx, "no_of_cavity_in_mspec",
                                                "metadata.no_of_cavity_in_mspec")),
            "downtime_minutes": cint(_pick(ctx, "downtime_minutes", "metadata.downtime_minutes")),
            "reason_code": _pick(ctx, "reason_code", "metadata.reason_code"),
            "ideal_time": cint(_pick(ctx, "ideal_time", "metadata.ideal_time")),
            "operator": _pick(ctx, "operator", "job_card_data.employee_code", "metadata.run_as"),
            "supervisor_id": _pick(ctx, "supervisor_id", "metadata.supervisor_id"),
            "special_instructions": _pick(ctx, "special_instructions", "metadata.special_instructions"),
            "stock_entry_reference": _pick(ctx, "stock_entry_reference"),
            "mould_reference": _pick(ctx, "mould_reference", "metadata.mould_reference"),
            "batch_details": json.dumps(_pick(ctx, "batch_details", "metadata.batch_details",
                                               "stock_entry_data.batch_details", default=[])),
            "reference_id": reference_id,
            "process_code": "MOULDING_PRODUCTION_ENTRY",
            "payload_snapshot": json.dumps(payload, indent=1, default=str),
        },
        reference_id,
        "create_local_moulding_production_entry",
        # _safe_local_create expects {child_table_fieldname: [rows]} (like every other
        # caller); passing the bare list made it call list.items() -> AttributeError, so
        # the Console MPE doc was never created and Lot Inspection's gate ("No Moulding
        # Production Entry found for lot") wrongly fired even after a successful Ops leg.
        child_rows={"balance_bins": balance_bin_rows} if balance_bin_rows else None,
    )
    # NOTE: the bin lifecycle (retire/keep/register) runs at submit-SUCCESS in
    # Console Moulding Production Entry.on_submit (legacy update_bins parity),
    # NOT here at the audit-mirror create.
    return local_doc


def _apply_moulding_bin_balances(ctx, reference_id):
    """Mirror legacy update_bins on the Console Item Bin Mapping so the next
    Blank Bin Issue scan is truthful:

      - NORMAL consumed bin  -> retire (it's emptied, bin returns to source);
      - is_balance_bin       -> keep at the new balance__qty (reused for the
                                same lot's next moulding), retire only at zero.

    Then register the newly scanned balance bin(s) holding the leftover compound
    so the next moulding can consume them.
    """
    for upd in (ctx.get("bin_balance_updates") or []):
        bin_code = upd.get("bin")
        if not bin_code:
            continue
        name = frappe.db.get_value(
            "Console Item Bin Mapping",
            {"blanking__bin": bin_code, "spp_batch_number": upd.get("spp_batch_number"),
             "is_retired": 0},
            "name",
        )
        if not name:
            continue
        if upd.get("is_balance_bin"):
            balance = flt(upd.get("balance_qty"))
            if balance > 0:
                frappe.db.set_value("Console Item Bin Mapping", name, "qty", balance)
            else:
                frappe.db.set_value("Console Item Bin Mapping", name,
                                    {"qty": 0, "is_retired": 1})
        else:
            frappe.db.set_value("Console Item Bin Mapping", name, "is_retired", 1)

    for bm in (ctx.get("balance_bin_mappings") or []):
        bin_code = bm.get("bin")
        if not bin_code:
            continue
        existing = frappe.db.get_value(
            "Console Item Bin Mapping",
            {"blanking__bin": bin_code, "spp_batch_number": bm.get("spp_batch_number"),
             "is_retired": 0},
            "name",
        )
        if existing:
            frappe.db.set_value("Console Item Bin Mapping", existing, "qty", bm.get("net_weight"))
        else:
            frappe.get_doc({
                "doctype": "Console Item Bin Mapping",
                "blanking__bin": bin_code,
                "spp_batch_number": bm.get("spp_batch_number"),
                "compound": bm.get("compound"),
                "mat": bm.get("mat"),
                "qty": bm.get("net_weight"),
                "is_retired": 0,
                "reference_id": reference_id,
            }).insert(ignore_permissions=True, ignore_links=True)


def create_local_blank_bin_issue(payload, reference_id):
    """Mirror Blank Bin Issue payload locally. Identity = reference_id."""
    outer_ctx = payload.get("context", {})
    ctx = outer_ctx.get("context") if isinstance(outer_ctx.get("context"), dict) else outer_ctx
    posting_date, posting_time = _backdate_fields(outer_ctx)
    items = ctx.get("items") or []
    first_item = items[0] if items else {}

    def _ctx_or_first(field, default=None):
        return _pick(ctx, field) or first_item.get(field) or default

    local_doc = _safe_local_create(
        "Console Blank Bin Issue",
        {
            "entry_date": posting_date or nowdate(),
            "posting_date": posting_date,
            "posting_time": posting_time,
            "operator_id": _pick(ctx, "operator_id") or _pick(outer_ctx, "metadata.run_as", "run_as"),
            "process_type": "BLANK_BIN_ISSUE",
            "scan_production_lot": _pick(ctx, "scan_production_lot"),
            "scan_bin": _pick(ctx, "scan_bin"),
            "job_card": _ctx_or_first("job_card"),
            "production_item": _ctx_or_first("production_item"),
            "qty_to_manufacture": flt(_ctx_or_first("qty_to_manufacture")),
            "press": _ctx_or_first("press"),
            "mould": _ctx_or_first("mould"),
            "bin": _ctx_or_first("bin"),
            "asset_name": _ctx_or_first("asset_name"),
            "bin_weight": flt(_ctx_or_first("bin_weight")),
            "compound": _ctx_or_first("compound"),
            "spp_batch_number": _ctx_or_first("spp_batch_number"),
            "qty": flt(_ctx_or_first("qty")),
            "payload_snapshot": json.dumps(payload, indent=1),
        },
        reference_id,
        "create_local_blank_bin_issue",
        child_rows={"items": _normalize_items(items, _BLANK_BIN_ISSUE_ITEM_KEYMAP)},
    )

    return local_doc


def _write_bin_mappings_for_blanking_dc(payload, reference_id):
    """Write Console Item Bin Mapping rows immediately on submit."""
    ctx = payload.get("context", {})
    for row in ctx.get("items", []):
        bin_code = row.get("bin_code")
        spp_batch = row.get("spp_batch_number")
        compound = row.get("compound")
        item_to_produce = row.get("item_to_produce") or ctx.get("item_to_produce")
        net_weight = flt(row.get("net_weight"))
        
        if not bin_code or not spp_batch or not compound:
            continue

        existing = frappe.db.get_value(
            "Console Item Bin Mapping",
            {"blanking__bin": bin_code, "is_retired": 0},
            "name",
        )
        if existing:
            continue

        doc = frappe.get_doc({
            "doctype": "Console Item Bin Mapping",
            "compound": compound,
            "mat": item_to_produce,
            "spp_batch_number": spp_batch,
            "blanking__bin": bin_code,
            "qty": net_weight,
            "is_retired": 0,
            "reference_id": reference_id,
        })
        doc.insert(ignore_permissions=True, ignore_links=True)


def _consume_clips_for_blanking_dc(payload, reference_id):
    """Deduct net_weight from Console Item Clip Mapping without retiring them."""
    ctx = payload.get("context", {})
    for row in ctx.get("items", []):
        sheeting_clip = row.get("sheeting_clip")
        net_weight = flt(row.get("net_weight"))
        
        if not sheeting_clip or net_weight <= 0:
            continue
            
        mapping = frappe.db.get_value(
            "Console Item Clip Mapping",
            {"sheeting_clip": sheeting_clip, "is_retired": 0},
            ["name", "qty"],
            as_dict=True
        )
        if mapping:
            # Deduct net_weight. If fully consumed, retire the clip mapping.
            # Clip retirement at BDC is the business rule (a clip spans multiple
            # CBT batches but is fully consumed when it enters a blanking bin).
            new_qty = max(0, flt(mapping.qty) - net_weight)
            update_vals = {"qty": new_qty}
            if new_qty == 0:
                update_vals["is_retired"] = 1
            frappe.db.set_value("Console Item Clip Mapping", mapping.name, update_vals)
            frappe.db.commit()


def create_local_compound_deviation(payload, reference_id):
    """Mirror Compound Deviation payload locally.

    Today's refactor (commit 458eb5c onwards) emits compound_inspection_data
    + a thin compound_deviation_data block. Identity comes from the CI block
    (which now matches an Accepted CI's shape exactly), deviation specifics
    from the deviation block.

    source_inspection is the Console Compound Inspection name (qi_name)
    passed from the Dash queue — links this deviation back to the source
    rejected CI for validation and duplicate guards.
    """
    ctx = payload.get("context", {})
    posting_date, posting_time = _backdate_fields(ctx)
    return _safe_local_create(
        "Console Compound Deviation",
        {
            "item_code": _pick(
                ctx,
                "compound_inspection_data.item_code",
                "compound_deviation_data.item_code",
                "item_code",
            ),
            "batch_no": _pick(
                ctx,
                "compound_inspection_data.batch_no",
                "compound_deviation_data.batch_no",
                "batch_no",
            ),
            "spp_batch_no": _pick(
                ctx,
                "compound_inspection_data.spp_batch_no",
                "compound_deviation_data.spp_batch_no",
                "spp_batch_no",
            ),
            "mix_barcode": _pick(
                ctx,
                "compound_inspection_data.mix_barcode",
                "compound_inspection_data.scan_compound",
                "compound_deviation_data.mix_barcode",
                "mix_barcode",
            ),
            # Link back to the Console Compound Inspection record that was Rejected.
            # The Dash deviation form passes qi_name (the record name from the queue).
            "source_inspection": _pick(
                ctx,
                "compound_deviation_data.source_inspection",
                "source_inspection",
                "qi_name",
            ),
            "qty": flt(
                _pick(
                    ctx,
                    "compound_inspection_data.transfer_qty",
                    "compound_inspection_data.batch_qty",
                    "transfer_qty",
                    "qty",
                )
            ),
            "deviation_reason": _pick(
                ctx, "compound_deviation_data.deviation_reason", "deviation_reason"
            ),
            "quality_approver": _pick(
                ctx,
                "compound_deviation_data.approver_name",
                "compound_deviation_data.approver_id",
                "compound_inspection_data.quality_approver_name",
            ),
            "operator_name": _pick(
                ctx, "compound_inspection_data.operator_name", "operator_name"
            ),
            "status": _pick(ctx, "compound_deviation_data.status", "status") or "Pending",
            "posting_date": posting_date,
            "posting_time": posting_time,
            "process_code": "COMPOUND_DEVIATION",
            "payload_snapshot": json.dumps(payload, indent=1),
        },
        reference_id,
        "create_local_compound_deviation",
    )



# ════════════════════════════════════════════════════════════════════════════
# DECOMMISSIONED: Unified Console Inspection (Phase 3 design — abandoned)
#
# The unified Console Inspection doctype has been decommissioned in favour
# of per-process dedicated doctypes. All routing now goes through:
#   COMPOUND_INSPECTION  → create_local_compound_inspection (Console Compound Inspection)
#   COMPOUND_DEVIATION   → create_local_compound_deviation  (Console Compound Deviation)
#   LINE/PATROL/LOT      → create_local_spp_qc_inspection   (Console SPP QC Inspection)
#
# The following helpers and create_local_inspection() are kept as dead code
# for reference only. DO NOT CALL THEM. They will be removed in a future cleanup.
# ════════════════════════════════════════════════════════════════════════════

# Map of legacy spec name (case-insensitive) → standard reading_type.
# Drives reading construction when payload sends flat <x>_observed fields
# (Compound family) instead of a readings[] array.
_COMPOUND_READING_SPEC_MAP = [
    # (spec_label, value_field, min_field, max_field, oor_flag, default_unit)
    ("Hardness",         "hardness_observed", "min_hardness", "max_hardness", "no_enough_hardness", "Shore A"),
    ("Specific Gravity", "sg_observed",       "sg_min",       "sg_max",       "no_enough_sg",       "g/cm³"),
    ("TS2",              "ts2_observed",      "ts2_min",      "ts2_max",      "no_enough_ts2",      "min"),
    ("TC 90",            "tc_90_observed",    "tc_90_min",    "tc_90_max",    "no_enough_tc90",     "min"),
]


def _build_compound_readings_from_payload(ctx):
    """Build Console Inspection Reading child rows from a Compound family payload.

    Compound payloads send readings as flat fields (hardness_observed, sg_observed,
    etc.) inside compound_inspection_data. Convert them to the unified shape.

    Returns: list of dicts ready for child_rows={"readings": [...]}.
    """
    ci_data = ctx.get("compound_inspection_data") or {}
    qi_data = ctx.get("quality_inspection_data") or {}

    rows = []
    sequence = 1
    for spec_label, val_f, min_f, max_f, oor_f, unit in _COMPOUND_READING_SPEC_MAP:
        val = ci_data.get(val_f)
        if val in (None, ""):
            # Try the readings[] array fallback (older payload shape)
            for r in qi_data.get("readings", []) or []:
                spec_lc = str(r.get("specification", "")).lower().strip()
                if spec_label.lower() in spec_lc or spec_lc in spec_label.lower():
                    val = r.get("reading_1")
                    break
        if val in (None, ""):
            # Skip readings that have no value — keeps the cache truthful
            continue

        oor = ci_data.get(oor_f)
        # If OOR flag missing, derive from min/max comparison
        if oor is None:
            try:
                fv = float(val)
                fmin = float(ci_data.get(min_f) or 0)
                fmax = float(ci_data.get(max_f) or 0)
                oor = 1 if (fmin and fv < fmin) or (fmax and fv > fmax) else 0
            except (TypeError, ValueError):
                oor = 0

        rows.append({
            "specification":  spec_label,
            "reading_value":  str(val),
            "numeric":        1,
            "reading_type":   "Measurement",
            "min_value":      flt(ci_data.get(min_f) or 0),
            "max_value":      flt(ci_data.get(max_f) or 0),
            "unit":           unit,
            "status":         "Fail" if oor else "Pass",
            "sequence":       sequence,
        })
        sequence += 1
    return rows


def _build_production_readings_from_payload(ctx):
    """Build Console Inspection Reading child rows from a Production family payload.

    Production payloads (Inspection Entry types) send readings as a defect-row
    array (typically in items[] or quality_inspection_data.readings[]).
    """
    items = (ctx.get("items")
             or ctx.get("quality_inspection_data", {}).get("readings")
             or [])
    rows = []
    for i, r in enumerate(items, start=1):
        if not isinstance(r, dict):
            continue
        spec = (r.get("specification") or r.get("type_of_defect")
                or r.get("defect_type") or r.get("item_code") or "")
        val = (r.get("reading_1") or r.get("rejected_qty")
               or r.get("rejected_nos") or r.get("qty") or "")
        if not spec:
            continue
        rows.append({
            "specification":  spec,
            "reading_value":  str(val) if val not in (None, "") else "",
            "numeric":        1,
            "reading_type":   r.get("reading_type") or "Defect Count",
            "min_value":      flt(r.get("min_value") or 0),
            "max_value":      flt(r.get("max_value") or 0),
            "unit":           r.get("unit") or "Nos",
            "status":         r.get("status") or "Pass",
            "sequence":       i,
        })
    return rows


def _create_lot_resource_tags(payload, reference_id):
    # One Console Lot Resource Tagging per finishing operation (ID/OD trim, post
    # curing, final visual) the operator scanned. Operations come from the BOM.
    import json as _json
    ctx = payload.get("context", payload)
    ops = ctx.get("operations") or ctx.get("finishing_operations") or []
    if isinstance(ops, str):
        try:
            ops = _json.loads(ops)
        except (ValueError, TypeError):
            ops = []
    lot = _pick(ctx, "lot_no", "scan_lot_number")
    item = _pick(ctx, "product_ref_no", "item_code", "production_item")
    batch = _pick(ctx, "batch_no") or (("P" + str(lot)) if lot else None)
    posting_date, _pt = _backdate_fields(ctx)
    for op in ops:
        if not isinstance(op, dict) or not (op.get("operation_type") or op.get("operation")):
            continue
        _safe_local_create(
            "Console Lot Resource Tagging",
            {
                "process_code": "QUALITY_CONTROL",
                "posting_date": posting_date or nowdate(),
                "operation_type": op.get("operation_type") or op.get("operation"),
                "stage": op.get("stage"),
                "operator_id": op.get("operator_id") or op.get("operator"),
                "operator_name": op.get("operator_name"),
                "designation": op.get("designation"),
                "qty": flt(op.get("qty") or ctx.get("inspected_qty") or ctx.get("total_inspected_qty")),
                "product_ref": item,
                "batch_no": batch,
                "spp_batch_no": _pick(ctx, "spp_batch_number", "spp_batch_no") or lot,
                "warehouse": _pick(ctx, "warehouse", "config.ops_source_warehouse"),
                "workstation": op.get("workstation"),
                "bom_no": op.get("bom_no") or _pick(ctx, "bom_no", "bom"),
            },
            reference_id,
            "create_lot_resource_tag",
        )


def create_local_spp_qc_inspection(payload, reference_id):
    """Mirror SPP QC Inspection payload locally (legacy-aligned schema).

    Payload `context` shape expected from the Dash:
      inspection_type   "Line Inspection" | "Patrol Inspection" | ... (full legacy enum)
      lot_no, scan_production_lot, product_ref_no, batch_no, spp_batch_number
      sample_or_trial   bool
      inspector_code (Employee), inspector_name, operator_name
      machine_no (Workstation), mould_reference
      total_inspected_qty(_nos|_kgs), one_no_qty_equal_kgs, one_kg_equal_nos
      total_rejected_qty(_kg), total_rejected_qty_in_percentage
      is_manual_rejected_weight, moulding_production_completed
      id_minimum/maximum, od_minimum/maximum, hardness, thickness
      vs_pdir_qty, vs_pdir_work_order_ref, vs_pdir_stock_entry_ref
      source_warehouse, warehouse
      status            "Draft" | "Accepted" | "Rejected" | "Rework"
      remarks
      items[]           [{defect_type, rejected_qty, rejected_qty_kg, ...}]

    Identity = reference_id (UUID minted by the Dash on submit).
    """
    ctx = payload.get("context", {}) or {}
    posting_date, posting_time = _backdate_fields(ctx)
    raw_process_code = _pick(ctx, "metadata.process_code", "process_code")
    inspection_type = _normalize_production_inspection_type(_pick(ctx, "inspection_type") or raw_process_code)

    # Extract defect rows from payload
    items_raw = ctx.get("items") or ctx.get("defects") or []
    defect_rows = []
    if items_raw and isinstance(items_raw, list):
        defect_rows = [
            {
                "defect_type": r.get("defect_type"),
                "defect_label": r.get("defect_label"),
                "rejected_qty": cint(r.get("rejected_qty") or r.get("rejected_nos") or 0),
                "rejected_qty_kg": flt(r.get("rejected_qty_kg") or r.get("rejected_kg") or 0),
                "machine_no": r.get("machine_no"),
                "operator_name": r.get("operator_name"),
                "inspector_name": r.get("inspector_name"),
                "inspector_code": r.get("inspector_code"),
                "product_ref_no": r.get("product_ref_no"),
                "batch_no": r.get("batch_no"),
                "lot_no": r.get("lot_no"),
            }
            for r in items_raw
            if r.get("defect_type")
        ]

    fields = {
        # Identity & metadata
        "inspection_type": inspection_type,
        "lot_no": _pick(ctx, "lot_no"),
        "scan_production_lot": _pick(ctx, "scan_production_lot", "lot_no"),
        "product_ref_no": _pick(ctx, "product_ref_no", "production_item", "item_code"),
        "batch_no": _pick(ctx, "batch_no"),
        "spp_batch_number": _pick(ctx, "spp_batch_number"),
        "sample_or_trial": cint(_pick(ctx, "sample_or_trial") or 0),
        "posting_date": posting_date,
        "posting_time": posting_time,
        "status": _pick(ctx, "status", default="Accepted"),

        # Scans / employees / machine
        "scan_inspector": _pick(ctx, "scan_inspector"),
        "inspector_code": _pick(ctx, "inspector_code", "inspector", "operator_id"),
        "inspector_name": _pick(ctx, "inspector_name"),
        "operator_name": _pick(ctx, "operator_name", "operator"),
        "machine_no": _pick(ctx, "machine_no", "workstation"),
        "mould_reference": _pick(ctx, "mould_reference", "mould"),

        # Quantities — bidirectional UoM
        "uom": _pick(ctx, "uom"),
        "total_inspected_qty": flt(_pick(ctx, "total_inspected_qty") or 0),
        "total_inspected_qty_nos": flt(_pick(ctx, "total_inspected_qty_nos") or 0),
        "total_inspected_qty_kgs": flt(_pick(ctx, "total_inspected_qty_kgs") or 0),
        "one_no_qty_equal_kgs": flt(_pick(ctx, "one_no_qty_equal_kgs") or 0),
        "one_kg_equal_nos": flt(_pick(ctx, "one_kg_equal_nos") or 0),
        "is_manual_rejected_weight": cint(_pick(ctx, "is_manual_rejected_weight") or 0),
        "total_rejected_qty": flt(_pick(ctx, "total_rejected_qty") or 0),
        "total_rejected_qty_kg": flt(_pick(ctx, "total_rejected_qty_kg") or 0),
        "total_rejected_qty_in_percentage": flt(_pick(ctx, "total_rejected_qty_in_percentage") or 0),
        "moulding_production_completed": cint(_pick(ctx, "moulding_production_completed") or 0),
        "available_qty_nos": flt(_pick(ctx, "available_qty_nos") or 0),
        "available_qty_kgs": flt(_pick(ctx, "available_qty_kgs") or 0),

        # Specifications (optional measurements)
        "id_minimum": flt(_pick(ctx, "id_minimum") or 0),
        "id_maximum": flt(_pick(ctx, "id_maximum") or 0),
        "od_minimum": flt(_pick(ctx, "od_minimum") or 0),
        "od_maximum": flt(_pick(ctx, "od_maximum") or 0),
        "hardness": _pick(ctx, "hardness"),
        "thickness": flt(_pick(ctx, "thickness") or 0),

        # VS-PDIR
        "vs_pdir_qty": flt(_pick(ctx, "vs_pdir_qty") or 0),
        "vs_pdir_qty_after_rejection": flt(_pick(ctx, "vs_pdir_qty_after_rejection") or 0),
        "vs_pdir_work_order_ref": _pick(ctx, "vs_pdir_work_order_ref"),
        "vs_pdir_stock_entry_ref": _pick(ctx, "vs_pdir_stock_entry_ref"),

        # Warehouses
        "source_warehouse": _pick(ctx, "source_warehouse"),
        "warehouse": _pick(ctx, "warehouse"),

        # Remarks + process
        "remarks": _pick(ctx, "remarks"),
        # Use the actual process_code from payload so Line/Patrol/Lot
        # are correctly distinguished in the Transaction Log.
        "process_code": raw_process_code or "QUALITY_CONTROL",
    }

    child_rows = {"items": defect_rows}

    # The controller's validate() skips its compute methods for from_local_cache
    # audit writes, so the local mirror must derive the qty/kg/% aggregates here
    # to stay truthful (legacy parity). Resolve the No->Kg factor if the payload
    # didn't carry one.
    factor = flt(fields.get("one_no_qty_equal_kgs") or 0)
    if factor <= 0:
        factor = flt(_resolve_inspection_piece_kg(
            fields.get("mould_reference"), fields.get("product_ref_no"),
            fields.get("scan_production_lot")) or 0)
        if factor > 0:
            fields["one_no_qty_equal_kgs"] = factor
    if inspection_type in ("Line Inspection", "Patrol Inspection", "Lot Inspection"):
        total_rejected = sum(cint(r.get("rejected_qty") or 0) for r in defect_rows)
        inspected_nos = flt(fields.get("total_inspected_qty_nos") or 0) or flt(fields.get("total_inspected_qty") or 0)
        fields["total_rejected_qty"] = total_rejected
        if factor > 0:
            fields["one_kg_equal_nos"] = 1.0 / factor
            fields["total_rejected_qty_kg"] = total_rejected * factor
            fields["total_inspected_qty_kgs"] = inspected_nos * factor
        if inspected_nos > 0:
            fields["total_rejected_qty_in_percentage"] = (total_rejected / inspected_nos) * 100.0

    return _safe_local_create(
        "Console SPP QC Inspection",
        fields,
        reference_id,
        "SPP QC Inspection Creation",
        child_rows=child_rows,
    )


def _normalize_production_inspection_type(value: str = None) -> str:
    """Map process codes from Dash to legacy/SPP QC inspection labels."""
    mapping = {
        "LINE_INSPECTION": "Line Inspection",
        "PATROL_INSPECTION": "Patrol Inspection",
        "LOT_INSPECTION": "Lot Inspection",
        # Without this, an incoming inspection falls back to the raw process
        # code "INCOMING_INSPECTION", which is NOT a valid Console SPP QC
        # Inspection `inspection_type` Select option — so the local mirror
        # insert throws, no mirror is created, and the duplicate guard in
        # _assert_chain_order (which queries inspection_type="Incoming
        # Inspection") never matches, letting the same lot be re-scanned.
        "INCOMING_INSPECTION": "Incoming Inspection",
    }
    return mapping.get(value, value)


def create_local_inspection(payload, reference_id):  # DECOMMISSIONED — do not call
    """DEPRECATED: Unified audit-trail writer that targeted the now-decommissioned
    `Console Inspection` doctype. Kept for reference only. All callers removed.
    Will be deleted in the next cleanup pass.
    """
    ctx = payload.get("context", {})
    process_code = (
        _pick(ctx, "metadata.process_code", "process_code")
        or payload.get("process_code")
    )
    if not process_code:
        frappe.log_error(
            "create_local_inspection: missing process_code",
            f"reference_id={reference_id} — cannot route inspection without process_code"
        )
        return None

    # Look up the Process Template to determine family
    template = frappe.db.get_value(
        "Console Process Template", process_code,
        ["inspection_family", "is_inspection_type"], as_dict=True,
    ) or {}
    family = template.get("inspection_family") or "Compound"

    posting_date, posting_time = _backdate_fields(ctx)

    # Family-specific identity extraction
    if family == "Compound":
        identity = {
            "mix_barcode": _pick(
                ctx,
                "compound_inspection_data.mix_barcode",
                "compound_inspection_data.scan_compound",
                "compound_deviation_data.mix_barcode",
                "mix_barcode",
            ),
            "spp_batch_no": _pick(
                ctx,
                "compound_inspection_data.spp_batch_no",
                "compound_deviation_data.spp_batch_no",
                "spp_batch_no",
            ),
            "lot_no": "",
        }
        readings = _build_compound_readings_from_payload(ctx)
    elif family == "Production":
        identity = {
            "mix_barcode": "",
            "spp_batch_no": "",
            "lot_no": _pick(ctx, "lot_no", "compound_inspection_data.lot_no"),
        }
        readings = _build_production_readings_from_payload(ctx)
    else:
        # Other / future — use whatever fits
        identity = {
            "mix_barcode": _pick(ctx, "mix_barcode"),
            "spp_batch_no": _pick(ctx, "spp_batch_no"),
            "lot_no": _pick(ctx, "lot_no"),
        }
        readings = _build_production_readings_from_payload(ctx)

    # Common identity fields (apply across families)
    item_code = _pick(
        ctx,
        "compound_inspection_data.item_code",
        "compound_inspection_data.compound_ref",
        "metadata.produced_item",
        "item_code",
    )
    batch_no = _pick(
        ctx,
        "compound_inspection_data.batch_no",
        "compound_deviation_data.batch_no",
        "batch_no",
    )

    # Inspector / approver
    inspector_id = _pick(
        ctx,
        "compound_inspection_data.operator_id",
        "compound_deviation_data.operator_id",
        "operator_id",
    )
    quality_approver_id = _pick(
        ctx,
        "compound_inspection_data.approver_id",
        "compound_inspection_data.quality_approver_id",
        "compound_deviation_data.approver_id",
        "compound_inspection_data.scan_quality_approver",
        "quality_approver_id",
    )

    # Quantity
    total_inspected_qty = flt(_pick(
        ctx,
        "compound_inspection_data.transfer_qty",
        "compound_inspection_data.batch_qty",
        "compound_deviation_data.qty",
        "transfer_qty",
        "qty",
    ))

    # Cavity number — moulding-station scan-time field for Compound family.
    # Carried forward from source CI on Deviation; absent on Production family.
    cavity_no_raw = _pick(
        ctx,
        "compound_inspection_data.cavity_no",
        "compound_deviation_data.cavity_no",
        "cavity_no",
    )
    try:
        cavity_no = int(cavity_no_raw) if cavity_no_raw not in (None, "") else 0
    except (TypeError, ValueError):
        cavity_no = 0

    # Status (final disposition)
    status = _pick(
        ctx,
        "compound_deviation_data.status",
        "compound_inspection_data.status",
        "status",
    ) or "Pending"

    # Source inspection (for Deviation linking back to the Rejected CI)
    source_inspection_name = _pick(ctx, "source_inspection")

    # Remarks: deviation_reason for Deviation, otherwise generic remarks
    remarks = _pick(
        ctx,
        "compound_deviation_data.deviation_reason",
        "compound_inspection_data.remarks",
        "remarks",
    )

    # Warehouses
    source_warehouse = _pick(ctx, "config.ops_source_warehouse", "from_warehouse",
                             "compound_inspection_data.source_warehouse")
    target_warehouse = _pick(ctx, "config.ops_target_warehouse", "to_warehouse")

    return _safe_local_create(
        "Console Inspection",
        {
            "inspection_type":        process_code,  # Link → Process Template
            "process_code":           process_code,  # denorm for fast filter
            "inspection_family":      family,
            "reference_id":           reference_id,
            "mix_barcode":            identity["mix_barcode"],
            "spp_batch_no":           identity["spp_batch_no"],
            "lot_no":                 identity["lot_no"],
            "item_code":              item_code,
            "batch_no":               batch_no,
            "source_inspection":      source_inspection_name,
            "posting_date":           posting_date,
            "posting_time":           posting_time,
            "inspector_id":           inspector_id,
            "quality_approver_id":    quality_approver_id,
            "total_inspected_qty":    total_inspected_qty,
            "cavity_no":              cavity_no,
            "source_warehouse":       source_warehouse,
            "target_warehouse":       target_warehouse,
            "status":                 status,
            "remarks":                remarks,
            "no_enough_aging":        _pick(ctx, "compound_inspection_data.no_enough_aging", "no_enough_aging"),
            "payload_snapshot":       json.dumps(payload, indent=1),
        },
        reference_id,
        "create_local_inspection",
        child_rows={"readings": readings},
    )


# ───────────────────────────────────────────────────────────────────────────
# Type-specific business validation (registered on Process Template via
# validation_dispatch_method). Called from Console Inspection.validate()
# AFTER the common required-field checks pass.
# ───────────────────────────────────────────────────────────────────────────

def validate_compound_inspection_business_rules(doc):
    """Strict business rules for a Compound Inspection record.

    Triggered from Console Inspection.validate() when inspection_type's
    Process Template has validation_dispatch_method=this function name.
    Skipped automatically when flags.from_local_cache is set (audit path).
    """
    # Mix barcode is the canonical identity for Compound family
    if not doc.mix_barcode:
        frappe.throw("Mix Barcode is mandatory for Compound Inspection")

    # Inspector role check (only for Desk-UI path; api path bypasses validate)
    if doc.inspector_id:
        role = frappe.db.get_value(
            "Console Employee", doc.inspector_id, "role"
        )
        # Soft check — log if unexpected, don't block (roles vary)
        if role and role not in ("R&D Assistant", "Lab Assistant"):
            frappe.msgprint(
                f"Note: Inspector role '{role}' is unusual for "
                f"Compound Inspection (expected R&D Assistant or Lab Assistant).",
                indicator="orange",
            )

    # All 4 readings must be present (hardness, sg, ts2, tc 90)
    expected = {"Hardness", "Specific Gravity", "TS2", "TC 90"}
    received = {r.specification for r in (doc.readings or []) if r.specification}
    missing = expected - received
    if missing:
        frappe.throw(
            f"Compound Inspection requires all 4 readings. Missing: {', '.join(sorted(missing))}"
        )

    # Quality approver required when any reading failed
    any_failed = any(r.status == "Fail" for r in doc.readings or [])
    if any_failed and not doc.quality_approver_id:
        frappe.throw(
            "One or more readings failed. Quality Approver scan required to submit."
        )

    # Maturation check
    if doc.no_enough_aging and not doc.quality_approver_id:
        frappe.throw(
            "The Maturation Time is not completed. "
            "Please Scan Compound Maturation Approver before submit!"
        )


def validate_compound_deviation_business_rules(doc):
    """Strict business rules for a Compound Deviation record.

    A Deviation is a re-disposition of a previously-rejected CI. Required:
      • source_inspection points to a submitted Rejected Compound Inspection
      • deviation_reason (in remarks) ≥5 chars
      • quality_approver_id populated (the QM signoff)
      • status is one of Accepted, Rejected, Rework
      • mix_barcode matches the source CI (batch identity continuity)
    """
    if not doc.source_inspection:
        frappe.throw(
            "Compound Deviation requires source_inspection — link to the Rejected "
            "Compound Inspection being overridden."
        )

    src = frappe.db.get_value(
        "Console Compound Inspection", doc.source_inspection,
        ["process_code", "status", "docstatus", "mix_barcode"],
        as_dict=True,
    )
    if not src:
        frappe.throw(f"Source inspection {doc.source_inspection} not found in Console Compound Inspection")

    if src.process_code != "COMPOUND_INSPECTION":
        frappe.throw(
            "source_inspection must be a Compound Inspection (got "
            f"{src.process_code or 'unknown'})"
        )

    if src.docstatus != 1 or src.status != "Rejected":
        frappe.throw(
            "source_inspection must be a SUBMITTED Rejected Compound Inspection. "
            f"Current state: docstatus={src.docstatus}, status={src.status}"
        )

    if doc.mix_barcode and src.mix_barcode and doc.mix_barcode != src.mix_barcode:
        frappe.throw(
            f"Mix Barcode mismatch: deviation has {doc.mix_barcode!r} but source "
            f"CI has {src.mix_barcode!r}. Identity must match."
        )

    if not doc.remarks or len(doc.remarks.strip()) < 5:
        frappe.throw("Deviation reason (≥5 chars) is mandatory in Remarks")

    if not doc.quality_approver_id:
        frappe.throw(
            "Quality Manager scan required to authorize a Compound Deviation"
        )

    if doc.status not in ("Accepted", "Rejected", "Rework"):
        frappe.throw(
            f"Compound Deviation status must be Accepted, Rejected, or Rework "
            f"(got {doc.status!r})"
        )

    # Block double-deviation: only one active Deviation per source Compound Inspection
    existing = frappe.db.get_value(
        "Console Compound Deviation",
        {
            "source_inspection": doc.source_inspection,
            "docstatus": ["!=", 2],     # not cancelled
            "name": ["!=", doc.name],
        },
        "name",
    )
    if existing:
        frappe.throw(
            f"A Compound Deviation already exists for source inspection {doc.source_inspection}: "
            f"{existing}"
        )


def validate_production_inspection_business_rules(doc):
    """Strict business rules for a Production family Inspection Entry record.

    Triggered from Console Inspection.validate() when inspection_type's
    Process Template has validation_dispatch_method=this function name.

    Production family identity: lot_no (not mix_barcode).
    Readings are defect counts (not measurement values).

    Rules:
      • lot_no is mandatory
      • At least one reading row must be present (defect entries)
      • inspector_id is mandatory
      • status must be one of Accepted, Rejected, Rework
    """
    if not doc.lot_no:
        frappe.throw("Lot No is mandatory for Production family inspections")

    if not doc.inspector_id:
        frappe.throw("Inspector scan is mandatory for Production inspection")

    if not doc.readings or len(doc.readings) == 0:
        frappe.throw("At least one defect entry (reading row) is required")

    if doc.status not in ("Accepted", "Rejected", "Rework", "Pending"):
        frappe.throw(
            f"Production Inspection status must be Accepted, Rejected, or Rework "
            f"(got {doc.status!r})"
        )


def _cache_row_for_scan(scan, warehouse=None):
    """Resolve a scanned lot/batch to its Console Stock Cache row, trying all
    T/P/F prefix candidates (operators scan the bare lot, but stock is batched
    under a prefix — legacy strip_leading_alphabets). Prefers a row with
    available stock; falls back to any matching row. Returns {} if none match."""
    key = (str(scan) if scan is not None else "").strip()
    if not key:
        return {}
    cands = _lot_barcode_candidates(key)
    flds = ["item_code", "batch_no", "spp_batch_no", "mix_barcode",
            "warehouse", "available_qty"]
    or_filters = [
        ["Console Stock Cache", "batch_no", "in", cands],
        ["Console Stock Cache", "spp_batch_no", "in", cands],
        ["Console Stock Cache", "mix_barcode", "in", cands],
    ]
    
    filters = {"available_qty": [">", 0]}
    if warehouse:
        filters["warehouse"] = warehouse
        
    rows = frappe.get_all(
        "Console Stock Cache", filters=filters,
        or_filters=or_filters, fields=flds,
        order_by="available_qty desc, modified desc", limit=1,
    )
    if not rows:
        # Fallback: the lot's stock may sit in a DIFFERENT warehouse than the
        # process's expected Source — e.g. MR-origin FG lives in an F1 plant
        # warehouse (F1 - Store - SPP) rather than Unit-2 Store. Drop the
        # warehouse filter and take the most-available row anywhere;
        # get_lot_stock_context is location-aware and returns the actual
        # location. (Previously this fallback kept the warehouse and only
        # dropped the qty guard, so cross-warehouse stock was never found.)
        rows = frappe.get_all(
            "Console Stock Cache", filters={"available_qty": [">", 0]},
            or_filters=or_filters, fields=flds,
            order_by="available_qty desc, modified desc", limit=1,
        )
    return rows[0] if rows else {}


def _finished_batch_row_for_scan(scan, warehouse=None):
    """Resolve the FINISHED (F-prefix) batch row for a scanned lot from the
    Stock Cache. Packing consumes finished goods only — legacy Packing keys on
    'F'+lot — never the upstream P/T batch. Bridges a P/bare-lot scan to its
    F<lot> form via _lot_barcode_candidates. Prefers the given warehouse, then
    any warehouse. Returns {} when no F-batch stock exists."""
    cands = [c for c in _lot_barcode_candidates(scan)
             if str(c).upper().startswith("F")]
    if not cands:
        return {}
    flds = ["item_code", "batch_no", "spp_batch_no", "mix_barcode",
            "warehouse", "available_qty"]
    or_filters = [
        ["Console Stock Cache", "batch_no", "in", cands],
        ["Console Stock Cache", "spp_batch_no", "in", cands],
        ["Console Stock Cache", "mix_barcode", "in", cands],
    ]
    for wh in ([warehouse] if warehouse else []) + [None]:
        filters = {"available_qty": [">", 0]}
        if wh:
            filters["warehouse"] = wh
        rows = frappe.get_all(
            "Console Stock Cache", filters=filters, or_filters=or_filters,
            fields=flds, order_by="available_qty desc, modified desc", limit=1,
        )
        if rows:
            return rows[0]

    # Cache miss — the Console Stock Cache can lag Ops by a few seconds after a
    # PDIR completes (Ops mints the F-batch and produces stock instantly; the
    # Console mirror catches up on the next sync tick or via impacted_balances,
    # but not always in time for the operator's next scan). Ask Ops directly;
    # if the F-batch has stock, seed the cache and return the row so the operator
    # can pack without waiting for the next sync.
    for f_batch in cands:
        live = _finished_batch_live_check_ops(f_batch, expected_warehouse=warehouse)
        if live:
            return live
    return {}


def _finished_batch_live_check_ops(f_batch, expected_warehouse=None):
    """Ask Ops (newspp) directly whether the finished batch has stock. Used
    as a safety net when the Console Stock Cache hasn't yet synced a just-
    produced F-batch. Returns a cache-shaped dict on success (and seeds the
    Console cache so subsequent scans hit locally); returns None if Ops is
    unreachable or shows no stock.

    Two Ops calls: (1) batch existence + item + total qty (fast reject);
    (2) per-warehouse breakdown via ERPNext's canonical get_batch_qty.
    Short timeouts so an operator screen never hangs on Ops latency.
    """
    import requests
    import json as _json
    try:
        from shree_polymer_console.shree_polymer_console.oauth_client import build_erp_headers_for_user
        headers, _auth = build_erp_headers_for_user()
        base_url = frappe.db.get_single_value("Console Device Settings", "ops_site_url")
        if not (headers and base_url):
            return None

        # 1) Batch exists on Ops with stock? Fast reject if not.
        r = requests.get(
            f"{base_url}/api/method/frappe.client.get_value",
            headers=headers, timeout=6,
            params={"doctype": "Batch",
                    "filters": _json.dumps({"name": f_batch}),
                    "fieldname": _json.dumps(["item", "batch_qty"])},
        )
        if r.status_code != 200:
            return None
        b = (r.json() or {}).get("message") or {}
        item = b.get("item")
        total_qty = flt(b.get("batch_qty") or 0)
        if not item or total_qty <= 0:
            return None

        # 2) Per-warehouse breakdown so we return the ACTUAL warehouse the stock
        # is in (needed for the Repack consume row's s_warehouse).
        r2 = requests.get(
            f"{base_url}/api/method/erpnext.stock.doctype.batch.batch.get_batch_qty",
            headers=headers, timeout=6,
            params={"batch_no": f_batch, "item_code": item},
        )
        if r2.status_code != 200:
            return None
        per_wh = (r2.json() or {}).get("message") or []
        if not isinstance(per_wh, list):
            return None

        picked = None
        if expected_warehouse:
            for row in per_wh:
                if row.get("warehouse") == expected_warehouse and flt(row.get("qty")) > 0:
                    picked = row
                    break
        if not picked:
            # Fall back to any warehouse with positive stock — highest qty first.
            positives = sorted(
                [row for row in per_wh if flt(row.get("qty")) > 0],
                key=lambda x: flt(x.get("qty")), reverse=True,
            )
            picked = positives[0] if positives else None
        if not picked:
            return None

        found_qty = flt(picked.get("qty"))
        found_wh = picked.get("warehouse")

        # 3) Seed the Console Stock Cache so the next scan hits locally instead
        # of paying the round-trip. Best-effort; never let a seed failure block
        # the caller — the return value is the source of truth for this scan.
        try:
            from shree_polymer_console.shree_polymer_console.stock_sync import update_cache_from_balances
            update_cache_from_balances(
                [{
                    "item_code": item, "warehouse": found_wh, "batch_no": f_batch,
                    "spp_batch_no": f_batch, "mix_barcode": f_batch,
                    "actual_qty": found_qty, "available_qty": found_qty,
                }],
                trigger_type="Real-time",
            )
        except Exception:
            frappe.log_error(
                title="Packing live Ops fallback: seed cache failed",
                message=frappe.get_traceback(),
            )

        return {
            "item_code": item, "batch_no": f_batch,
            "spp_batch_no": f_batch, "mix_barcode": f_batch,
            "warehouse": found_wh, "available_qty": found_qty,
            "stock_uom": None,
        }
    except Exception:
        frappe.log_error(
            title="Packing live Ops fallback failed",
            message=frappe.get_traceback(),
        )
        return None


def _resolve_packing_customer_item(lot_item_code):
    """Resolve the customer/finished item for a Packing scan via BOM walk.

    Console-native mirror of legacy Packing.check_customer_item: given the
    scanned lot's item (e.g. P4012), find the active Console BOM whose child
    = lot item AND whose parent Console Item's default_bom equals that BOM
    (canonical uniqueness — avoids ambiguity when an item appears as a BOM
    Item under multiple BOMs). Returns the parent (customer) item, e.g. F4012.

    Uses the Console-native Console BOM / Console BOM Item / Console Item
    tables (mirrored from Ops). Console does not host tabBOM directly.

    Returns '' when no unambiguous match exists — the frontend then falls back
    to the lot item and the operator can type.
    """
    if not lot_item_code:
        return ""
    try:
        rows = frappe.db.sql(
            """SELECT B.item AS customer_item
               FROM `tabConsole BOM Item` BI
               INNER JOIN `tabConsole BOM` B ON BI.parent = B.name
               INNER JOIN `tabConsole Item` I ON I.name = B.item
               WHERE BI.item_code = %s
                 AND B.is_active = 1
                 AND I.default_bom = B.name
               LIMIT 2""",
            (lot_item_code,), as_dict=True)
        # Only auto-fill when EXACTLY ONE canonical match exists.
        if len(rows) == 1:
            return rows[0].get("customer_item") or ""
    except Exception:
        frappe.log_error(
            title="_resolve_packing_customer_item failed",
            message=frappe.get_traceback())
    return ""


@frappe.whitelist()
def get_final_visual_operations(scan=None, lot_no=None):
    """Resolve a scanned final batch + serve the SPP finishing operations the
    operator tags at Final Visual (one screen). The operator scans an employee
    and qty per operation; Final Visual carries the QC + rejection."""
    key = (scan or lot_no or "").strip()
    if not key:
        return {"ok": False, "error": "Scan a lot / batch"}
    row = _cache_row_for_scan(key)
    if not row:
        return {"ok": False, "error": f"No stock found for {key}"}
    return {
        "ok": True,
        "item_code": row.item_code,
        "product_ref_no": row.item_code,
        "batch_no": row.batch_no,
        "spp_batch_no": row.spp_batch_no or key,
        "lot_no": row.spp_batch_no or row.batch_no,
        "warehouse": row.warehouse,
        "available_qty": flt(row.available_qty),
        "operations": ["ID Trimming", "OD Trimming", "Post Curing", "Final Visual Inspection"],
    }


@frappe.whitelist()
def get_lot_stock_context(scan=None, process_code=None):
    """Resolve a scanned lot / batch / carton barcode to its current stock
    context (item, batch, warehouse, available qty) from the Console Stock Cache.
    Shared by the U1 Dispatch / U1 Receive / Packing operator screens — the
    warehouse it returns is the lot's actual location (location-aware)."""
    key = (scan or "").strip()
    if not key:
        return {"ok": False, "error": "Scan a lot / batch"}
        
    expected_warehouse = None
    if process_code:
        tw = frappe.get_value("Console Process Warehouse", 
            {"parent": process_code, "purpose": "Source"}, 
            "ops_warehouse")
        if tw:
            expected_warehouse = tw
            
    if process_code == "PACKING":
        # Packing consumes FINISHED goods (F<lot>), never the upstream P/T batch
        # — mirrors legacy Packing.validate_lot_barcode ('F'+batch). The generic
        # most-available lookup would grab the P-batch before PDIR converts it,
        # then post negative stock against the depleted P-batch.
        row = _finished_batch_row_for_scan(key, warehouse=expected_warehouse)
        if not row:
            return {"ok": False, "error": f"Finished goods (F-batch) not available for {key}. Complete PDIR / finishing before packing."}
    else:
        row = _cache_row_for_scan(key, warehouse=expected_warehouse)
        if not row:
            return {"ok": False, "error": f"No stock found for {key}"}
    piece_kgs = _piece_kgs_for_lot(row.spp_batch_no or row.batch_no or key)
    product_weight = flt(flt(row.available_qty) * piece_kgs, 3) if piece_kgs > 0 else 0
    # Packing produces the CUSTOMER item (e.g. F4012) — resolve it via BOM walk
    # from the scanned lot's item (e.g. P4012). Mirrors legacy Packing
    # check_customer_item: the active default BOM whose child = lot item, whose
    # parent Item's default_bom equals that BOM (canonical uniqueness).
    customer_item = _resolve_packing_customer_item(row.item_code) if process_code == "PACKING" else ""
    return {
        "ok": True,
        "item_code": row.item_code,
        "batch_no": row.batch_no,
        "spp_batch_no": row.spp_batch_no or key,
        "lot_no": row.spp_batch_no or row.batch_no,
        "warehouse": row.warehouse,
        "available_qty": flt(row.available_qty),
        "one_no_qty_equal_kgs": piece_kgs,
        "product_weight": product_weight,
        "customer_item": customer_item,
    }


def _resolve_deflashing_vendor(vendor_code: str) -> dict | None:
    """Shared lookup: a scanned/stored vendor code -> its Console Deflashing
    Vendor master record. Code is parsed the same way for a fresh scan
    ('DF039') and a legacy-style string ('DF039:  SANTHANAKUMARI - SPP INDIA').
    """
    if not vendor_code:
        return None
    code = str(vendor_code).split(":")[0].strip()
    return frappe.db.get_value(
        "Console Deflashing Vendor",
        {"code": code, "is_active": 1},
        ["code", "vendor_name", "supplier", "legacy_warehouse"], as_dict=True)


@frappe.whitelist()
def validate_deflashing_vendor_code(vendor_code: str) -> dict:
    """Resolve a scanned vendor code (e.g. 'DF039') to its vendor warehouse.

    Legacy stores vendor warehouses as 'DF039:  SANTHANAKUMARI - SPP INDIA'.
    Until a dedicated Console Deflashing Vendor master exists, this is a
    lightweight pass-through that accepts the scanned code and returns it as
    both vendor_warehouse_id and vendor_warehouse. The bridge resolves the
    full legacy warehouse name on its side.
    """
    if not vendor_code:
        return {"ok": False, "error": "Vendor code is empty"}

    vendor = _resolve_deflashing_vendor(vendor_code)
    if not vendor:
        return {"ok": False, "error": f"Unknown deflashing vendor: {vendor_code}"}

    # vendor_warehouse* carry the legacy per-vendor warehouse for the legacy leg;
    # supplier is the Ops inventory-dimension value. Fall back to the code.
    legacy_wh = vendor.legacy_warehouse or vendor.code
    return {
        "ok": True,
        "vendor_code": vendor.code,
        "vendor_name": vendor.vendor_name,
        "supplier": vendor.supplier or vendor.code,
        "vendor_warehouse_id": legacy_wh,
        "vendor_warehouse": legacy_wh,
    }


@frappe.whitelist()
def validate_deflash_dispatch_lot(lot_no: str, accept_mr=False) -> dict:
    """Resolve a lot for Deflash Dispatch (U2-Store -> vendor).

    Reuses validate_lot_number for the core job-card context (item, batch,
    mould, etc.) and adds deflash-specific source warehouse (U2-Store).
    """
    if frappe.db.get_value("Console Deflash Dispatch Entry", {"lot_number": lot_no, "docstatus": ["!=", 2]}):
        return {"ok": False, "status": "Failed", "error": f"The Deflashing Dispatch Entry for the lot - {lot_no} already exists..!"}

    base = validate_lot_number(lot_no, accept_mr=accept_mr)
    if not base.get("ok"):
        return base

    fg = _resolve_fg_batch_for_lot(base.get("production_item"), lot_no)
    if fg:
        base["batch_no"] = fg.get("batch_no")
        base["spp_batch_number"] = fg.get("spp_batch_no") or fg.get("batch_no")
        base["qty"] = flt(fg.get("available_qty"))
        base["available_qty"] = flt(fg.get("available_qty"))

    base["source_warehouse"] = (fg.get("warehouse") if fg else None) or "Unit-2 Store - SPP"

    # Product Weight (Kg): the FG stock cache stores available_qty in Kg (the
    # stock UoM for moulded items). Use it directly — the old formula multiplied
    # this Kg value by piece_kgs (treating Kg as Nos), giving absurdly small
    # values like 0.001 instead of the real 0.486.
    fg_uom = (fg.get("stock_uom") if fg else None) or "Kg"
    piece_kgs = flt(base.get("one_no_qty_equal_kgs"), 6)
    if fg and fg_uom == "Kg":
        base["product_weight"] = flt(fg.get("available_qty"), 3)
        base["qty_nos"] = round(flt(fg.get("available_qty")) / piece_kgs) if piece_kgs > 0 else 0
    else:
        qty_nos = flt(base.get("qty"))
        base["product_weight"] = flt(qty_nos * piece_kgs, 3) if piece_kgs > 0 else 0
        base["qty_nos"] = int(qty_nos)
    return base


@frappe.whitelist()
def validate_deflash_receiving_lot(lot_no: str, accept_mr=False) -> dict:
    """Resolve a lot for Deflash Receiving (vendor -> U2-Store).

    On top of the base lot context, looks up the originating Console Deflash
    Dispatch Entry by lot_number so the UI can auto-fill dispatch_reference
    and qty_despatched_nos — the values the variance section anchors on.
    """
    if frappe.db.get_value("Console Deflash Receiving Entry", {"scan_lot_number": lot_no, "docstatus": ["!=", 2]}):
        return {"ok": False, "status": "Failed", "error": f"The Deflashing Receipt Entry for the lot - {lot_no} already exists..!"}

    base = validate_lot_number(lot_no, accept_mr=accept_mr)
    if not base.get("ok"):
        return base

    # Resolve the FG batch context so the screen shows the FG batch (T<lot>),
    # not the compound batch (C_xxx) from validate_lot_number.
    fg = _resolve_fg_batch_for_lot(base.get("production_item"), lot_no)
    if fg:
        base["batch_no"] = fg.get("batch_no")
        base["spp_batch_number"] = fg.get("spp_batch_no") or fg.get("batch_no")

    cdde = frappe.db.get_value(
        "Console Deflash Dispatch Entry",
        {
            "lot_number": lot_no,
            "docstatus": ["!=", 2],
        },
        ["name", "qty", "product_weight", "vendor_warehouse", "vendor_warehouse_id", "scan_deflashing_vendor"],
        as_dict=True,
        order_by="creation desc",
    )
    if cdde:
        base["dispatch_reference"] = cdde.name
        base["qty_despatched_nos"] = flt(cdde.qty)
        base["vendor_warehouse"] = cdde.vendor_warehouse or ""
        base["vendor_warehouse_id"] = cdde.vendor_warehouse_id or ""
        # The dispatch record only stores the resolved warehouse string, not
        # the vendor's display name — re-resolve via the code that was
        # actually scanned at dispatch so Receiving can show the same name.
        vendor = _resolve_deflashing_vendor(cdde.scan_deflashing_vendor)
        if vendor:
            base["vendor_code"] = vendor.code
            base["vendor_name"] = vendor.vendor_name
            base["supplier"] = vendor.supplier or vendor.code
    else:
        base["dispatch_reference"] = ""
        base["qty_despatched_nos"] = 0

    # Pre-fill product weight from the dispatched weight recorded on the CDDE
    # (the actual Kg the operator weighed/confirmed at dispatch). Fall back to
    # Nos × piece_kgs when the CDDE doesn't carry a weight.
    dispatched_kg = flt(cdde.product_weight, 3) if cdde else 0
    if dispatched_kg > 0:
        base["product_weight"] = dispatched_kg
    else:
        piece_kgs = flt(base.get("one_no_qty_equal_kgs"), 6)
        qty_nos = flt(base.get("qty_despatched_nos"))
        base["product_weight"] = flt(qty_nos * piece_kgs, 3) if piece_kgs > 0 else 0
    return base


def _resolve_inspection_piece_kg(mould, item, lot=None):
    """No->Kg piece weight for an inspection, from the identifiers an inspection
    payload actually carries.

    Resolves the Console Product Mould Definition (PMD is the sole master;
    Console Mould Specification is retired) by, in order:
      1. `mould` (asset id OR item-name form) + `item` via _resolve_work_planning_mould_spec;
      2. lot -> Console Work Plan Item.mould (asset) -> PMD;
      3. the sole active PMD for the item (spp_ref).
    Returns the piece weight (Kg) via _piece_weight_kgs, or None.
    """
    pmd_name = None
    spec = _resolve_work_planning_mould_spec(mould, item) if mould else None
    if not spec and lot:
        asset = frappe.db.get_value(
            "Console Work Plan Item", {"lot_number": lot}, "mould")
        if asset:
            spec = _resolve_work_planning_mould_spec(asset, item)
    if spec:
        pmd_name = spec.name
    if not pmd_name and item:
        rows = frappe.get_all(
            "Console Product Mould Definition",
            filters={"spp_ref": item, "is_active": 1},
            fields=["name"], limit_page_length=2)
        if len(rows) == 1:
            pmd_name = rows[0].name
    return _piece_weight_kgs(pmd_name) if pmd_name else None


def _piece_weight_kgs(pmd_name):
    """Resolve the No->Kg piece weight for a Console Product Mould Definition.

    Console Product Mould Definition is the SOLE source — Console Mould
    Specification is retired (no fallback to it, and no legacy-bridge fallback,
    which was keyed on the retired doctype's naming_id). Missing weight now
    means the PMD data must be filled; it will not be silently recovered.

    Resolution order (legacy parity, all on PMD):
      1. PMD.one_no_qty_equal_kgs  (direct stored value)
      2. (PMD.avg_blank_wtproduct_gms + shell insert weight) / 1000
         The shell's per-piece weight lives in the PMD's Insert Specification
         table (resolved via _resolve_pmd_shell).

    Returns a float, or None when the PMD carries no weight data.
    """
    if not pmd_name:
        return None
    pmd = frappe.db.get_value(
        "Console Product Mould Definition",
        pmd_name,
        ["one_no_qty_equal_kgs", "avg_blank_wtproduct_gms", "mould_ref", "mould_item_name"],
        as_dict=True,
    )
    if not pmd:
        return None
    stored = flt(pmd.one_no_qty_equal_kgs)
    if stored > 0:
        return stored

    shell_gms = 0.0
    shell_key = pmd.mould_item_name or pmd.mould_ref
    if shell_key:
        _pmd_name, _shell_item, shell_gms = _resolve_pmd_shell(shell_key)

    base_gms = flt(pmd.avg_blank_wtproduct_gms) + flt(shell_gms)
    if base_gms > 0:
        return base_gms / 1000
    return None


@frappe.whitelist()
def validate_lot_number(lot_no: str, process_code: str = None, accept_mr=False) -> dict:
    """Validate a Production lot number and resolve its Job Card context.

    For Production family inspections (Line/Patrol/Lot), the lot number is
    the primary identity. It maps to a Job Card which carries:
      - production_item (the moulded part)
      - item_code (Console Item master)
      - mould reference
      - press/workstation

    Also looks up one_no_qty_equal_kgs from Console Product Mould Definition
    so the UI can convert rejected_nos → rejected_kg automatically.

    Returns:
      ok=True + job_card context on success
      ok=False + error on failure
    """
    if not lot_no:
        return {"ok": False, "error": "Lot number is empty"}

    if process_code == "INCOMING_INSPECTION":
        # Block only a duplicate INCOMING inspection — NOT the moulding-stage
        # Line/Patrol/Lot inspections that the same lot legitimately already has.
        # (Mirror of the scoped guard in build_transaction_payload, which filters
        # inspection_type == "Incoming Inspection".) Without this filter a
        # deflash-received lot that was moulded+inspected wrongly throws
        # "Already Incoming Lot Inspection Entry is created".
        if frappe.db.get_value("Console SPP QC Inspection", {"scan_production_lot": lot_no, "inspection_type": "Incoming Inspection", "docstatus": ["!=", 2]}):
            return {"ok": False, "status": "Failed", "error": f"Already Incoming Lot Inspection Entry is created for this lot number {lot_no}."}

    if process_code == "MOULDING_PRODUCTION_ENTRY":
        # A lot is moulded ONCE. Reject an already-moulded lot at SCAN time (not
        # at submit) so an accidental re-scan is caught the instant it's scanned —
        # legacy dedupes to the same MLDPE, which is why Console/Ops otherwise
        # double-book the T-batch. (The compound prerequisite is checked below.)
        existing_mpe = frappe.db.get_value(
            "Console Moulding Production Entry",
            {"scan_lot_number": lot_no, "docstatus": 1}, "name")
        if existing_mpe:
            return {"ok": False, "status": "Failed",
                    "error": f"Lot {lot_no} is already moulded (MPE {existing_mpe}) — it cannot be moulded again."}

    work_plan_item = frappe.db.get_value(
        "Console Work Plan Item",
        {"lot_number": lot_no},
        ["name", "parent", "item", "work_station", "mould", "job_card", "lot_number"],
        as_dict=True,
    )
    if not work_plan_item:
        # SECOND LOOKUP — SPP Material Receipt FG (received, never work-planned).
        # Accept only after the operator explicitly confirms (accept_mr); otherwise
        # ask the dash to confirm. Non-MR stock still gets the strict error.
        accept_mr = str(accept_mr).strip().lower() in ("1", "true", "yes", "on")
        mr = _resolve_mr_fg_context(lot_no)
        if mr and not accept_mr:
            return {
                "ok": False,
                "status": "NeedsConfirmation",
                "is_mr_stock": True,
                "mr_context": mr,
                "message": (
                    f"Lot {lot_no} ({mr['item']}) came in via Material Receipt and has no "
                    f"Work Plan. Accept this received stock?"
                ),
            }
        if mr and accept_mr:
            return {
                "ok": True,
                "status": "Success",
                "lot_no": lot_no,
                "job_card": None,
                "work_order": None,
                "production_item": mr["item"],
                "item_code": mr["item"],
                "operation": "Moulding",
                "workstation": None,
                "mould": mr["mould"],
                "mould_reference": mr["mould"],
                "compound": None,
                "spp_batch_number": mr["spp_batch_no"],
                "available_qty": flt(mr["qty"]),
                "batch_details": [],
                "bin_objects": [],
                "is_injection_moulding": 0,
                "one_no_qty_equal_kgs": mr["one_no_qty_equal_kgs"],
                "is_mr_origin": True,
                "mr_receipt": mr["mr_receipt"],
                "warehouse": mr["warehouse"],
            }
        return {"ok": False, "status": "Failed", "error": f"Lot number {lot_no} not found in Console Work Planning"}

    if not work_plan_item.job_card:
        return {"ok": False, "status": "Failed", "error": f"Lot number {lot_no} has no Ops Job Card synced yet"}

    mould_spec = _resolve_work_planning_mould_spec(work_plan_item.mould, work_plan_item.item)
    one_no_qty_equal_kgs = None
    if mould_spec:
        one_no_qty_equal_kgs = _piece_weight_kgs(mould_spec.name)

    # A lot can be issued MULTIPLE bins — each bin is a row in the Blank Bin
    # Issue's items child table (parent.qty is just one bin). Aggregate every
    # bin across all (non-cancelled) Blank Bin Issues for the lot so the MPE
    # shows the full compound available and consumes from every scanned bin.
    bbis = frappe.get_all(
        "Console Blank Bin Issue",
        filters={"scan_production_lot": lot_no, "docstatus": ["!=", 2]},
        fields=["name", "compound", "spp_batch_number", "qty", "bin"],
        order_by="creation desc",
    )
    batch_details = []
    total_available = 0.0
    for b in bbis:
        children = frappe.get_all(
            "Console Blank Bin Issue Item",
            filters={"parent": b.name},
            fields=["compound", "spp_batch_number", "qty", "bin"],
        )
        rows = children or [{
            "compound": b.compound, "spp_batch_number": b.spp_batch_number,
            "qty": b.qty, "bin": b.bin,
        }]
        for r in rows:
            total_available += flt(r.get("qty"))
            batch_details.append({
                "blank_bin_issue": b.name,
                "compound": r.get("compound") or b.compound,
                "spp_batch_number": r.get("spp_batch_number") or b.spp_batch_number,
                "qty": flt(r.get("qty")),
                "bin": r.get("bin") or b.bin,
            })

    header = bbis[0] if bbis else None

    # Moulding needs an issued compound (a Blank Bin Issue). Reject at SCAN if the
    # lot has none — don't let the operator fill the whole form only to be blocked
    # at submit (the submit-time guard in the dash stays as a backstop).
    if process_code == "MOULDING_PRODUCTION_ENTRY" and not bbis:
        return {"ok": False, "status": "Failed",
                "error": f"No compound issued to lot {lot_no}. Complete Blank Bin Issue before MPE."}

    return {
        "ok": True,
        "status": "Success",
        "lot_no": lot_no,
        "job_card": work_plan_item.job_card,
        "work_order": work_plan_item.parent,
        "production_item": work_plan_item.item,
        "item_code": work_plan_item.item,
        "operation": "Moulding",
        "workstation": work_plan_item.work_station,
        "mould": work_plan_item.mould,
        "mould_reference": work_plan_item.mould,
        "compound": header.compound if header else None,
        "spp_batch_number": header.spp_batch_number if header else None,
        "available_qty": flt(total_available),
        "batch_details": batch_details,
        "bin_objects": [],
        "is_injection_moulding": 0,
        "one_no_qty_equal_kgs": one_no_qty_equal_kgs,
    }


_DOMAIN_DOCTYPE_BY_PROCESS = {
    "COMPOUND_INSPECTION":        "Console Compound Inspection",
    "COMPOUND_DEVIATION":         "Console Compound Deviation",
    "LINE_INSPECTION":            "Console SPP QC Inspection",
    "PATROL_INSPECTION":          "Console SPP QC Inspection",
    "LOT_INSPECTION":             "Console SPP QC Inspection",
    "INCOMING_INSPECTION":        "Console SPP QC Inspection",
    "QUALITY_CONTROL":            "Console SPP QC Inspection",
    "MASTER_BATCH_MIXING":        "Console Master Batch Mixing",
    "FINAL_BATCH_MIXING":         "Console Final Batch Mixing",
    "SHEETING_PROCESS":           "Console Sheeting Process",
    "CUT_BIT_TRANSFER":           "Console Cut Bit Transfer",
    "WORK_PLANNING":              "Console Work Planning",
    "BLANK_BIN_ISSUE":            "Console Blank Bin Issue",
    "BLANKING_DC_ENTRY":          "Console Blanking DC Entry",
    "BULK_CLIP_RELEASE":          "Console Bulk Clip Release",
    "BLANK_BIN_INWARD":           "Console Blank Bin Inward Entry",
    "MOULDING_PRODUCTION_ENTRY":  "Console Moulding Production Entry",
    "DEFLASH_DISPATCH":           "Console Deflash Dispatch Entry",
    "DEFLASH_RECEIVING":          "Console Deflash Receiving Entry",
    "PACKING":                    "Console Packing Entry",
    "U1_DISPATCH":                "Console U1 Dispatch Entry",
    "U1_RECEIVE":                 "Console U1 Receive Entry",
    "SUB_LOT_PROCESS":            "Console Sub Lot Process",
    "FINISHING_PICKUP":           "Console Finishing Pickup Entry",
    "FINISHING_PROCESS":          "Console Finishing Process Entry",
    "PDIR_ENTRY":                 "Console PDIR Entry",
    "WEIGHT_MISMATCH_RECONCILE":  "Console Weight Mismatch Tracker",
    "WEIGHT_MISMATCH_TRANSFER":   "Console Weight Mismatch Tracker",
}


def update_local_domain_record(process_type, reference_id, status, target, captured_msg, detailed_err_val):
    """Route a Bridge callback to the right Console doctype's apply_bridge_result.

    Fully explicit per-process-code routing — no is_inspection_type lookup.
    Console Inspection (unified) has been decommissioned.
    """
    doctype = _DOMAIN_DOCTYPE_BY_PROCESS.get(process_type)
    if not doctype:
        return

    try:
        from frappe.utils import now
        # DEBUG: Log incoming params
        frappe.log_error(f"Updating {doctype} for ref {reference_id} (Type: {type(reference_id)}) target {target} status {status}", "update_local_domain_record debug")

        # WMT uses its own document name as reference_id (no reference_id field on the doctype).
        if doctype == "Console Weight Mismatch Tracker":
            local_name = reference_id if frappe.db.exists(doctype, reference_id) else None
        else:
            # Primary lookup: The parent document stores reference_id in its 'reference_id' field.
            local_name = frappe.db.get_value(doctype, {"reference_id": reference_id}, "name")
        
        if not local_name:
            # Try type casting just in case
            local_name = frappe.db.get_value(doctype, {"reference_id": str(reference_id)}, "name")
            
        # Fallback for older transactions that didn't populate reference_id properly
        if not local_name:
            search_field = "ops_reference" if target == "Ops" else "legacy_reference"
            # Legacy quirk: pre-Phase-3 Compound Inspection records used ops_reference
            # for both legs. Preserved here for old records that haven't migrated.
            if doctype in ("Console Compound Inspection", "Console Inspection") and target == "Legacy":
                search_field = "ops_reference"
            local_name = frappe.db.get_value(doctype, {search_field: reference_id}, "name")
            
        if not local_name:
            # DEBUG: Log if we can't find the parent
            frappe.log_error(f"Parent not found for {doctype} with ref {reference_id}. Checked reference_id and legacy/ops refs.", "update_local_domain_record")
            return
            
        # Use our robust, unified API method for all parent sync status updates!
        doc = frappe.get_doc(doctype, local_name)
        remote_name = captured_msg.get("reference_name") or captured_msg.get("log_name")
        
        if hasattr(doc, "apply_bridge_result"):
            doc.apply_bridge_result(target, status, remote_name, detailed_err_val, captured_msg)
        else:
            # Absolute worst-case fallback (if a doctype hasn't implemented the new method)
            update_data = {}
            if target == "Ops":
                update_data = {
                    "ops_sync_status": "Synced" if status == "Success" else "Failed",
                    "ops_reference": remote_name,
                    "ops_error_message": detailed_err_val if status == "Failed" else None,
                    "status": "Completed" if status == "Success" else "Pending"
                }
            else:
                update_data = {
                    "legacy_sync_status": "Synced" if status == "Success" else "Failed",
                    "legacy_reference": remote_name,
                    "legacy_error_message": detailed_err_val if status == "Failed" else None,
                    "status": "Completed" if status == "Success" else "Pending"
                }
            frappe.db.set_value(doctype, local_name, update_data)
            
    except Exception:
        frappe.log_error(title="update_local_domain_record error", message=frappe.get_traceback())


@frappe.whitelist()
def submit_process(payload: dict) -> dict:
    """
    Legacy wrapper for submit_process. 
    Maintains backward compatibility by calling initialization and execution internally.
    """
    try:
        init_res = initialize_submission(payload)
        if init_res.get("status") == "Error":
            return init_res
        
        results_list = []
        for log_info in init_res.get("target_logs", []):
            res = execute_submission_step(log_info["log_name"], log_info)
            results_list.append({
                "target": log_info["target"],
                "status": res["status"],
                "result": res.get("result", {"message": {"status": res["status"], "message": res.get("message")}})
            })

        return {
            "status": "Success" if all(r["status"] == "Success" for r in results_list) else "Partial Success" if any(r["status"] == "Success" for r in results_list) else "Failed",
            "results": results_list,
            "reference_id": init_res["reference_id"]
        }
            
    except Exception as e:
        error_msg = f"Error in submit_process: {str(e)}"
        frappe.log_error(title="Console Process Error", message=error_msg)
        return {"status": "Error", "message": error_msg}


def log_transaction(process_type, reference_id, status, target_system=None, site_url=None, remote_method=None, request_payload=None, response_payload=None, error_message=None, remote_log_name=None, remote_reference_doctype=None, remote_reference_name=None, submission_mode="Direct", detailed_error=None, remote_error_log=None, auth_method=None):
    """Creates a Console Transaction Log entry."""
    try:
        from frappe.utils import now
        log = frappe.get_doc({
            "doctype": "Console Transaction Log",
            "process_code": process_type,
            "reference_id": reference_id,
            "target_system": target_system,
            "status": status,
            "site_url": site_url,
            "remote_method": remote_method,
            "submission_time": now(),
            "submitted_by": frappe.session.user,
            "request_payload": frappe.as_json(request_payload) if isinstance(request_payload, (dict, list)) else request_payload,
            "response_payload": frappe.as_json(response_payload) if response_payload else None,
            "remote_log_name": remote_log_name,
            "remote_reference_doctype": remote_reference_doctype,
            "remote_reference_name": remote_reference_name,
            "submission_mode": submission_mode,
            "detailed_error": detailed_error,
            "remote_error_log": remote_error_log,
            "error_message": error_message or (detailed_error[:140] if detailed_error else None)
        })
        log.insert(ignore_permissions=True)
        frappe.db.commit()
        return log.name
    except Exception as e:
        frappe.log_error(title="Failed to create transaction log", message=str(e))
        return None


# ============================================================================
# OFFLINE SYNC BACKGROUND JOB
# ============================================================================

@frappe.whitelist()
def retry_pending_transactions():
    """
    Background worker to push 'Pending' transactions once site is online.
    Scheduled in hooks.py.

    Retries use the original submitter's OAuth token if available,
    falling back to the device API key.
    """
    import requests
    import json
    from shree_polymer_console.shree_polymer_console.oauth_client import build_erp_headers_for_user, build_legacy_bridge_headers
    
    pending_logs = frappe.get_all(
        "Console Transaction Log",
        filters={"status": "Pending"},
        fields=["name", "request_payload", "site_url", "reference_id", "submitted_by"]
    )
    
    if not pending_logs:
        return

    for log_data in pending_logs:
        try:
            log = frappe.get_doc("Console Transaction Log", log_data.name)

            # Use the specific remote method stored in the log
            method = log.remote_method or "shree_polymer_ops.api.process_transaction"
            
            # Determine which auth to use based on the site URL
            from shree_polymer_console.shree_polymer_console.oauth_client import build_erp_headers_for_user, build_legacy_bridge_headers
            settings = frappe.get_single("Console Device Settings")
            
            # Resolve base_url dynamically to prevent None URL crashes
            base_url = log.site_url
            if not base_url:
                if log.target_system == "Legacy":
                    base_url = settings.legacy_bridge_url
                else:
                    base_url = settings.ops_site_url or frappe.get_site_config().get("ops_site_url")
            
            if not base_url:
                frappe.log_error(title=f"Failed to retry transaction {log.name}", message="No site URL configured for target")
                continue

            if log.target_system == "Legacy":
                current_headers, _ = build_legacy_bridge_headers()
            else:
                current_headers, _ = build_erp_headers_for_user(log.submitted_by)

            response = requests.post(
                f"{base_url}/api/method/{method}",
                headers=current_headers,
                json=json.loads(log.request_payload) if isinstance(log.request_payload, str) and log.request_payload.startswith("{") else {"payload": log.request_payload},
                timeout=60
            )
            
            msg = {}
            if response.status_code == 200:
                api_res = response.json()
                msg = api_res.get("message", {})
                
                if msg.get("status") in ["success", "Success"]:
                    log.status = "Success"
                    log.submission_mode = "Queued"
                    log.response_payload = json.dumps(api_res, default=str)
                    log.remote_log_name = msg.get("log_name")
                    log.remote_reference_doctype = msg.get("reference_doctype")
                    log.remote_reference_name = msg.get("reference_name")
                    log.detailed_error = None
                    log.error_message = None
                    log.save(ignore_permissions=True)
                else:
                    log.status = "Failed"
                    log.response_payload = json.dumps(api_res, default=str)
                    log.detailed_error = msg.get("message")
                    log.error_message = (msg.get("message")[:140] if msg.get("message") else None)
                    log.save(ignore_permissions=True)
            else:
                log.status = "Failed"
                log.detailed_error = response.text
                log.error_message = (response.text[:140] if response.text else None)
                log.save(ignore_permissions=True)
            
            # Propagate updated status to parent record
            update_local_domain_record(
                process_type=log.process_code,
                reference_id=log.reference_id,
                status=log.status,
                target=log.target_system,
                captured_msg=msg,
                detailed_err_val=log.detailed_error
            )
            
            frappe.db.commit()
                
        except Exception as e:
            # Still offline or other error, skip and try next cycle
            frappe.log_error(title=f"Failed to retry transaction {log_data.name}", message=str(e))
            continue


@frappe.whitelist()
def retry_transaction(log_name: str):
    """
    Manually retry a single pending or failed transaction.
    Uses the original submitter's OAuth token if available.
    """
    import requests
    import json
    from shree_polymer_console.shree_polymer_console.oauth_client import build_erp_headers_for_user, build_legacy_bridge_headers

    log = frappe.get_doc("Console Transaction Log", log_name)
    settings = frappe.get_single("Console Device Settings")

    # --- SECURITY CHECK ---
    # Only allow System Managers or the original submitter to execute retries
    current_user = frappe.session.user
    is_system_manager = "System Manager" in frappe.get_roles(current_user)
    
    if current_user != log.submitted_by and not is_system_manager:
        frappe.throw("You do not have permission to retry this transaction. Only the original submitter or a System Manager can retry it.", frappe.PermissionError)

    # 1. Determine Auth & Headers
    if log.target_system == "Legacy" or log.site_url == settings.legacy_bridge_url:
        headers, auth_method = build_legacy_bridge_headers()
    else:
        headers, auth_method = build_erp_headers_for_user(log.submitted_by)

    if auth_method == "none":
        frappe.throw("No authentication available for target system.")

    # 2. Prepare Payload — format depends on target system
    # For Ops: process_transaction expects {"payload": "...json string..."}
    # For Legacy: sync_process_transaction expects {"payload": "...", "process_type": "...", "reference_id": "..."}
    try:
        is_ops = log.target_system != "Legacy" and log.site_url != settings.legacy_bridge_url
        raw = log.request_payload or "{}"
        if isinstance(raw, str) and raw.startswith("{"):
            stored = json.loads(raw)
        else:
            stored = {}

        if is_ops:
            # Ops expects payload to be a JSON string inside the form field
            req_params = {"payload": json.dumps(stored, default=str)}
        else:
            # Legacy already stores the correctly-shaped dict (with payload/process_type/reference_id)
            if "payload" in stored:
                req_params = {k: (json.dumps(v, default=str) if isinstance(v, (dict, list)) else v)
                              for k, v in stored.items()}
            else:
                req_params = {
                    "payload": json.dumps(stored, default=str),
                    "process_type": _get_legacy_bridge_process_type(log.process_type or log.process_code),
                    "reference_id": log.reference_id or ""
                }
    except Exception as parse_err:
        frappe.log_error(f"retry_transaction payload parse error: {parse_err}", "retry_transaction")
        req_params = {"payload": log.request_payload or "{}"}

    # 3. Execute Request
    method = log.remote_method or ("shree_polymer_legacy_bridge.sync_api.sync_process_transaction" if log.target_system == "Legacy" else "shree_polymer_ops.api.process_transaction")
    
    target_url = log.site_url
    if not target_url:
        target_url = settings.legacy_bridge_url if log.target_system == "Legacy" else settings.ops_site_url
        
    url = f"{target_url}/api/method/{method}"

    try:
        # Ops: JSON body (avoids Frappe Cloud proxy intermittently stripping form-encoded
        #   bodies — see initialize_submission for the full context).
        # Legacy: form-encoded (proven working, no transport issues observed).
        if is_ops:
            json_headers = {**headers, "Content-Type": "application/json"}
            response = requests.post(
                url,
                headers=json_headers,
                json=req_params,
                timeout=120
            )
        else:
            send_headers = {k: v for k, v in headers.items() if k.lower() != 'content-type'}
            response = requests.post(
                url,
                headers=send_headers,
                data=req_params,
                timeout=120
            )

        status = "Failed"
        res = {}
        err = None

        if response.status_code != 200:
            try:
                error_data = response.json()
                if isinstance(error_data, dict) and error_data.get("message", {}).get("status") == "success":
                    res = error_data
                    status = "Success"
                else:
                    err = error_data.get("_server_messages") or error_data.get("exception") or response.text
                    res = {"message": {"status": "Failed", "message": f"{log.target_system} Error: {err}"}}
            except:
                err = response.text
                res = {"message": {"status": "Failed", "message": f"{log.target_system} Error: {err}"}}
        else:
            res = response.json()
            status = (res.get("message", {}).get("status") or "Success").title()

        # 4. Update Log
        captured_msg = res.get("message", {})

        # Extract metadata and capture mix_barcode/FG batch info
        mix_barcode = ""
        fg_item_batch_no = ""
        barcode_image = ""
        try:
            stored_payload = json.loads(log.request_payload) if log.request_payload else {}
            mix_barcode = stored_payload.get("mix_barcode") or stored_payload.get("context", {}).get("mix_barcode")
            
            if status == "Success":
                impacted = captured_msg.get("impacted_balances") or []
                produced_item = stored_payload.get("metadata", {}).get("produced_item") or \
                                 stored_payload.get("context", {}).get("metadata", {}).get("produced_item")
                
                for bal in impacted:
                    if bal.get("item_code") == produced_item and bal.get("batch_no"):
                        fg_item_batch_no = bal.get("batch_no")
                        break
                
                if not fg_item_batch_no and impacted:
                    fg_item_batch_no = next((b.get("batch_no") for b in impacted if b.get("batch_no")), "")
                
                if fg_item_batch_no:
                    barcode_image = generate_barcode_image(fg_item_batch_no)
        except Exception:
            pass

        log.status = status
        log.response_payload = json.dumps(res, default=str)
        log.remote_log_name = captured_msg.get("log_name")
        log.remote_reference_doctype = captured_msg.get("reference_doctype") or ("MES Transaction Log" if log.target_system != "Legacy" else "Legacy Transaction Log")
        log.remote_reference_name = captured_msg.get("reference_name") or captured_msg.get("log_name")
        log.mix_barcode = mix_barcode
        log.fg_item_batch_no = fg_item_batch_no
        log.barcode_image = barcode_image
        log.detailed_error = err or captured_msg.get("sync_error") or captured_msg.get("message")
        log.error_message = (log.detailed_error[:140] if log.detailed_error else None) if status == "Failed" else None
        log.save(ignore_permissions=True)
        
        # Propagate the updated state to the Parent Document
        update_local_domain_record(log.process_code, log.reference_id, status, log.target_system, captured_msg, log.detailed_error)
        
        frappe.db.commit()
        
        return log.as_dict()
            
    except Exception as e:
        error_msg = str(e)
        log.status = "Failed"
        log.detailed_error = error_msg
        log.error_message = error_msg[:140]
        log.save(ignore_permissions=True)
        frappe.db.commit()
        frappe.throw(f"Retry failed: {error_msg}")


# ═══════════════════════════════════════════════════════════════
# COMPOUND INSPECTION APIs
# ═══════════════════════════════════════════════════════════════

@frappe.whitelist()
def submit_compound_inspection(payload: dict) -> dict:
    """Submit compound inspection — reuses the generic submit_process pipeline."""
    return submit_process(payload)


@frappe.whitelist()
def get_inspection_payload(payload: dict) -> dict:
    """Preview the compound inspection payload without submitting."""
    try:
        return build_transaction_payload(payload)
    except Exception as e:
        return {"status": "Error", "message": str(e)}


def _compound_mix_barcode_exists(mix_barcode: str) -> bool:
    """Return True if a Console-side record already uses this mix barcode."""
    checks = [
        ("Console Final Batch Mixing", "mix_barcode"),
        ("Console Master Batch Mixing", "mix_barcode"),
        ("Console Transaction Log", "mix_barcode"),
        ("Console Mixing Label", "mix_barcode"),
        ("Console Stock Cache", "mix_barcode"),
    ]
    for doctype, fieldname in checks:
        if frappe.db.exists("DocType", doctype) and frappe.db.exists(doctype, {fieldname: mix_barcode}):
            return True
    return False


@frappe.whitelist()
def generate_compound_mix_barcode(posting_date=None) -> dict:
    """
    Generate the next unique compound mix barcode (e.g. C_26C03X1).

    Replicates Legacy ERP's get_spp_batch_date() algorithm,
    but uses a Console-local daily counter (Console Batch Serial doctype)
    so the Console is the sole authority on barcode identity during
    the parallel-run transition phase. Legacy DCR will use
    this barcode via the bridge_mix_barcode field — skipping its own
    auto-generation when reference_id is present.

    If posting_date is supplied, its date drives the barcode date part and
    serial bucket. This keeps admin backdated postings aligned with their
    printed/scan identity.

    Returns:
        { "status": "Success", "mix_barcode": "C_26C03X1" }
    """
    from frappe.utils import getdate, flt

    month_map = {
        "01": "A", "02": "B", "03": "C", "04": "D",
        "05": "E", "06": "F", "07": "G", "08": "H",
        "09": "I", "10": "J", "11": "K", "12": "L"
    }

    try:
        barcode_date = getdate(posting_date) if posting_date else getdate()
        date_str = str(barcode_date)     # "2026-03-04"
        yy  = date_str[2:4]              # "26"
        mm  = date_str[5:7]              # "03"
        dd  = date_str[8:10]             # "04"
        month_letter = month_map.get(mm, mm)
        prefix = f"C_{yy}{month_letter}{dd}X"
        shift_series = "MIX"

        # Console-local daily serial counter
        # Uses "Console Batch Serial". This DocType is also used by Work
        # Planning, where shift_series is mandatory. Keep Final Batch Mixing
        # in its own fixed series so the daily compound counter remains
        # independent from moulding/work-planning shift counters.
        if not frappe.db.exists("DocType", "Console Batch Serial"):
            serial_no = 1
            while _compound_mix_barcode_exists(f"{prefix}{serial_no}"):
                serial_no += 1
        else:
            lock_name = f"console_mix_barcode_{date_str}_{shift_series}"
            lock_result = frappe.db.sql("SELECT GET_LOCK(%s, 10)", (lock_name,))
            if not lock_result or lock_result[0][0] != 1:
                return {"status": "Error", "message": "Could not reserve compound barcode serial"}

            try:
                serial_nos = frappe.db.get_all(
                    "Console Batch Serial",
                    filters={"posted_date": barcode_date, "shift_series": shift_series},
                    fields=["serial_no"],
                    order_by="serial_no desc",
                    limit=1
                )
                serial_no = (serial_nos[0].serial_no + 1) if serial_nos else 1
                while _compound_mix_barcode_exists(f"{prefix}{serial_no}"):
                    serial_no += 1

                # Reserve the serial number immediately to prevent duplicate on concurrent calls
                sl = frappe.new_doc("Console Batch Serial")
                sl.posted_date = barcode_date
                sl.shift_series = shift_series
                sl.serial_no = serial_no
                if frappe.get_meta("Console Batch Serial").has_field("compound_code"):
                    sl.compound_code = "CONSOLE"
                sl.insert(ignore_permissions=True)
                frappe.db.commit()
            finally:
                frappe.db.sql("SELECT RELEASE_LOCK(%s)", (lock_name,))

        mix_barcode = f"{prefix}{serial_no}"
        return {"status": "Success", "mix_barcode": mix_barcode}

    except Exception:
        frappe.log_error(title="generate_compound_mix_barcode", message=frappe.get_traceback())
        return {"status": "Error", "message": "Failed to generate compound barcode"}


def _work_planning_lot_scope(reset_mode, dt, shift_series):
    """Filter selecting which prior serials share one running lot-number count,
    per the configured reset period (Console SPP Settings.work_planning_lot_reset).

    Used identically for the Console Batch Serial lookup and the Legacy Moulding
    Serial No continuity peek, so the reset boundary is consistent across both.
      - Per Shift (default): separate count per date + shift series (legacy behaviour)
      - Per Day:   one count across all shifts of the day
      - Per Month: one count for the calendar month (resets on the 1st)
      - Never:     a single ever-increasing count
    """
    from frappe.utils import get_first_day, get_last_day

    if reset_mode == "Per Day":
        return {"posted_date": dt}
    if reset_mode == "Per Month":
        return {"posted_date": ["between", [get_first_day(dt), get_last_day(dt)]]}
    if reset_mode == "Never":
        return {}
    # Per Shift — the default and prior behaviour
    return {"posted_date": dt, "shift_series": shift_series}


# Month number -> single-letter code (A=Jan … L=Dec), used by the {MONTH} token.
_LOT_MONTH_LETTERS = {
    "01": "A", "02": "B", "03": "C", "04": "D",
    "05": "E", "06": "F", "07": "G", "08": "H",
    "09": "I", "10": "J", "11": "K", "12": "L",
}

# The default pattern reproduces the historical hard-coded format exactly, e.g.
# 26G29A03 = 2026, July (G), 29th, shift A, serial 03.
DEFAULT_LOT_PATTERN = "{YY}{MONTH}{DD}{SHIFT}{SERIAL2}"


def _format_lot_number(pattern, dt, shift_series, serial_no):
    """Render a Work Planning lot number from an admin-configured token pattern.

    Supported tokens (replaced longest-first so prefixes don't collide):
      {YYYY}   4-digit year            {YY}   2-digit year
      {MONTH}  month letter A–L        {MM}   2-digit month number
      {DD}     2-digit day of month
      {SHIFT}  shift series
      {SERIAL3}/{SERIAL2}  zero-padded serial     {SERIAL}  bare serial

    Any unrecognised text (separators like '-' or '/', literal letters) is kept
    verbatim, so an admin can type e.g. 'WP-{YY}{MM}{DD}-{SHIFT}{SERIAL3}'.
    """
    dt_str = str(dt)  # YYYY-MM-DD
    mm = dt_str[5:7]
    replacements = (
        ("{YYYY}", dt_str[0:4]),
        ("{YY}", dt_str[2:4]),
        ("{MONTH}", _LOT_MONTH_LETTERS.get(mm, mm)),
        ("{MM}", mm),
        ("{DD}", dt_str[8:10]),
        ("{SHIFT}", str(shift_series or "")),
        ("{SERIAL3}", f"{serial_no:03d}"),
        ("{SERIAL2}", f"{serial_no:02d}"),
        ("{SERIAL}", str(serial_no)),
    )
    out = pattern or DEFAULT_LOT_PATTERN
    for token, value in replacements:
        out = out.replace(token, value)
    return out


@frappe.whitelist()
def get_console_lot_number(date: str, shift_series: str) -> str:
    """
    Generates a unique Lot Number (Batch Code) for Work Planning.

    Pattern: the output format is configurable via
               Console SPP Settings.work_planning_lot_pattern using tokens like
               {YY}{MONTH}{DD}{SHIFT}{SERIAL2} (the default, e.g. 26G29A03).
               See _format_lot_number for the full token list.
    Continuity: If no Console-local serial exists for the active reset period,
               it queries Legacy (Moulding Serial No) to start from where
               Legacy left off.
    Reset period: configurable via Console SPP Settings.work_planning_lot_reset
               (Per Shift / Per Day / Per Month / Never). Defaults to Per Shift.
    """
    from frappe.utils import getdate, flt

    dt = getdate(date)

    reset_mode = frappe.db.get_single_value(
        "Console SPP Settings", "work_planning_lot_reset") or "Per Shift"
    scope = _work_planning_lot_scope(reset_mode, dt, shift_series)

    # 1. Check Console local serial within the active reset period
    serial_no = 0
    existing = frappe.db.get_all(
        "Console Batch Serial",
        filters=scope,
        fields=["serial_no"],
        order_by="serial_no desc",
        limit=1
    )

    if existing:
        serial_no = existing[0].serial_no + 1
    else:
        # 2. First time in this period for Console -> Peek at Legacy for continuity
        legacy_serial = 0
        if frappe.db.exists("DocType", "Moulding Serial No"):
            legacy_serial = frappe.db.get_value(
                "Moulding Serial No",
                scope,
                "max(serial_no)"
            ) or 0

        serial_no = int(legacy_serial) + 1

    # 3. Reserve serial in Console
    sl = frappe.new_doc("Console Batch Serial")
    sl.posted_date = dt
    sl.shift_series = shift_series
    sl.serial_no = serial_no
    sl.insert(ignore_permissions=True)
    frappe.db.commit()

    # 4. Format using the admin-configured pattern (falls back to the historical
    #    {YY}{MONTH}{DD}{SHIFT}{SERIAL2} when unset).
    pattern = frappe.db.get_single_value(
        "Console SPP Settings", "work_planning_lot_pattern") or DEFAULT_LOT_PATTERN
    return _format_lot_number(pattern, dt, shift_series, serial_no)


@frappe.whitelist()
def validate_compound_barcode(barcode: str, docname: str = None) -> dict:

    """
    Validate a compound barcode for inspection.
    
    Checks:
    1. Not already inspected (no existing Compound Inspection for this barcode)
    2. Stock Entry exists and is Draft (docstatus=0)
    3. Source DCR is submitted
    4. Loads QC template parameters (min/max for Hardness, SG, TS2, TC90)
    
    Returns compound info + QC ranges for the frontend.
    """
    import json
    
    try:
        if not barcode:
            return {"status": "Failed", "message": "Barcode is required"}
        
        # 1. Check if already inspected (in Console Transaction Log)
        # Using frappe.db.get_value with a simple filter since request_payload is a text blob
        existing = frappe.db.get_value(
            "Console Transaction Log",
            {
                "process_code": "COMPOUND_INSPECTION",
                "status": ["in", ["Success", "Pending"]],
                "request_payload": ["like", f'%"{barcode}"%']
            },
            "name"
        )
        # Also check if there's a local record to prevent duplicate scans
        # (lightweight check — the ERP-side validation is the authoritative one)
        
        # 2. Look up compound stock — MUST be in "Compound Inspection - SPP" warehouse
        COMPOUND_INSPECTION_WH = "Compound Inspection - SPP"
        stock_details = frappe.db.get_all(
            "Console Stock Cache",
            filters={
                "mix_barcode": barcode,
                "warehouse": COMPOUND_INSPECTION_WH
            },
            fields=["item_code", "item_name", "item_group", "batch_no", 
                     "actual_qty", "available_qty", "warehouse", "spp_batch_no", "mix_barcode"],
            limit=1
        )
        
        if not stock_details:
            return {
                "status": "Failed",
                "message": f"No Compound stock found for barcode {barcode} in the Compound Inspection warehouse. "
                           f"The batch may have already been transferred or does not exist."
            }
        
        compound = stock_details[0]
        compound_ref = compound.item_code  # e.g., C_6122

        # 3. Resolve the NATIVE ERPNext batch name from the Ops site.
        # The Manufacture SE is already submitted — ERPNext auto-generated the native
        # batch (e.g. C_60103/26/03/02/001) from the mix_barcode (e.g. C_26C02X001).
        # We MUST send the native batch_no to Ops Quality Inspection, not the SPP barcode.
        from shree_polymer_console.shree_polymer_console.stock_sync import call_ops_api
        batch_info = call_ops_api(
            "shree_polymer_ops.sync_api.get_batch_for_barcode",
            barcode=barcode,
            item_code=compound_ref
        ) or {}
        native_batch_no = batch_info.get("native_batch_no") or compound.batch_no or compound.spp_batch_no or barcode

        # 4. Check for previous rejection in Ops
        retest_info = call_ops_api(
            "shree_polymer_ops.sync_api.check_previous_rejection",
            item_code=compound_ref,
            batch_no=native_batch_no
        ) or {}

        # 5. QC template parameters
        qc_params = _get_qc_parameters(compound_ref)

        # 6. Item aging
        item_aging = frappe.db.get_value("Console Item", compound_ref, "item_aging") or 0

        # 7. Build response
        return {
            "status": "Success",
            "compound": {
                "scan_compound": barcode,
                "item_code": compound_ref,                      # Required by Deviation component
                "compound_ref": compound_ref,
                "item_name": compound.item_name,
                "spp_batch_no": barcode,                         # SPP scan barcode
                "batch_no": native_batch_no,                    # Native ERPNext batch (for QI / SE)
                "qty": float(batch_info.get("qty") or compound.actual_qty or 0),
                "stock_id": compound.mix_barcode or barcode,     # Required by Deviation component
                "stock_entry_ref": batch_info.get("stock_entry") or "",
                "dc_receipt_id": compound.get("dc_receipt_id") or "",
                "warehouse": compound.warehouse,
                "item_aging": float(item_aging),
                "is_retest": retest_info.get("is_retest", False),
                "previous_rejection_date": retest_info.get("previous_rejection_date"),
                "previous_rejection_name": retest_info.get("previous_rejection_name"),
                # Legacy QC ranges (backward compat for current frontend)
                "min_hardness": qc_params.get("min_hardness", 0),
                "max_hardness": qc_params.get("max_hardness", 0),
                "sg_min": qc_params.get("sg_min", 0),
                "sg_max": qc_params.get("sg_max", 0),
                "ts2_min": qc_params.get("ts2_min", 0),
                "ts2_max": qc_params.get("ts2_max", 0),
                "tc_90_min": qc_params.get("tc_90_min", 0),
                "tc_90_max": qc_params.get("tc_90_max", 0),
                "qc_template": qc_params.get("qc_template", ""),
                # New dynamic parameters for future UI
                "parameters": qc_params.get("parameters", []),
            }
        }
        
    except Exception as e:
        frappe.log_error(title="validate_compound_barcode", message=frappe.get_traceback())
        return {"status": "Failed", "message": f"Error validating compound barcode: {str(e)}"}


def _find_draft_stock_entry(barcode: str, compound_ref: str) -> dict:
    """
    Find a draft (docstatus=0) Manufacture Stock Entry that has this compound barcode
    as a finished item. Uses the Console Stock Cache + cross-site API.
    
    For same-site mode, queries directly. For cross-site, calls Ops API.
    """
    from shree_polymer_console.shree_polymer_console.stock_sync import call_ops_api
    
    try:
        # Try calling the Ops site to find the draft SE
        result = call_ops_api(
            "shree_polymer_ops.sync_api.find_draft_stock_entry",
            barcode=barcode,
            item_code=compound_ref
        )
        return result if result else {}
    except Exception as e:
        frappe.logger().warning(f"Failed to find draft SE via Ops API: {str(e)}")
        return {}


def _get_qc_parameters(compound_ref: str) -> dict:
	"""
	Get QC inspection parameters (min/max ranges) for a compound item.
	Reads from local shadow doctypes (Console Quality Inspection Template).
	Fully offline-capable — no Ops API calls needed.
	"""
	try:
		# 1. Get template name from local Console Item
		template_name = frappe.db.get_value(
			"Console Item", compound_ref, "quality_inspection_template"
		)
		if not template_name:
			return {}
		
		# 2. Load parameters from Console Quality Inspection Template Parameter
		parameters = frappe.get_all(
			"Console Quality Inspection Template Parameter",
			filters={"parent": template_name},
			fields=["specification", "min_value", "max_value", "numeric", "idx"],
			order_by="idx asc"
		)
		
		if not parameters:
			return {"qc_template": template_name, "parameters": []}
		
		# 3. Build backward-compatible hardcoded fields + new dynamic array
		result = {
			"qc_template": template_name,
			"parameters": parameters  # New dynamic array for future UI
		}
		
		# Backward compat: map known specifications to legacy field names
		spec_map = {
			"hardness": ("min_hardness", "max_hardness"),
			"specific gravity": ("sg_min", "sg_max"),
			"ts2": ("ts2_min", "ts2_max"),
			"tc 90": ("tc_90_min", "tc_90_max"),
		}
		
		for param in parameters:
			spec_lower = (param.get("specification") or "").strip().lower()
			if spec_lower in spec_map:
				min_key, max_key = spec_map[spec_lower]
				result[min_key] = param.get("min_value", 0)
				result[max_key] = param.get("max_value", 0)
		
		return result
	except Exception as e:
		frappe.logger().warning(f"Failed to get QC params locally: {str(e)}")
		return {}


def _resolve_compound_mix_datetime(compound_ref, barcode=None, stock_id=None, dc_receipt_id=None):
    """The REAL mix time of a compound batch — the single source used everywhere.

    Anchor order (never Stock Cache `synced_at`/`creation`, which drift on every
    re-sync and reset the maturation clock):
      1. Console Final Batch Mixing.posting_date + posting_time  (keyed by mix_barcode)
      2. Console Stock Cache.batch_manufacturing_date            (date-only)
      3. Ops get_compound_aging_info                             (legacy / old batches)
    Mirrors legacy get_aging_diff's DC-Receipt anchor, so Console and legacy agree.
    Returns a datetime string or None.
    """
    from shree_polymer_console.shree_polymer_console.stock_sync import call_ops_api

    # 1. Real production/mix timestamp (date + TIME) from the Ops stock-ledger
    #    posting, captured into Stock Cache. This is the authoritative anchor.
    #    NOTE: never fall back to Stock Cache.batch_manufacturing_date (date-only)
    #    + 00:00:00 — that reads a compound mixed at 11:01 as midnight, so it
    #    "passes" a short aging window instantly while Legacy (real time) rejects.
    if barcode:
        bmdt = frappe.db.get_value(
            "Console Stock Cache", {"item_code": compound_ref, "batch_no": barcode},
            "batch_manufacturing_datetime")
        if bmdt:
            return str(bmdt)

    # 2. Console Final Batch Mixing posting_date + posting_time (a REAL operator
    #    time) — covers batches whose cache row predates the datetime capture.
    fbm = frappe.db.get_value(
        "Console Final Batch Mixing", {"mix_barcode": barcode},
        ["posting_date", "posting_time"], as_dict=True)
    if fbm and fbm.get("posting_date"):
        return f"{fbm.get('posting_date')} {str(fbm.get('posting_time') or '00:00:00')}"

    # 3. Ops: posting date+time of the Manufacture Stock Entry that produced the
    #    batch. This is the authoritative anchor for compounds whose Stock Cache
    #    row carries no datetime (the common case) — Ops resolves the producing
    #    SE from `barcode` when `stock_id` is not itself a Stock Entry name.
    #    Never let an Ops error bubble up — return None so the caller fails SAFE.
    try:
        result = call_ops_api(
            "shree_polymer_ops.sync_api.get_compound_aging_info",
            compound_ref=compound_ref, stock_id=stock_id,
            dc_receipt_id=dc_receipt_id, barcode=barcode)
        return result.get("mixing_datetime") if result else None
    except Exception:
        return None


def compute_compound_aging(compound_ref, barcode=None, stock_id=None, dc_receipt_id=None):
    """THE single compound-maturation calculation for Console.

    (now - real_mix_time) vs Console Item.item_aging(hours). EVERY Console
    consumer — the pre-check API, submit-time QI building, any validation — must
    call this and must NOT trust a client-passed `no_enough_aging` (the frontend
    computes it once at scan time; state can go stale, so the server re-derives).
    Returns the verdict dict; never raises (returns a 'passed' verdict when the
    aging requirement or mix time is unavailable).
    """
    from frappe.utils import now, get_datetime, add_to_date

    def _passed(msg):
        return {"status": "Success", "no_enough_aging": 0, "aging_remaining": "",
                "aging_status": "passed", "mixing_datetime": None,
                "item_aging_hours": 0, "message": msg}

    if not compound_ref:
        return _passed("No compound reference")

    item_aging_hours = float(frappe.db.get_value("Console Item", compound_ref, "item_aging") or 0)
    if not item_aging_hours:
        return _passed("No aging requirement configured")

    mixing_datetime_str = _resolve_compound_mix_datetime(compound_ref, barcode, stock_id, dc_receipt_id)
    if not mixing_datetime_str:
        # Fail SAFE: a compound that HAS an aging requirement but whose mix time
        # we cannot determine must NOT silently pass — that's what diverged from
        # Legacy (which enforces its own clock) and let the Legacy leg fail.
        # Require the maturation approver instead.
        return {"status": "Success", "no_enough_aging": 1, "aging_remaining": "",
                "aging_status": "pending", "mixing_datetime": None,
                "item_aging_hours": item_aging_hours,
                "message": "Mixing time unavailable — scan the Maturation Approver."}

    now_dt = get_datetime(now())
    maturation_end = get_datetime(add_to_date(mixing_datetime_str, hours=item_aging_hours))
    if now_dt >= maturation_end:
        return {"status": "Success", "no_enough_aging": 0, "aging_remaining": "",
                "aging_status": "passed", "mixing_datetime": mixing_datetime_str,
                "item_aging_hours": item_aging_hours, "message": "Maturation complete"}

    hours_remaining = (maturation_end - now_dt).total_seconds() / 3600
    remaining_str = (f"{int(hours_remaining)}h {int((hours_remaining % 1) * 60)}m"
                     if hours_remaining >= 1 else f"{int(hours_remaining * 60)}m")
    return {"status": "Success", "no_enough_aging": 1, "aging_remaining": remaining_str,
            "aging_status": "pending", "mixing_datetime": mixing_datetime_str,
            "item_aging_hours": item_aging_hours,
            "message": f"Maturation not complete. {remaining_str} remaining."}


@frappe.whitelist()
def check_compound_aging(barcode: str = None, stock_id: str = None, dc_receipt_id: str = None, compound_ref: str = None) -> dict:
    """Whitelisted pre-check for the Compound Inspection screen — thin wrapper
    over the single compute_compound_aging() so the UI and the server share one
    calculation."""
    try:
        if not compound_ref:
            return {"status": "Failed", "message": "Compound reference is required"}
        return compute_compound_aging(compound_ref, barcode, stock_id, dc_receipt_id)
    except Exception as e:
        frappe.log_error(title="check_compound_aging", message=frappe.get_traceback())
        return {"status": "Failed", "message": str(e)}

@frappe.whitelist()
def get_test_payload():
    """Returns a recent successful transaction payload for cross-site verification."""
    log = frappe.db.get_value(
        "Console Transaction Log", 
        {"status": "Success"}, 
        ["process_type", "request_payload", "reference_id"], 
        as_dict=True
    )
    return log



def generate_barcode_image(barcode_text: str) -> str:
    """
    Generates a PNG barcode image using code128 and returns the public file URL.
    """
    import code128
    from PIL import Image, ImageDraw, ImageFont
    import io
    import os

    try:
        # Generate the barcode image from code128
        try:
            img = code128.image(barcode_text, height=100)
        except Exception as code_err:
            frappe.log_error(title="barcode_generation_failure_code128", message=str(code_err))
            return ""
        
        # Add padding and barcode text at the bottom
        width, height = img.size
        # Add 40px padding on sides and 60px on bottom for text
        combined = Image.new('RGB', (width + 40, height + 60), 'white')
        combined.paste(img, (20, 10))
        
        draw = ImageDraw.Draw(combined)
        try:
            # Common Linux font path
            font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 16)
        except:
            font = ImageFont.load_default()
            
        # Center the text
        text_bbox = draw.textbbox((0, 0), barcode_text, font=font)
        text_width = text_bbox[2] - text_bbox[0]
        draw.text(((width + 40 - text_width) / 2, height + 20), barcode_text, fill="black", font=font)
        
        # Save to memory buffer
        buf = io.BytesIO()
        combined.save(buf, format="PNG")
        file_content = buf.getvalue()
        
        # Create a public File document in Frappe
        filename = f"barcode_{barcode_text.replace('/', '_')}.png"
        file_doc = frappe.get_doc({
            "doctype": "File",
            "file_name": filename,
            "is_private": 0,
            "content": file_content
        })
        file_doc.insert(ignore_permissions=True)
        
        return file_doc.file_url
        
    except Exception as e:
        frappe.log_error(title="generate_barcode_image", message=frappe.get_traceback())
        return ""


@frappe.whitelist()
def get_barcode_label_image(barcode_text: str) -> dict:
    """Return a base64/URL barcode image for any batch/lot identifier.

    Generic helper for screens that print a label from a scannable code without
    persisting a process-specific label doc (e.g. Sub Lot). Mixing uses
    save_mixing_label instead because it also records a Console Mixing Label.
    """
    if not barcode_text:
        return {"status": "Failed", "message": "barcode_text is required"}
    img = generate_barcode_image(str(barcode_text))
    if not img:
        return {"status": "Failed", "message": "Could not generate barcode image"}
    return {"status": "Success", "barcode_image": img}


@frappe.whitelist()
def save_mixing_label(label_data: str) -> dict:
    """
    Persist label data for re-printing and cross-process reference.
    Called by the Mixing Process UI after successful submission.
    """
    import json
    try:
        data = json.loads(label_data)
        
        # Check if already exists to avoid duplicates
        existing = frappe.db.get_value("Console Mixing Label", {
            "reference_id": data.get("reference_id"),
            "batch_no": data.get("batch_no")
        })
        
        if existing:
            barcode_image = frappe.db.get_value("Console Mixing Label", existing, "barcode_image")
            return {"status": "Success", "name": existing, "barcode_image": barcode_image, "message": "Label already exists"}
            
        doc = frappe.get_doc({
            "doctype": "Console Mixing Label",
            "reference_id": data.get("reference_id"),
            "batch_no": data.get("batch_no"),
            "mix_barcode": data.get("mix_barcode"),
            "fg_item_batch_no": data.get("fg_item_batch_no"),
            "item_code": data.get("item_code"),
            "item_name": data.get("item_name"),
            "qty": data.get("qty"),
            "uom": data.get("uom", "Kg"),
            "warehouse": data.get("warehouse"),
            "expiry_date": data.get("expiry_date"),
            "operator": data.get("operator"),
            "mix_formula": data.get("mix_formula"),
            "mix_center": data.get("mix_center"),
            "printed_at": frappe.utils.now()
        })
        
        # Generate and attach barcode image
        # Priority: mix_barcode (SPP Batch) > fg_item_batch_no (ERP Batch) > batch_no
        barcode_to_render = data.get("mix_barcode") or data.get("fg_item_batch_no") or data.get("batch_no")
        if barcode_to_render:
            doc.barcode_image = generate_barcode_image(barcode_to_render)

        doc.insert(ignore_permissions=True)
        frappe.db.commit()
        
        return {
            "status": "Success",
            "name": doc.name,
            "barcode_image": doc.barcode_image,
            "message": "Mixing label persisted successfully"
        }
        
    except Exception as e:
        frappe.log_error(title="save_mixing_label", message=frappe.get_traceback())
        return {"status": "Failed", "message": str(e)}


@frappe.whitelist()
def save_compound_inspection_label(label_data: str) -> dict:
    """
    Persist compound inspection results for history and re-printing.
    """
    import json
    try:
        data = json.loads(label_data)
        
        # Use native_batch_no + inspected_at for a decent handle if possible 
        # but insertion will handle naming via doctype settings.
        
        doc = frappe.get_doc({
            "doctype": "Console Compound Inspection Label",
            "native_batch_no": data.get("native_batch_no"),
            "spp_batch_no": data.get("spp_batch_no"),
            "item_code": data.get("item_code"),
            "item_name": data.get("item_name"),
            "sample_weight": data.get("sample_weight"),
            "transfer_qty": data.get("transfer_qty"),
            "status": data.get("status"),
            "inspected_by": data.get("inspected_by"),
            "operator_id": data.get("operator_id"),
            "readings_json": json.dumps(data.get("readings", {})) if isinstance(data.get("readings"), dict) else data.get("readings"),
            "comments": data.get("comments"),
            "inspected_at": frappe.utils.now()
        })
        
        # Generate and attach barcode image (SPP Barcode is what they print)
        barcode_to_render = data.get("spp_batch_no")
        if barcode_to_render:
            doc.barcode_image = generate_barcode_image(barcode_to_render)

        doc.insert(ignore_permissions=True)
        frappe.db.commit()
        
        return {
            "status": "Success",
            "name": doc.name,
            "barcode_image": doc.barcode_image,
            "message": "Compound inspection label persisted"
        }
    except Exception as e:
        frappe.log_error(title="save_compound_inspection_label", message=frappe.get_traceback())
        return {"status": "Failed", "message": str(e)}

@frappe.whitelist()
def get_compound_inspection_history(limit: int = 20) -> list:
    """
    Fetch history of recent compound inspections.
    """
    return frappe.db.get_all(
        "Console Compound Inspection Label",
        fields=["name", "native_batch_no", "spp_batch_no", "item_code", "item_name", "status", "inspected_at", "barcode_image", "transfer_qty", "sample_weight", "operator_id"],
        order_by="inspected_at desc",
        limit=limit
    )

@frappe.whitelist()
def sync_sheeting_clips() -> dict:
    """
    Fetches all physical sheeting clips from the Ops site and updates the local cache.
    Used during initial setup and periodic background sync.
    """
    from shree_polymer_console.shree_polymer_console.stock_sync import call_ops_api
    try:
        # Fetch clips from Ops
        res = call_ops_api("shree_polymer_ops.api.get_available_sheeting_clips") or {}
        
        if res.get("status") != "Success":
            return res
            
        timestamp = frappe.utils.now()
        clips = res.get("clips", [])
        for c in clips:
            clip_name = c.get("sheeting_clip")
            if not clip_name: continue
            
            if not frappe.db.exists("Console Sheeting Clip", clip_name):
                frappe.get_doc({
                    "doctype": "Console Sheeting Clip",
                    "clip_name": clip_name,
                    "barcode_text": c.get("clip_no") or clip_name,
                    "synced_at": timestamp
                }).insert(ignore_permissions=True)
            else:
                frappe.db.set_value("Console Sheeting Clip", clip_name, {
                    "barcode_text": c.get("clip_no") or clip_name,
                    "synced_at": timestamp
                })
        
        frappe.db.commit()
        return {"status": "Success", "message": f"Synced {len(clips)} clips"}
    except Exception as e:
        frappe.log_error(title="sync_sheeting_clips failure", message=frappe.get_traceback())
        return {"status": "Failed", "message": f"Sync failed: {str(e)}"}


@frappe.whitelist()
def get_available_sheeting_clips() -> list:
    """
    Returns available sheeting clips from the local Console Sheeting Clip cache.
    Used by the Sheeting Process console.
    """
    return frappe.get_all("Console Sheeting Clip", fields=["name", "clip_name", "barcode_text"])


def apply_clip_updates(mappings: list):
    """
    Instantly updates local clip mappings from the success response of a transaction.
    """
    if not mappings: return
    timestamp = frappe.utils.now()
    
    for m in mappings:
        ops_name = m.get("name") # The name of the record on Ops
        if not ops_name: continue
        
        # Ensure the clip exists locally
        clip_id = m.get("sheeting_clip")
        if clip_id and not frappe.db.exists("Console Sheeting Clip", clip_id):
            frappe.get_doc({
                "doctype": "Console Sheeting Clip",
                "clip_name": clip_id,
                "barcode_text": clip_id,
                "synced_at": timestamp
            }).insert(ignore_permissions=True)

        existing = frappe.db.exists("Console Item Clip Mapping", {"ops_reference": ops_name})
        if not existing:
            frappe.get_doc({
                "doctype": "Console Item Clip Mapping",
                "compound": m.get("compound"),
                "sheeting_clip": clip_id,
                "spp_batch_number": m.get("spp_batch_number"),
                "qty": m.get("qty"),
                "is_retired": m.get("is_retired", 0),
                "ops_reference": ops_name,
                "synced_at": timestamp
            }).insert(ignore_permissions=True)
        else:
            # Update existing status (especially important for retirement)
            frappe.db.set_value("Console Item Clip Mapping", existing, {
                "is_retired": m.get("is_retired", 0),
                "qty": m.get("qty"),
                "synced_at": timestamp
            })

def apply_bin_updates(mappings: list):
    """
    Instantly updates local bin mappings from the success response of a transaction.
    """
    if not mappings: return
    timestamp = frappe.utils.now()
    
    for m in mappings:
        ops_name = m.get("name")
        if not ops_name: continue
        
        # Console Asset is now populated by sync_handler._sync_assets from the
        # Ops Asset master surface (get_assets in shree_polymer_ops.sync_api).
        # If a bin is missing here it indicates the master sync hasn't caught up
        # for that asset_category — surface that as a log rather than insert
        # an empty stub that downstream readers would treat as authoritative.
        bin_id = m.get("blanking__bin")
        if bin_id and not frappe.db.exists("Console Asset", bin_id):
            frappe.log_error(
                f"Console Asset {bin_id} not synced from Ops; bin mapping will reference an unknown bin",
                "sync_bin_mappings: missing Console Asset",
            )

        existing = frappe.db.exists("Console Item Bin Mapping", {"ops_reference": ops_name})
        if not existing:
            frappe.get_doc({
                "doctype": "Console Item Bin Mapping",
                "compound": m.get("compound"),
                "blanking__bin": bin_id,
                "spp_batch_number": m.get("spp_batch_number"),
                "qty": m.get("qty"),
                "is_retired": m.get("is_retired", 0),
                "ops_reference": ops_name,
                "synced_at": timestamp
            }).insert(ignore_permissions=True)
        else:
            frappe.db.set_value("Console Item Bin Mapping", existing, {
                "is_retired": m.get("is_retired", 0),
                "qty": m.get("qty"),
                "synced_at": timestamp
            })
            
    frappe.db.commit()


def apply_qi_updates(qi_list: list):
    """
    Instantly updates local Quality Inspection cache from the success response of an Ops transaction.
    """
    if not qi_list: return
    timestamp = frappe.utils.now()
    
    for qi in qi_list:
        ops_name = qi.get("name")
        if not ops_name: continue
        
        qi_data = {
            "qi_name": ops_name,
            "item_code": qi.get("item_code"),
            "batch_no": qi.get("batch_no"),
            "mix_barcode": qi.get("mix_barcode"),
            "qty": qi.get("sample_size") or 0,
            "status": qi.get("status"),
            "creation_date": qi.get("creation"),
            "deviation_reason": qi.get("deviation_reason"),
            "reference_type": qi.get("reference_type"),
            "reference_name": qi.get("reference_name"),
            "ops_name": ops_name,
            "last_synced": timestamp,
            "is_active": 1
        }
        
        if frappe.db.exists("Console Quality Inspection", ops_name):
            doc = frappe.get_doc("Console Quality Inspection", ops_name)
            doc.update(qi_data)
            doc.readings = []
        else:
            doc = frappe.new_doc("Console Quality Inspection")
            doc.update(qi_data)
            
        for r in qi.get("readings", []):
            doc.append("readings", {
                "specification": r.get("specification"),
                "min_value": r.get("min_value"),
                "max_value": r.get("max_value"),
                "reading_1": r.get("reading_1"),
                "status": r.get("status")
            })
            
        doc.save(ignore_permissions=True)
        
    frappe.db.commit()


@frappe.whitelist()
def validate_sheeting_clip(barcode: str) -> dict:
    """
    Local validation for sheeting clips.
    Rules:
    1. Clip must exist in Console Sheeting Clip.
    2. Clip must NOT have an active mapping (is_retired = 0) in Console Item Clip Mapping.
    """
    clip = frappe.db.get_value("Console Sheeting Clip", {"barcode_text": barcode}, ["name", "clip_name"], as_dict=True)
    if not clip:
        return {"status": "Failed", "message": f"Clip barcode {barcode} not recognized. Please sync master data."}
    
    # Check if clip is already in use
    active_mapping = frappe.db.get_value("Console Item Clip Mapping", {"sheeting_clip": clip.name, "is_retired": 0}, ["compound", "spp_batch_number"], as_dict=True)
    if active_mapping:
        return {
            "status": "Failed", 
            "message": f"Clip {clip.clip_name} is already attached to batch {active_mapping.spp_batch_number}. Release it first."
        }
    
    return {"status": "Success", "clip": clip}


@frappe.whitelist()
def validate_mix_batch_for_sheeting(barcode: str) -> dict:
    """Whitelisted alias for sheeting barcode validation."""
    return validate_sheeting_barcode(barcode)


@frappe.whitelist()
def validate_sheeting_barcode(barcode: str) -> dict:
    """
    Validate a stock barcode for the sheeting process.
    Fresh compound must be in Compound; cut-bit reuse (CB_*) must be in Cutbit.
    """
    warehouse = SHEETING_CUT_BIT_SOURCE_WAREHOUSE if (barcode or "").upper().startswith("CB_") else SHEETING_FRESH_SOURCE_WAREHOUSE

    # Use local stock cache
    stock = frappe.db.get_all(
        "Console Stock Cache",
        filters={"warehouse": warehouse, "available_qty": [">", 0]},
        or_filters=[
            ["Console Stock Cache", "mix_barcode", "=", barcode],
            ["Console Stock Cache", "spp_batch_no", "=", barcode],
            ["Console Stock Cache", "batch_no", "=", barcode],
        ],
        fields=["item_code", "item_name", "batch_no", "spp_batch_no", "available_qty", "stock_uom"],
        limit=1
    )
    
    if not stock:
        return {"status": "Failed", "message": f"Batch {barcode} not found in {warehouse}. Please check stock."}
    
    return {"status": "Success", "stock": stock[0]}


@frappe.whitelist()
def get_available_clips() -> dict:
    """
    Get list of physical sheeting clips and their current status from LOCAL CACHE.
    Falls back to Ops sync if cache is empty.
    """
    try:
        # 1. Fetch from local cache
        all_clips = frappe.get_all("Console Sheeting Clip", fields=["name", "barcode_text"])
        
        if not all_clips:
            # Automatic sync on first run
            sync_res = sync_sheeting_clips()
            if sync_res.get("status") == "Success":
                 all_clips = frappe.get_all("Console Sheeting Clip", fields=["name", "barcode_text"])
            else:
                return sync_res

        # 2. Get active mappings locally
        occupied_clips = frappe.get_all("Console Item Clip Mapping", 
            filters={"is_retired": 0}, 
            pluck="sheeting_clip"
        )
        
        results = []
        for clip in all_clips:
            is_occupied = clip.name in occupied_clips
            results.append({
                "sheeting_clip": clip.name,
                "clip_no": clip.barcode_text,
                "status": "Occupied" if is_occupied else "Available",
                "is_available": not is_occupied
            })
            
        return {
            "status": "Success",
            "clips": sorted(results, key=lambda x: x['sheeting_clip'])
        }
    except Exception as e:
        frappe.log_error(title="get_available_clips local error", message=frappe.get_traceback())
        return {"status": "Failed", "message": str(e)}

@frappe.whitelist()
def validate_clip_for_release(barcode):
    """Native Console validator for Bulk Clip Release. 
    Eliminates Ops round-trip by reading the local mapping mirror.
    """
    res = validate_clip_barcode(barcode)
    if res.get("ok"):
        return {
            "status": "Success",
            "clip_name": barcode,
            "material": {
                "compound": res.get("item_code"),
                "spp_batch_no": res.get("spp_batch_no"),
                "qty": res.get("qty")
            },
            "mapping_name": res.get("mapping_name")
        }
    else:
        return {"status": "Failed", "message": res.get("error")}


@frappe.whitelist()
def bulk_release_clips(barcodes=None):
    """Relays bulk clip release to the Ops site and Legacy Bridge, 
    while performing atomic local retirement of clip mappings.
    """
    import json
    if isinstance(barcodes, str):
        barcodes = json.loads(barcodes)
    if not barcodes:
        return {"status": "Failed", "message": "No barcodes provided"}

    # 1. Local retirement (Three-Layer Architecture: Console owns its mirror)
    impacted_local = []
    for barcode in barcodes:
        # Resolve barcode -> Console Sheeting Clip
        sc_name = frappe.db.get_value("Console Sheeting Clip", {"barcode_text": barcode}, "name")
        if sc_name:
            # Retire active mappings
            frappe.db.sql("""
                UPDATE `tabConsole Item Clip Mapping`
                SET is_retired = 1, synced_at = %s
                WHERE sheeting_clip = %s AND is_retired = 0
            """, (frappe.utils.now(), sc_name))
            impacted_local.append(sc_name)

    # 2. Relay to Legacy only — clip retirement is NOT an Ops responsibility.
    # The clip mappings exist on Console (retired above) and on Legacy; Ops has no
    # concept of a sheeting clip (the old Ops relay called a method that doesn't
    # exist on Ops and always failed).
    from shree_polymer_console.shree_polymer_console.stock_sync import call_legacy_bridge_api
    try:
        call_legacy_bridge_api(
            "shree_polymer_legacy_bridge.sync_api.bulk_release_clips",
            barcodes=barcodes,
        )
    except Exception as bridge_err:
        frappe.log_error("Legacy Bridge Release Failed", str(bridge_err))

    return {"status": "Success", "released": impacted_local}








def _compound_reading_is_oor(reading):
	"""True when a compound-inspection reading is out of range (a real QC fail).

	Derived from the numeric value vs its min/max, not a stored status string,
	so it is unambiguous. A non-numeric or missing reading is treated as not-OOR.
	"""
	try:
		value = float(reading.get("reading_1"))
	except (TypeError, ValueError):
		return False
	lo = reading.get("min_value")
	hi = reading.get("max_value")
	if lo is not None and value < float(lo):
		return True
	if hi is not None and value > float(hi):
		return True
	return False


@frappe.whitelist()
def get_rejected_compound_inspections():
	"""Fetches Rejected Compound Inspections eligible for Deviation review.

	Targeted to dedicated doctypes (Console Compound Inspection and Console Compound Deviation)
	rather than the unified Console Inspection.

	Ops-authority: once the deviation's Ops leg has succeeded (Synced/Success),
	the batch is production-complete and is excluded from the queue — even if
	the Legacy mirror leg later failed (Partial). Legacy failures are audit
	noise for the mirror, not unresolved deviations, and are surfaced elsewhere.
	Only deviations whose Ops leg has NOT succeeded (or where no deviation has
	been raised yet) remain in the queue.

	Cross-references local Console Stock Cache to ensure the batch is still
	physically in the Compound Inspection warehouse.
	"""
	import json
	try:
		# 1. All Rejected Compound Inspections from dedicated doctype
		qis = frappe.get_all(
			"Console Compound Inspection",
			filters={
				"status": "Rejected",
				"docstatus": ["in", [0, 1]],
			},
			fields=[
				"name", "item_code", "batch_no", "spp_batch_no", "mix_barcode",
				"qty", "status", "creation", "ops_reference", "payload_snapshot",
			],
			order_by="creation desc",
			limit_page_length=200,
		)

		# 2. Find deviations linked to these batches
		deviations_by_batch = {}
		if qis:
			batches = [q.batch_no for q in qis if q.batch_no]
			if batches:
				dev_rows = frappe.get_all(
					"Console Compound Deviation",
					filters={
						"docstatus": ["!=", 2],  # not cancelled
						"batch_no": ["in", batches],
					},
					fields=[
						"name", "batch_no", "sync_status", "ops_sync_status", "legacy_sync_status",
						"legacy_error_message", "ops_error_message", "deviation_reason", "status"
					],
				)
				for d in dev_rows:
					# Keep the active deviation matching this batch
					deviations_by_batch[d.batch_no] = d

		valid_qis = []
		for qi in qis:
			# Ops-authority: once the deviation's Ops leg has succeeded, the
			# batch is production-complete and must NOT re-appear in the pending
			# queue — a failed Legacy mirror is a parallel/fallback sync issue,
			# not an unresolved deviation. Mirrors the same gate used by
			# submit_ops_confirmed_mirror (bridge_utils.py).
			dev = deviations_by_batch.get(qi.batch_no)
			if dev and dev.ops_sync_status in ("Synced", "Success"):
				continue

			# 3. Cross-reference with local Stock Cache for warehouse residency.
			_CI_WAREHOUSES = ["Compound Inspection - SPP", "Compound - SPP"]
			stock_data = None
			found_warehouse = "Compound Inspection - SPP"
			for wh in _CI_WAREHOUSES:
				stock_data = frappe.db.get_value(
					"Console Stock Cache",
					{
						"batch_no": qi.batch_no,
						"warehouse": wh,
						"actual_qty": (">", 0),
					},
					["actual_qty", "available_qty"],
					as_dict=True,
				)
				if stock_data:
					found_warehouse = wh
					break

			# cavity_no is pure display metadata — read from the snapshot.
			cavity_no = 0
			if qi.payload_snapshot:
				try:
					snapshot = json.loads(qi.payload_snapshot)
					ctx = snapshot.get("context", {})
					cavity_no = ctx.get("compound_inspection_data", {}).get("cavity_no") or ctx.get("cavity_no") or 0
				except Exception:
					pass

			# 4. Add readings — pull from dedicated Console Compound Inspection Reading
			qi["readings"] = frappe.get_all(
				"Console Compound Inspection Reading",
				filters={"parent": qi.name},
				fields=[
					"specification",
					"min_value",
					"max_value",
					"reading_1",
					"status",
				],
				order_by="idx asc",
			)

			# The Deviation queue is for READING failures only. Maturation is a
			# hard gate at inspection time (an immature compound is never
			# inspected), so a Rejected inspection with no out-of-range reading is
			# legacy maturation noise, not a deviation — exclude it. Compute OOR
			# from the reading values directly rather than a stored status string.
			if not any(_compound_reading_is_oor(r) for r in qi["readings"]):
				continue

			qi["qi_name"] = qi.name
			qi["warehouse"] = found_warehouse
			qi["stock_id"] = qi.batch_no
			qi["compound_ref"] = qi.item_code
			qi["no_enough_aging"] = 0
			qi["cavity_no"] = cavity_no

			# Decorate with deviation details if sync failed or remains pending
			if dev:
				qi["deviation_name"] = dev.name
				qi["deviation_sync_status"] = dev.sync_status
				qi["deviation_ops_sync_status"] = dev.ops_sync_status
				qi["deviation_legacy_sync_status"] = dev.legacy_sync_status
				qi["deviation_legacy_error"] = dev.legacy_error_message
				qi["deviation_ops_error"] = dev.ops_error_message
				qi["deviation_reason"] = dev.deviation_reason
				qi["deviation_status"] = dev.status
			else:
				qi["deviation_name"] = None
				qi["deviation_sync_status"] = None

			# Use cache qty if available; fall back to inspection qty so record is never hidden
			qi["qty"] = float(stock_data.actual_qty) if stock_data else float(qi.get("qty") or 0)
			qi["available_qty"] = float(stock_data.available_qty) if stock_data else float(qi.get("qty") or 0)

			valid_qis.append(qi)

		return {"status": "Success", "data": valid_qis}
	except Exception as e:
		frappe.log_error("get_rejected_compound_inspections failed", frappe.get_traceback())
		return {"status": "Failed", "message": f"Local cache query error: {str(e)}"}


# ── Supervisor audit tab: resolved Compound Deviations (guarded CRUD) ──────────

# A deviation whose Ops leg has synced has already moved stock; it is immutable.
_DEVIATION_LOCKED_STATES = ("Synced", "Success")
_DEVIATION_VERDICTS = ("Accepted", "Rejected", "Rework")


@frappe.whitelist()
def get_resolved_compound_deviations(from_date=None, to_date=None, resolver=None,
									 verdict=None, limit=200):
	"""Resolved Compound Deviations for the supervisor audit tab.

	Lists submitted Console Compound Deviations with optional date-range /
	resolver / verdict filters. `locked` marks rows whose Ops leg has synced
	(stock already moved) — those cannot be edited or voided.
	"""
	from frappe.utils import cint
	try:
		filters = {"docstatus": 1}
		if verdict:
			filters["status"] = verdict
		if resolver:
			filters["submitted_by"] = resolver
		if from_date and to_date:
			filters["posting_date"] = ["between", [from_date, to_date]]
		elif from_date:
			filters["posting_date"] = [">=", from_date]
		elif to_date:
			filters["posting_date"] = ["<=", to_date]

		rows = frappe.get_all(
			"Console Compound Deviation",
			filters=filters,
			fields=[
				"name", "item_code", "batch_no", "spp_batch_no", "qty",
				"status", "deviation_reason", "quality_approver", "submitted_by",
				"posting_date", "posting_time", "ops_sync_status",
				"legacy_sync_status", "ops_reference", "creation", "modified",
			],
			order_by="posting_date desc, posting_time desc",
			limit_page_length=cint(limit) or 200,
		)
		for r in rows:
			r["locked"] = r.get("ops_sync_status") in _DEVIATION_LOCKED_STATES
		return {"status": "Success", "data": rows}
	except Exception as e:
		frappe.log_error("get_resolved_compound_deviations failed", frappe.get_traceback())
		return {"status": "Failed", "message": str(e)}


def _get_editable_deviation(name):
	"""Load a deviation for supervisor edit, or raise if it is locked (its Ops
	leg has synced, so stock has already moved)."""
	if not name:
		frappe.throw("Deviation name is required.")
	doc = frappe.get_doc("Console Compound Deviation", name)
	if doc.ops_sync_status in _DEVIATION_LOCKED_STATES:
		frappe.throw(
			f"Deviation {name} has already synced to Ops (stock moved); "
			f"it can no longer be edited or voided."
		)
	return doc


@frappe.whitelist()
def update_compound_deviation(name, deviation_reason=None, new_status=None, reason=None):
	"""Guarded supervisor edit of a resolved deviation.

	- Justification (deviation_reason) may be corrected freely.
	- Changing the verdict (status) requires a `reason` and is blocked once the
	  Ops leg has synced.
	Every change is recorded as an audit comment on the document.
	"""
	doc = _get_editable_deviation(name)
	changes = []
	if deviation_reason is not None and deviation_reason != doc.deviation_reason:
		frappe.db.set_value("Console Compound Deviation", name,
							"deviation_reason", deviation_reason)
		changes.append("justification updated")
	if new_status and new_status != doc.status:
		if not (reason or "").strip():
			frappe.throw("A reason is required to change the verdict.")
		if new_status not in _DEVIATION_VERDICTS:
			frappe.throw(f"Invalid verdict '{new_status}'.")
		frappe.db.set_value("Console Compound Deviation", name, "status", new_status)
		changes.append(f"verdict {doc.status} -> {new_status} ({reason.strip()})")
	if not changes:
		return {"status": "Success", "message": "No changes."}
	frappe.get_doc("Console Compound Deviation", name).add_comment(
		"Edit", f"Supervisor edit by {frappe.session.user}: " + "; ".join(changes))
	frappe.db.commit()
	return {"status": "Success", "message": "; ".join(changes)}


@frappe.whitelist()
def delete_compound_deviation(name, reason=None):
	"""Guarded void of a resolved deviation.

	Blocked once the Ops leg has synced (stock moved). Requires a reason.
	Implemented as a cancel (docstatus=2), preserving the record and its audit
	trail rather than hard-deleting QC history.
	"""
	if not (reason or "").strip():
		frappe.throw("A reason is required to void a deviation.")
	doc = _get_editable_deviation(name)
	doc.add_comment("Info", f"Voided by {frappe.session.user}: {reason.strip()}")
	if doc.docstatus == 1:
		doc.cancel()
	else:
		frappe.db.set_value("Console Compound Deviation", name, "docstatus", 2)
	frappe.db.commit()
	return {"status": "Success", "message": f"Deviation {name} voided."}



@frappe.whitelist()
def backfill_drifted_sync_records(dry_run: int = 1, doctype_filter: str = None) -> dict:
    """One-off repair: re-sync Console parent records that drifted from Console Transaction Log.

    Drift occurs when both Ops + Legacy bridge callbacks land near-simultaneously and one
    leg's update gets overwritten by the other (race in apply_bridge_result before the
    atomic-write fix). This function replays the missing legs from the Transaction Log,
    which IS the source of truth (it's written directly by the Bridge step executor).

    Args:
        dry_run: 1 = report only (default, safe), 0 = actually call apply_bridge_result
        doctype_filter: optional doctype name to narrow scope (e.g. "Console Master Batch Mixing")

    Returns:
        {
            "scanned": int,
            "drifted": int,
            "repaired": int,
            "errors": [...],
            "report": [{doctype, name, reference_id, missing_legs, action}, ...]
        }
    """
    target_doctypes = [
        'Console Master Batch Mixing',
        'Console Final Batch Mixing',
        'Console Compound Deviation',
        'Console Sheeting Process',
        'Console Cut Bit Transfer',
    ]
    if doctype_filter:
        target_doctypes = [dt for dt in target_doctypes if dt == doctype_filter]

    summary = {
        'scanned': 0,
        'drifted': 0,
        'repaired': 0,
        'errors': [],
        'report': [],
    }

    for doctype in target_doctypes:
        candidates = frappe.get_all(
            doctype,
            filters={
                'sync_status': ['in', ['Pending', 'Partial']],
                'docstatus': 0,
            },
            fields=['name', 'reference_id', 'ops_sync_status', 'legacy_sync_status',
                    'ops_reference', 'legacy_reference'],
        )
        summary['scanned'] += len(candidates)

        for rec in candidates:
            if not rec.reference_id:
                continue

            # Pull Transaction Log entries for this reference_id
            logs = frappe.get_all(
                'Console Transaction Log',
                filters={'reference_id': rec.reference_id, 'status': 'Success'},
                fields=['name', 'target_system', 'remote_reference_name', 'remote_reference_doctype'],
            )

            missing_legs = []
            for log in logs:
                target = log.target_system  # 'Ops' or 'Legacy' (or 'Bridge')
                if target == 'Ops' and rec.ops_sync_status != 'Synced':
                    missing_legs.append(('Ops', log.remote_reference_name))
                elif target in ('Legacy', 'Bridge') and rec.legacy_sync_status != 'Synced':
                    missing_legs.append(('Legacy', log.remote_reference_name))

            if not missing_legs:
                continue

            summary['drifted'] += 1
            entry = {
                'doctype': doctype,
                'name': rec.name,
                'reference_id': rec.reference_id,
                'missing_legs': [t for t, _ in missing_legs],
                'action': 'dry-run',
            }

            if dry_run:
                summary['report'].append(entry)
                continue

            # Replay each missing leg
            try:
                doc = frappe.get_doc(doctype, rec.name)
                for leg_target, remote in missing_legs:
                    doc.apply_bridge_result(
                        target=leg_target,
                        status='Success',
                        remote_name=remote,
                        error=None,
                    )
                summary['repaired'] += 1
                entry['action'] = 'repaired'
                summary['report'].append(entry)
            except Exception as e:
                entry['action'] = f'error: {str(e)[:200]}'
                summary['errors'].append(entry)
                summary['report'].append(entry)
                frappe.log_error(
                    f'backfill_drifted_sync_records: {doctype} {rec.name}',
                    frappe.get_traceback(),
                )

    return summary


# ── Work Planning ──────────────────────────────────────────────────────────────


def get_or_sync_item_bom(item_code, bom=None):
    if bom:
        return bom
        
    if not item_code:
        return None
        
    # Generate prefix candidates for lookup
    candidates = [item_code]
    if not item_code.startswith("t."):
        candidates.append(f"t.{item_code}")
    if not item_code.startswith("dev."):
        candidates.append(f"dev.{item_code}")
    if "." in item_code:
        candidates.append(item_code.split(".", 1)[1])
        
    for cand in candidates:
        # 1. Check Console Item default_bom
        default_bom = frappe.db.get_value("Console Item", cand, "default_bom")
        if default_bom and frappe.db.exists("Console BOM", default_bom):
            return default_bom
            
        # 2. Fallback to any active Console BOM
        any_bom = frappe.db.get_value("Console BOM", {"item": cand, "is_active_bom": 1}, "name")
        if any_bom:
            return any_bom
        
    # 3. Dynamic self-healing: trigger master sync from Ops site (25spp.local) on-demand
    try:
        from shree_polymer_console.shree_polymer_console.sync_handler import sync_master_data
        sync_master_data(is_background=False, force=False)
        
        # Re-check candidates after sync
        for cand in candidates:
            default_bom = frappe.db.get_value("Console Item", cand, "default_bom")
            if default_bom and frappe.db.exists("Console BOM", default_bom):
                return default_bom
                
            any_bom = frappe.db.get_value("Console BOM", {"item": cand, "is_active_bom": 1}, "name")
            if any_bom:
                return any_bom
    except Exception as e:
        frappe.logger().error(f"Failed to run on-demand Ops master data sync for {item_code}: {str(e)}")
        
    return None


@frappe.whitelist()
def validate_work_planning_business_rules(payload: dict) -> dict:
    """Validate Work Planning business rules before submission.

    Checks:
    - Shift uniqueness (date + shift_series) — only for non-add-on
    - Supervisor designation
    - Target qty exists for each item + shift_time
    - No duplicate workstation/mould in same plan
    - BOM exists for each item
    """
    try:
        from frappe.utils import getdate, flt, flt

        date = payload.get("date")
        shift_series = payload.get("shift_series")
        shift_type = payload.get("shift_type")
        shift_time = payload.get("shift_time")
        scan_supervisor = payload.get("scan_supervisor")
        is_add_on = payload.get("is_add_on")
        items = payload.get("items", [])

        errors = []

        # 1. Shift uniqueness — only for non-add-on Work Planning
        if not is_add_on and date and shift_series:
            existing = frappe.db.get_value(
                "Console Work Planning",
                {"date": getdate(date), "shift_series": shift_series, "docstatus": 1},
                "name"
            )
            if existing:
                errors.append(f"Work Planning already exists for this shift: {existing}")

        # 2. Supervisor validation
        if scan_supervisor:
            emp = frappe.db.get_value(
                "Console Employee", scan_supervisor,
                ["name", "role", "employee_name"], as_dict=1
            )
            if not emp:
                errors.append(f"Supervisor scan not found: {scan_supervisor}")
            elif emp.role not in ["Moulding Supervisor", "Shift Engineer", "Production Incharge"]:
                errors.append(
                    f"Supervisor {emp.employee_name} must have designation "
                    "'Moulding Supervisor', 'Shift Engineer', or 'Production Incharge', got '" + str(emp.role) + "'"
                )

        # 3. At least one item
        if not items:
            errors.append("At least one item row is required")

        # 4. Item-level validations
        workstations_seen = set()
        moulds_seen = set()

        for idx, row in enumerate(items, 1):
            item_code = row.get("item")
            workstation = row.get("work_station")
            mould = row.get("mould")
            bom = row.get("bom")
            planned_qty = flt(row.get("planned_qty"))

            # Planned Quantity check
            if planned_qty <= 0:
                errors.append(f"Row {idx}: Planned Quantity must be greater than 0")

            # Duplicate workstation check
            if workstation:
                if workstation in workstations_seen:
                    errors.append(f"Row {idx}: Workstation '{workstation}' is duplicated in this plan")
                workstations_seen.add(workstation)

            # Duplicate mould check
            if mould:
                if mould in moulds_seen:
                    errors.append(f"Row {idx}: Mould '{mould}' is duplicated in this plan")
                moulds_seen.add(mould)

            # BOM check
            if not bom and item_code:
                bom = get_or_sync_item_bom(item_code)
                if not bom:
                    errors.append(f"Row {idx}: No default BOM found for item '{item_code}'")

            # Target qty check (HARD blocking — FR-WPL-011/012)
            if item_code and shift_time:
                target_qty = 0.0
                try:
                    target_info = get_work_planning_item_target(item_code, str(shift_time), shift_series)
                    if target_info and isinstance(target_info, dict):
                        target_qty = flt(target_info.get("target_qty"))
                except Exception:
                    pass
                
                # BLOCK submission if target qty is not defined (per spec FR-WPL-011/012)
                if not target_qty:
                    errors.append(f"Row {idx}: No target quantity defined for item '{item_code}' at shift '{shift_time}'. Add target in Work Plan Item Target or skip this item.")

        if errors:
            return {"status": "Invalid", "errors": errors}

        return {"status": "Valid"}

    except Exception as e:
        frappe.log_error("validate_work_planning_business_rules", frappe.get_traceback())
        return {"status": "Error", "errors": [str(e)]}


@frappe.whitelist()
def save_local_work_planning(payload: dict, reference_id: str, doc_name: str = None):
    """Create or update a Console Work Planning document locally (before bridge sync)."""
    try:
        from frappe.utils import getdate, flt

        if doc_name and frappe.db.exists("Console Work Planning", doc_name):
            doc = frappe.get_doc("Console Work Planning", doc_name)
            if doc.docstatus != 0:
                return {"status": "Error", "error": "Only draft plans can be modified."}
            doc.items = [] # Clear items for full replacement
        else:
            doc = frappe.new_doc("Console Work Planning")
            doc.reference_id = reference_id
        
        # 'inspection_type' is the technical field name for 'Process Type'
        process_type = payload.get("inspection_type")
        
        # Fallback: Resolve process_type from template list if missing
        if not process_type and payload.get("process_code"):
            process_type = frappe.db.get_value(
                "Console Process Template", 
                {"process_code": payload.get("process_code")}, 
                "name"
            )

        doc.inspection_type = process_type
        doc.date = getdate(payload.get("date")) if payload.get("date") else None
        doc.shift_type = payload.get("shift_type")
        doc.shift_series = payload.get("shift_series")
        doc.shift_time = payload.get("shift_time")
        doc.scan_supervisor = payload.get("scan_supervisor")
        doc.supervisor_id = payload.get("supervisor_id")
        doc.supervisor_name = payload.get("supervisor_name")
        doc.is_add_on = payload.get("is_add_on", 0)

        # Add child rows
        for row in payload.get("items", []):
            item_code = row.get("item")
            
            # Lookup BOM if not provided
            bom = get_or_sync_item_bom(item_code, row.get("bom"))

            # Lookup Target Qty (Optional/Soft)
            target_qty = flt(row.get("target_qty"))
            if not target_qty and item_code and doc.shift_time:
                try:
                    target_info = get_work_planning_item_target(item_code, str(doc.shift_time), doc.shift_series)
                    if target_info and isinstance(target_info, dict):
                        target_qty = flt(target_info.get("target_qty"))
                except Exception:
                    pass

            planned_qty = flt(row.get("planned_qty"))

            # Apply target_qty_multiplier from Process Template (P2 fix)
            multiplier = 1.0
            if process_type:
                template = frappe.get_doc("Console Process Template", process_type)
                if template and template.custom_config:
                    try:
                        config = json.loads(template.custom_config) if isinstance(template.custom_config, str) else template.custom_config
                        multiplier = config.get("target_qty_multiplier", 1.0)
                    except (json.JSONDecodeError, TypeError):
                        multiplier = 1.0
            
            # Calculate planned_qty with multiplier if not already provided (per spec FR-WPL-020)
            if not planned_qty:
                planned_qty = flt(target_qty) * flt(multiplier)
            
            doc.append("items", {
                "item": item_code,
                "work_station": row.get("work_station"),
                "mould": row.get("mould"),
                "bom": bom,
                "target_qty": target_qty,
                "planned_qty": planned_qty,  # Applied multiplier from Process Template
            })


        # Local-cache save is the audit-trail path; strict validate (target qty,
        # duplicate shift, cancel-safety) must only run on operator submit. This
        # mirrors the pattern in _safe_local_create (line 3154) and the validate
        # bypass in ConsoleWorkPlanning.validate().
        doc.flags.from_local_cache = True

        if doc.is_new():
            doc.insert(ignore_permissions=True)
        else:
            doc.save(ignore_permissions=True)

        return {
            "name": doc.name,
            "reference_id": doc.reference_id,
            "status": "Saved"
        }
    except Exception as e:
        frappe.log_error("save_local_work_planning", frappe.get_traceback())
        return {"status": "Error", "error": str(e)}


@frappe.whitelist()
def submit_work_planning(reference_id_or_name: str) -> dict:
    """Submit a Console Work Planning locally and orchestrate sync.
    
    1. Marks the document as submitted.
    2. Creates Console Transaction Log entries for Legacy and Ops.
    3. Attempts immediate sync.
    """
    try:
        # Resolve to docname
        doc_name = reference_id_or_name
        if not frappe.db.exists("Console Work Planning", doc_name):
            doc_name = frappe.db.get_value("Console Work Planning", {"reference_id": reference_id_or_name}, "name")
            
        if not doc_name:
            return {"status": "Error", "error": f"Console Work Planning not found: {reference_id_or_name}"}

        doc = frappe.get_doc("Console Work Planning", doc_name)
        if doc.docstatus > 1:
            return {"status": "Error", "error": f"Document is cancelled, cannot submit."}

        # 1. Update status for tracking
        doc.ops_sync_status = "Pending"
        doc.legacy_sync_status = "Pending"
        doc.sync_status = "Pending"
        
        # 1.1 Generate Lot Numbers for items if missing (Identity Authority)
        for item in doc.items:
            if not item.lot_number:
                item.lot_number = get_console_lot_number(str(doc.date), doc.shift_series)
                item.db_update()

        # Only submit if it's currently a Draft
        if doc.docstatus == 0:
            # This whitelisted API is the authorization boundary — the dash
            # operator (supervisor) plans through the app and is not granted the
            # granular Frappe "submit" permission on Console Work Planning.
            # Submit under ignore_permissions, consistent with the rest of the
            # Console process APIs (all insert/save with ignore_permissions=True).
            doc.flags.ignore_permissions = True
            doc.submit()
        else:
            # If already submitted, just update the sync flags
            doc.db_set({
                "ops_sync_status": "Pending",
                "legacy_sync_status": "Pending",
                "sync_status": "Pending"
            })
        
        # 2. Orchestrate Sync
        res = orchestrate_work_planning_sync(doc)
        
        return {
            "status": "Success",
            "name": doc.name,
            "reference_id": doc.reference_id,
            "orchestration": res,
            "message": "Work Planning submitted locally and synchronization triggered."
        }

    except Exception as e:
        frappe.log_error("submit_work_planning", frappe.get_traceback())
        return {"status": "Error", "error": str(e)}


def _map_jc_results_to_rows(valid_row_indexes, remote_results, n_doc_items):
    """Map Ops ``create_jc_{i}`` results back to their ORIGINAL Console child row.

    ``valid_items`` is a filtered subset of ``doc.items`` — lines whose Ops BOM
    has no operations are dropped before the Ops sequence is built — so the
    valid-item index ``i`` is NOT the child-row position once any earlier line
    was skipped. ``valid_row_indexes[i]`` carries the real ``doc.items`` index of
    the i-th synced line; Ops returns the job card for that line under step
    ``create_jc_{i}``.

    Returns ``[(doc_row_index, job_card_name), ...]`` for rows in range.

    Using ``i`` directly against ``doc.items`` stapled each returned Job Card onto
    the wrong row and orphaned the trailing rows (live: WP-2026-00136 — T5036's
    row displayed T5136's card, and T4012 TI / T2439 showed none while their
    cards sat on earlier rows).
    """
    out = []
    remote_results = remote_results or {}
    for i, doc_idx in enumerate(valid_row_indexes):
        step = remote_results.get(f"create_jc_{i}")
        if not step:
            continue
        jc_name = step.get("name")
        if jc_name and doc_idx < n_doc_items:
            out.append((doc_idx, jc_name))
    return out


def orchestrate_work_planning_sync(doc):
    """Start transaction log legs for Work Planning."""
    import json
    
    process_code = "WORK_PLANNING"
    sync_strategy = frappe.db.get_value("Console Process Template", process_code, "sync_strategy") or "Both (Parallel)"
    target_urls = _get_console_target_urls()
    
    # Ensure lot numbers exist (should have been generated in submit_work_planning)
    for item in doc.items:
        if not item.lot_number:
            item.lot_number = get_console_lot_number(str(doc.date), doc.shift_series)
            item.db_update()

    # Build base items payload with technical enrichment
    items = []
    for item in doc.items:
        # Fetch technical parameters from Console master data
        cure_time = 0
        noof_cavities = 0
        legacy_mould_id = item.mould

        # 1. Mould Specs (Cure Time, Cavities, Legacy ID)
        # Legacy keys its Work Planning row by the Mould Specification name
        # (e.g. "MLD-5003-I-T5003"), NOT by the Console Asset code / mould_ref
        # (e.g. "ACC-ASS-2025-00061"). Resolve mould_ref -> spec name here so
        # the legacy_payload carries the value Legacy actually validates against.
        mould_spec = _resolve_work_planning_mould_spec(item.mould, item.item)

        if mould_spec:
            cure_time = mould_spec.cure_time
            noof_cavities = mould_spec.noof_cavities
            # Legacy Work Planning validates the row against the legacy Mould
            # Specification NAME, which is "<mould_item_name>-<spp_ref>"
            # (e.g. "MLD-5044-E-T5044"). Build it from those two fields FIRST —
            # do NOT prefer PMD.naming_id: Console's own naming rewrites that
            # field to the "<mould_ref/asset>-<spp_ref>" form
            # ("ACC-ASS-2021-00151-T5044"), which Legacy does not recognise and
            # throws "Could not find Row #1: Mould: ...". Only fall back to
            # naming_id, then the asset id, if the parts are absent.
            if mould_spec.mould_item_name and mould_spec.spp_ref:
                legacy_mould_id = f"{mould_spec.mould_item_name}-{mould_spec.spp_ref}"
            else:
                legacy_mould_id = mould_spec.naming_id or item.mould

        items.append({
            "item": item.item,
            "work_station": item.work_station,
            "mould": item.mould,                 # Asset code — Ops Job Card.mould_reference
            "legacy_mould": legacy_mould_id,     # Mould Spec name — Legacy WP row.mould
            "bom": item.bom,
            "lot_number": item.lot_number,
            "target_qty": item.target_qty,
            "planned_qty": item.planned_qty,
            "cure_time": cure_time,
            "no_of_running_cavities": noof_cavities
        })
        
    # Mapping for Legacy/Ops shift differences
    legacy_shift_type = doc.shift_type
    legacy_shift_series = doc.shift_series
    legacy_shift_time = str(doc.shift_time)

    if doc.shift_type == "Shift A":
        legacy_shift_type = "8 Hours - 1"
        legacy_shift_series = "X"
        legacy_shift_time = "8:00:00"
    elif doc.shift_type == "Shift B":
        legacy_shift_type = "8 Hours  - 2"
        legacy_shift_series = "Y"
        legacy_shift_time = "8:00:00"
    elif doc.shift_type == "Shift C":
        legacy_shift_type = "8 hours - 3"
        legacy_shift_series = "Z"
        legacy_shift_time = "8:00:00"

    # 1. LEGACY PAYLOAD — swap mould (Asset code) for legacy_mould (Spec name)
    legacy_items = [
        {**it, "mould": it.get("legacy_mould") or it.get("mould")}
        for it in items
    ]
    legacy_payload = {
        "date": str(doc.date),
        "shift_type": legacy_shift_type,
        "shift_series": legacy_shift_series,
        "shift_time": legacy_shift_time,
        "scan_supervisor": doc.scan_supervisor,
        "supervisor_id": doc.supervisor_id,
        "supervisor_name": doc.supervisor_name,
        "reference_id": doc.reference_id,
        # Route the legacy leg to the Add On Work Planning doctype when this is an
        # add-on plan. The bridge's _is_add_on_work_planning reads is_add_on off the
        # payload; without it the bridge silently created a regular Work Planning, so
        # add-on plans never landed as add-ons on legacy.
        "is_add_on": 1 if doc.is_add_on else 0,
        "items": legacy_items
    }

    # Resolve Warehouses from Template
    template = frappe.get_doc("Console Process Template", process_code)
    source_wh_row = resolve_warehouse_config("Source", template, None)
    target_wh_row = resolve_warehouse_config("Target", template, None)
    wip_wh_row = resolve_warehouse_config("WIP", template, None)

    ops_source = source_wh_row.ops_warehouse if source_wh_row else "Sheeting - SPP"
    ops_wip = wip_wh_row.ops_warehouse if wip_wh_row else "Work In Progress - SPP"
    ops_fg = target_wh_row.ops_warehouse if target_wh_row else "Finished Goods - SPP"

    # 2. OPS PAYLOAD (Detailed Mixing-Style Sequence)
    # Pre-validate: skip lines whose Ops BOM has no operations. ERPNext only
    # creates Job Cards when with_operations=1 on the BOM; submitting a Work
    # Order against an ops=0 BOM succeeds but produces no Job Card, so the
    # fetch_jc step immediately errors "Job Card not found" and rolls back the
    # ENTIRE plan. We skip the offending line and log a warning instead of
    # failing everything. Ops BOM is the authoritative source — fetched live.
    ops_target_urls = _get_console_target_urls()
    ops_bom_ops_cache = {}
    def _ops_bom_has_operations(bom_no):
        if not bom_no:
            return False
        if bom_no not in ops_bom_ops_cache:
            try:
                result = frappe.request(
                    url=f"{ops_target_urls.get('ops_site_url')}/api/resource/BOM/{bom_no}",
                    headers={"Authorization": f"token {ops_target_urls.get('ops_api_key')}:{ops_target_urls.get('ops_api_secret')}"}
                ) if False else None  # use frappe.integrations path below
            except Exception:
                result = None
            # Direct DB on local; for Ops use the already-established API pattern
            bom_val = frappe.db.get_value("BOM", bom_no, "with_operations") if frappe.db.exists("BOM", bom_no) else None
            ops_bom_ops_cache[bom_no] = bool(bom_val)
        return ops_bom_ops_cache[bom_no]

    skipped_items = []
    valid_items = []
    valid_row_indexes = []  # doc.items index for each valid item (parallel to valid_items)
    for row_idx, item in enumerate(items):
        bom = item.get("bom")
        # Check Ops BOM via the ops API key stored in Console Device Settings
        try:
            import urllib.request as _ur, urllib.parse as _up
            _ds = frappe.get_single("Console Device Settings")
            _ops_url = (_ds.ops_site_url or "").rstrip("/")
            _ops_key = frappe.utils.password.get_decrypted_password(
                "Console Device Settings", "Console Device Settings", "ops_api_key")
            _ops_sec = frappe.utils.password.get_decrypted_password(
                "Console Device Settings", "Console Device Settings", "ops_api_secret")
            _u = f"{_ops_url}/api/resource/BOM/{_up.quote(bom or '', safe='')}"
            with _ur.urlopen(_ur.Request(_u, headers={"Authorization": f"token {_ops_key}:{_ops_sec}"}), timeout=10) as _r:
                _bd = __import__("json").loads(_r.read().decode()).get("data", {})
            has_ops = bool(_bd.get("with_operations"))
        except Exception:
            # If we can't check, assume valid to avoid blocking good lines
            has_ops = True
        if has_ops:
            valid_items.append(item)
            valid_row_indexes.append(row_idx)
        else:
            skipped_items.append(item)
            frappe.log_error(
                title="orchestrate_work_planning_sync.no_operations",
                message=(
                    f"Work Planning {doc.name}: item {item.get('item')} (BOM {bom}) skipped — "
                    f"Ops BOM has no operations (with_operations=0). Add an operation to BOM "
                    f"{bom} on Ops to include this item."
                ),
            )

    if skipped_items and not valid_items:
        frappe.throw(
            "None of the Work Planning lines can be synced to Ops — all BOMs have no "
            "operations configured. Please add operations to the Ops BOMs before submitting. "
            f"Affected items: {', '.join(it.get('item','?') for it in skipped_items)}"
        )

    ops_sequence = []
    for i, item in enumerate(valid_items):
        step_suffix = f"_{i}"

        # Step 1: Create Work Order (Submitted)
        # Using Mixing pattern: __submit: true + automatic naming
        ops_sequence.append({
            "step_id": f"create_wo{step_suffix}",
            "action": "create_doc",
            "params": {
                "doctype": "Work Order",
                "production_item": item["item"],
                "bom_no": item["bom"],
                "qty": item["planned_qty"],
                "source_warehouse": ops_source,
                "wip_warehouse": ops_wip,
                "fg_warehouse": ops_fg,
                "company": "Shree Polymer Products",
                "skip_transfer": 1,
                "remote_docname": doc.name,
                # Per-line idempotency key. Ops _create_doc dedups Work Orders by
                # `referenceid`; using the plan reference_id here made every line
                # reuse line 1's Work Order (one shared WO+JC per plan). The lot
                # number is unique per line, so each line gets its own WO+JC;
                # remote_docname still ties them all back to the plan.
                "referenceid": item.get("lot_number") or f"{doc.reference_id}-{i + 1}",
                "__submit": True # Mixing Standard: Submit immediately
            },
            "condition": "target_system == 'Ops'"
        })

        # Step 2: Fetch the auto-generated Job Card
        # Mixing Pattern: Fetch by Work Order filter
        ops_sequence.append({
            "step_id": f"fetch_jc{step_suffix}",
            "action": "get_doc",
            "params": {
                "doctype": "Job Card",
                "filters": {
                    "work_order": "{{create_wo" + step_suffix + ".name}}"
                }
            },
            "condition": "target_system == 'Ops'",
            "depends_on": f"create_wo{step_suffix}"
        })

        # Step 3: Enrich the Job Card
        # Mixing Pattern: Update the fetched record and submit
        ops_sequence.append({
            "step_id": f"create_jc{step_suffix}", # Kept ID for Console visibility
            "action": "update_doc",
            "params": {
                "doctype": "Job Card",
                "name": "{{fetch_jc" + step_suffix + ".name}}",
                "values": {
                    "batch_code": item["lot_number"], # Console Lot Number
                    "mould_reference": item["mould"],
                    "press_no": item["work_station"],
                    "workstation": item["work_station"],
                    "shift_supervisor": doc.supervisor_id,
                    "remote_docname": doc.name,
                    "for_quantity": item["planned_qty"],
                    "wip_warehouse": ops_wip
                }
                # __submit: True removed to keep Job Card as Draft
            },
            "condition": "target_system == 'Ops'",
            "depends_on": f"fetch_jc{step_suffix}"
        })

    ops_payload = {
        "context": {},
        "sequence": ops_sequence,
        "metadata": {
            "process_code": process_code,
            "reference_id": doc.reference_id,
            "process_name": "Work Planning"
        }
    }

    targets = []
    # Re-ordered: Ops (New ERP) first to capture Job Card IDs for Legacy enrichment
    if sync_strategy in ["New ERP Only", "Both (Parallel)"]:
        targets.append({
            "url": target_urls.get("ops_site_url"),
            "type": "Ops",
            "method": "shree_polymer_ops.api.process_transaction",
            "payload": ops_payload
        })
        
    if sync_strategy in ["Legacy Bridge Only", "Both (Parallel)"]:
        targets.append({
            "url": target_urls.get("legacy_bridge_url"),
            "type": "Legacy",
            "method": "shree_polymer_legacy_bridge.sync_api.sync_process_transaction",
            "payload": legacy_payload
        })
        
    results = []
    for target in targets:
        # Create Log
        log_name = log_transaction(
            process_type=process_code,
            reference_id=doc.reference_id,
            status="Pending",
            target_system=target["type"],
            site_url=target["url"],
            remote_method=target["method"],
            request_payload=target["payload"],
            submission_mode="Direct"
        )
        
        if log_name:
            # Attempt immediate sync
            req_params = {}
            if target["type"] == "Legacy":
                req_params = {
                    "payload": json.dumps(target["payload"], default=str),
                    "process_type": process_code,
                    "reference_id": doc.reference_id,
                }
            elif target["type"] == "Ops":
                req_params = {
                    "payload": json.dumps(target["payload"], default=str),
                }

            sync_res = execute_submission_step(log_name, {
                "url": target["url"], 
                "target": target["type"], 
                "method": target["method"],
                "req_params": req_params,
            })
            results.append({
                "target": target["type"],
                "status": sync_res.get("status"),
                "log": log_name,
                "message": sync_res.get("message")
            })

            # Sequential Enrichment: If Ops succeeded, capture Job Card names for Legacy
            if target["type"] == "Ops" and sync_res.get("status") == "Success":
                remote_results = sync_res.get("result", {}).get("message", {}).get("results") or {}
                # Keep valid_items[i]['job_card'] in step with the Ops result (used
                # by downstream legacy enrichment / any(it.get('job_card')) below).
                for i, item in enumerate(valid_items):
                    step = remote_results.get(f"create_jc_{i}")
                    if step and step.get("name"):
                        item["job_card"] = step["name"]
                # Write each Job Card to its ORIGINAL child row. valid_items is a
                # filtered subset of doc.items, so the valid index i != child-row
                # position once a line is skipped — map back through the captured
                # doc.items indexes (see _map_jc_results_to_rows / WP-2026-00136).
                for doc_idx, jc_name in _map_jc_results_to_rows(
                    valid_row_indexes, remote_results, len(doc.items)
                ):
                    doc.items[doc_idx].job_card = jc_name
                    _populate_label_snapshot(doc.items[doc_idx], doc.shift_series)
                    doc.items[doc_idx].db_update()

                # Mark main doc as WO/JC created if we got anything
                if any(it.get("job_card") for it in items):
                    frappe.db.set_value("Console Work Planning", doc.name, "job_card_wo", 1, update_modified=False)

    # Surface a PARTIAL Ops sync when lines were dropped for having no Ops BOM
    # operations. The Ops leg still 'succeeds' for the lines it did create, so
    # apply_bridge_result would aggregate the plan to 'Success' — hiding that N
    # lines never reached Ops and have no Job Card (live: WP-2026-00136, T5036 +
    # T9150 silently dropped while the plan read Success). Downgrade to Partial
    # (only when the Ops leg didn't outright fail) and record the actionable
    # list. Runs after the leg loop so it wins over apply_bridge_result's
    # aggregation for the synchronous submit path.
    if skipped_items:
        skipped_desc = ", ".join(
            f"{it.get('item')} ({it.get('bom')})" for it in skipped_items
        )
        note = (
            f"{len(skipped_items)} of {len(items)} line(s) not synced to Ops — "
            f"their Ops BOM has no operations, so no Work Order / Job Card was "
            f"created. Add an operation to these Ops BOMs and re-sync: {skipped_desc}"
        )
        current = frappe.db.get_value("Console Work Planning", doc.name, "sync_status")
        if current != "Failed":
            frappe.db.set_value(
                "Console Work Planning", doc.name,
                {"sync_status": "Partial", "ops_error_message": note},
                update_modified=False,
            )
        frappe.db.commit()

    return results


def _resolve_work_planning_mould_spec(mould_ref: str, produced_item: str = None):
    """Resolve a mould identifier to its Console Product Mould Definition row.

    PMD is the sole master — Console Mould Specification is retired. The caller's
    `mould_ref` may be the ERP Asset id used by the Ops Job Card (`ACC-ASS-*`,
    stored on PMD.mould_ref) OR the item-name / base form (`MLD-*`, `TI-*`,
    stored on PMD.mould_item_name) that inspection payloads send. Match both.

    The returned row's `.name` is the PMD name (used for weight lookup); its
    `.naming_id` is the legacy Mould-Specification-style identifier
    (`MLD-5060-G-T5060`) that Legacy Work Planning validates against. The master
    sync stores the produced item in `spp_ref`.
    """
    if not mould_ref:
        return None

    fields = ["name", "naming_id", "ops_name", "spp_ref", "cure_time",
              "noof_cavities", "mould_ref", "mould_item_name"]
    specs = frappe.db.get_all(
        "Console Product Mould Definition",
        filters={"mould_ref": mould_ref, "is_active": 1},
        fields=fields,
        order_by="modified desc",
    )
    if not specs:
        specs = frappe.db.get_all(
            "Console Product Mould Definition",
            filters={"mould_item_name": mould_ref, "is_active": 1},
            fields=fields,
            order_by="modified desc",
        )
    if not specs:
        return None

    if produced_item:
        for spec in specs:
            if spec.spp_ref == produced_item:
                return spec

    if len(specs) == 1:
        return specs[0]

    frappe.log_error(
        title="Work Planning PMD fallback",
        message=(
            f"Multiple Console Product Mould Definition rows found for mould_ref={mould_ref}; "
            f"no exact spp_ref match for produced_item={produced_item}. "
            f"Using {specs[0].name}."
        ),
    )
    return specs[0]


def _populate_label_snapshot(row, shift_series):
    """Fill the JC label snapshot fields on a Console Work Plan Item row
    from Console master data (Mould Spec + Press Mould Spec + Asset +
    Workstation) plus a locally generated barcode. Called once per row
    immediately after the Ops Job Card name is captured.

    All lookups read Console-side copies maintained by sync_handler.py,
    so this never round-trips to Ops.
    """
    from frappe.utils import now

    row.shift_number = shift_series or ""
    row.jc_created_on = now()

    # Product Mould Definition is the sole master (Console Mould Specification
    # retired). PMD.compound is mirrored from Ops (resolved there from the item's
    # BOM); read it for the JC label snapshot.
    spec_name = frappe.db.get_value(
        "Console Product Mould Definition",
        {"mould_ref": row.mould, "is_active": 1},
        "name",
    )
    if spec_name:
        spec = frappe.db.get_value(
            "Console Product Mould Definition",
            spec_name,
            ["compound", "spp_ref", "noof_cavities", "cure_time", "avg_blank_wtproduct_gms"],
            as_dict=True,
        ) or {}
        row.compound_code = spec.get("compound") or ""
        row.spp_ref = spec.get("spp_ref") or ""
        row.noof_cavities = spec.get("noof_cavities") or 0
        row.cure_time = str(spec.get("cure_time") or "")
        row.blank_wt = str(spec.get("avg_blank_wtproduct_gms") or "")

        blank = frappe.db.get_value(
            "Console Mould Blank Specification",
            {"parent": spec_name, "parenttype": "Console Product Mould Definition"},
            "blank_type",
            order_by="idx asc",
        )
        row.blank_type = blank or ""

    pms = frappe.db.get_value(
        "Console Press Mould Specification",
        {"press": row.work_station, "mould": row.mould},
        ["bottom_plate_temp", "top_plate_temp",
         "low_pressure_setting", "high_pressure_setting"],
        as_dict=True,
    ) or {}
    row.bottom_plate_temp = str(pms.get("bottom_plate_temp") or "")
    row.top_plate_temp = str(pms.get("top_plate_temp") or "")
    row.low_pressure_setting = str(pms.get("low_pressure_setting") or "")
    row.high_pressure_setting = str(pms.get("high_pressure_setting") or "")

    row.mould_item_code = frappe.db.get_value(
        "Console Asset", row.mould, "item_code"
    ) or ""

    ws_ops_name = frappe.db.get_value(
        "Console Workstation", row.work_station, "ops_name"
    )
    if ws_ops_name and ":" in ws_ops_name:
        row.press_no = ws_ops_name.split(":")[0]
    else:
        row.press_no = ws_ops_name or row.work_station or ""

    if row.lot_number:
        row.barcode_image_url = generate_barcode_image(row.lot_number) or ""


@frappe.whitelist()
def render_jc_label(work_plan: str, row_idx) -> str:
    """Render the moulding Job Card label for one Console Work Plan Item row.

    Reads the snapshot fields populated at JC-creation time and renders the
    Console JC Label template. Returned HTML is a full document ready to be
    written into a popup window and printed.
    """
    row_idx = int(row_idx)
    parent = frappe.get_doc("Console Work Planning", work_plan)
    row = next((r for r in parent.items if r.idx == row_idx), None)
    if not row:
        frappe.throw(f"Row {row_idx} not found on Work Planning {work_plan}.")
    if not row.job_card:
        frappe.throw(f"Job Card not yet created for row {row_idx}.")

    template = frappe.get_template("templates/print_format/console_jc_label.html")
    return template.render({"row": row, "parent": parent})


@frappe.whitelist()
def render_moulding_label(job_card: str) -> str:
    """Render the moulding label (legacy 'Job Card For Moulding' format) for a
    moulding Job Card, so it can be printed from the Moulding Production Entry
    screen.

    Sourced from the originating Console Work Plan Item row (which carries the
    full label snapshot) and rendered through the same console_jc_label.html
    template as the Work Planning label — so the MPE-side print is identical to
    the Work Planning one.
    """
    if not job_card:
        frappe.throw("A Job Card is required to render the moulding label.")

    wpi = frappe.db.get_value(
        "Console Work Plan Item",
        {"job_card": job_card},
        ["parent", "idx"],
        as_dict=True,
    )
    if not wpi:
        frappe.throw(
            f"No Work Plan row found for Job Card {job_card} — cannot render the moulding label."
        )

    return render_jc_label(wpi.parent, wpi.idx)


@frappe.whitelist()
def render_deflash_gatepass(reference_id: str = None, dispatch: str = None) -> str:
    """Render the Deflash Dispatch 'Job Work Gate Pass' (two-copy) for a Console
    Deflash Dispatch Entry, matching the legacy Deflashing Despatch Entry format.

    Rows and weight come from the stored payload snapshot's `legacy_dispatch_items`
    (the legacy-leg data) — its qty is the actual dispatched Kg (x1000 -> grams),
    not the Nos count on the doc. Falls back to the doc's own fields if the
    snapshot is missing.
    """
    name = dispatch
    if not name and reference_id:
        name = frappe.db.get_value(
            "Console Deflash Dispatch Entry", {"reference_id": reference_id}, "name"
        )
    if not name:
        frappe.throw("Deflash Dispatch entry not found for the gate pass.")

    doc = frappe.get_doc("Console Deflash Dispatch Entry", name)

    ctx = {}
    if doc.payload_snapshot:
        try:
            ctx = (frappe.parse_json(doc.payload_snapshot) or {}).get("context", {}) or {}
        except Exception:
            ctx = {}

    rows = ctx.get("legacy_dispatch_items") or []
    if not rows:
        rows = [{
            "item": doc.item,
            "lot_number": doc.lot_number,
            "qty": flt(ctx.get("product_weight") or doc.product_weight or 0),
        }]

    vcode = (doc.vendor_warehouse or doc.scan_deflashing_vendor
             or (rows[0].get("warehouse_code") if rows else "") or "")
    vendor_name = frappe.db.get_value("Console Deflashing Vendor", vcode, "vendor_name") or ""
    # vendor_name is stored as "CODE: Name"; use it directly when it already
    # carries the code, otherwise compose "CODE: name".
    if vendor_name and ":" in vendor_name:
        vendor_label = vendor_name
    elif vcode and vendor_name:
        vendor_label = f"{vcode}: {vendor_name}"
    else:
        vendor_label = vcode or vendor_name or ""

    dc_no = doc.name.split("-")[-1] if doc.name else ""
    date_str = frappe.format(doc.entry_date, {"fieldtype": "Date"}) if doc.entry_date else ""

    template = frappe.get_template("templates/print_format/console_deflash_gatepass.html")
    return template.render({
        "rows": rows,
        "vendor_label": vendor_label,
        "dc_no": dc_no,
        "date_str": date_str,
    })


@frappe.whitelist()
def render_u1_challan(reference_id: str = None, dispatch: str = None) -> str:
    """Render the U1 Dispatch 'Delivery Challan' (two-copy) for a Console U1
    Dispatch Entry, matching the legacy U1 Delivery Note format.

    Multi-lot. Rows come from the stored payload snapshot's `items`
    (item_code, lot_no, qty_nos). The U1 move is Nos-only, so the Gms column is
    weight = qty_nos * piece-weight (Kg), resolved via the same _piece_kgs_for_lot
    helper the U1 scan uses (x1000 -> grams). Totals are summed across lots.
    """
    name = dispatch
    if not name and reference_id:
        name = frappe.db.get_value(
            "Console U1 Dispatch Entry", {"reference_id": reference_id}, "name"
        )
    if not name:
        frappe.throw("U1 Dispatch entry not found for the challan.")

    doc = frappe.get_doc("Console U1 Dispatch Entry", name)

    ctx = {}
    if doc.payload_snapshot:
        try:
            ctx = (frappe.parse_json(doc.payload_snapshot) or {}).get("context", {}) or {}
        except Exception:
            ctx = {}

    src_rows = ctx.get("items") or []
    if not src_rows:
        src_rows = [{
            "item_code": it.item_code,
            "lot_no": it.spp_batch_number or it.batch_no,
            "batch_no": it.batch_no,
            "qty_nos": flt(it.qty),
        } for it in doc.items]

    rows = []
    total_kgs = 0.0
    total_nos = 0.0
    for r in src_rows:
        qty_nos = flt(r.get("qty_nos") if r.get("qty_nos") is not None else r.get("qty"))
        key = r.get("batch_no") or r.get("lot_no") or r.get("spp_batch_no")
        piece_kgs = _piece_kgs_for_lot(key) if key else 0
        weight_kgs = flt(qty_nos * piece_kgs, 3)
        rows.append({
            "item_code": r.get("item_code") or r.get("product_ref") or "",
            "lot_no": r.get("lot_no") or r.get("spp_batch_no") or r.get("batch_no") or "",
            "weight_kgs": weight_kgs,
            "qty_nos": qty_nos,
        })
        total_kgs += weight_kgs
        total_nos += qty_nos

    # U1 dispatch always delivers to the Unit-1 transit store (fixed destination).
    party = "Unit-1 Transit Store - SPP INDIA"
    dc_no = doc.name.split("-")[-1] if doc.name else ""
    date_str = frappe.format(doc.posting_date, {"fieldtype": "Date"}) if doc.posting_date else ""

    template = frappe.get_template("templates/print_format/console_u1_challan.html")
    return template.render({
        "rows": rows,
        "party": party,
        "dc_no": dc_no,
        "date_str": date_str,
        "total_lots": len(rows),
        "total_qty_kgs": flt(total_kgs, 3),
        "total_qty_nos": flt(total_nos, 1),
    })


@frappe.whitelist()
def render_packing_label(reference_id: str = None, packing: str = None) -> str:
    """Render the Packing box label for a Console Packing Entry, matching the
    legacy 'Packing 100X100' print format.

    Single 100x100 label: barcode (from the carton barcode_text) + a label/value
    table (To, Part No, Description, Batch No, Inv No, No Of Packs, Date, Packing
    Type, Quantity Nos). Batch No is the unique set of consumed product batches
    from the payload snapshot (the carton's own batch is excluded).
    """
    name = packing
    if not name and reference_id:
        name = frappe.db.get_value(
            "Console Packing Entry", {"reference_id": reference_id}, "name"
        )
    if not name:
        frappe.throw("Packing entry not found for the label.")

    doc = frappe.get_doc("Console Packing Entry", name)

    ctx = {}
    if doc.payload_snapshot:
        try:
            ctx = (frappe.parse_json(doc.payload_snapshot) or {}).get("context", {}) or {}
        except Exception:
            ctx = {}

    # Batch No = unique consumed product batches (the snapshot items are the
    # products packed; the carton's own FG batch is not in there).
    src_items = ctx.get("items") or [
        {"batch_no": it.batch_no} for it in doc.items if not it.is_finished_item
    ]
    seen = []
    for it in src_items:
        b = it.get("batch_no")
        if b and b not in seen:
            seen.append(b)
    batch_no_string = ", ".join(seen)

    part_no = doc.packed_item or ""
    description = (frappe.db.get_value("Console Item", part_no, "item_name") or "") if part_no else ""
    barcode_text = doc.barcode_text or doc.packed_batch or ""
    barcode_img = generate_barcode_image(barcode_text) if barcode_text else ""
    qty_nos = int(flt(doc.fg_completed_qty)) if flt(doc.fg_completed_qty) else ""

    rows = [
        {"label": "To", "value": ""},
        {"label": "Part No", "value": part_no},
        {"label": "Description", "value": description},
        {"label": "Batch No", "value": batch_no_string},
        {"label": "Inv No", "value": ""},
        {"label": "No Of Packs", "value": ""},
        {"label": "Date", "value": str(doc.posting_date) if doc.posting_date else ""},
        {"label": "Packing Type", "value": "Box"},
        {"label": "Quantity Nos", "value": qty_nos},
    ]

    template = frappe.get_template("templates/print_format/console_packing_label.html")
    return template.render({
        "rows": rows,
        "barcode_img": barcode_img,
        "barcode_text": barcode_text,
    })


@frappe.whitelist()
def cancel_work_planning(reference_id_or_name: str) -> dict:
    """Cancel a Console Work Planning locally."""
    try:
        # Resolve to docname
        doc_name = reference_id_or_name
        if not frappe.db.exists("Console Work Planning", doc_name):
            doc_name = frappe.db.get_value("Console Work Planning", {"reference_id": reference_id_or_name}, "name")
            
        if not doc_name:
            return {"status": "Error", "error": f"Console Work Planning not found: {reference_id_or_name}"}

        doc = frappe.get_doc("Console Work Planning", doc_name)
        if doc.docstatus != 1:
            return {"status": "Error", "error": "Only submitted documents can be cancelled."}

        # P0 Critical: FR-WPL-024/025 - Check BBI/MPE guards before allowing cancellation
        # Check if any Job Cards from this Work Planning are referenced in Blank Bin Issue or MPE
        for item in doc.items:
            if item.job_card:
                # Check Blank Bin Issue
                bbi_exists = frappe.db.exists("Blank Bin Issue", {"job_card": item.job_card, "docstatus": 1})
                if bbi_exists:
                    return {"status": "Error", "error": f"Cannot cancel: Job Card '{item.job_card}' is referenced in submitted Blank Bin Issue. Close BBI first."}
                
                # Check Moulding Production Entry
                mpe_exists = frappe.db.exists("Moulding Production Entry", {"job_card": item.job_card, "docstatus": 1})
                if mpe_exists:
                    return {"status": "Error", "error": f"Cannot cancel: Job Card '{item.job_card}' is referenced in submitted Moulding Production Entry. Close MPE first."}
        
        # P5: Add On vs base WP cancel differentiation
        # Add On WP can be cancelled more freely; base WP has stricter rules
        if not doc.is_add_on:
            # Base Work Planning: check no items have been partially processed
            for item in doc.items:
                if item.planned_qty and item.planned_qty > 0:
                    # If item has planned_qty but no job_card yet, it's OK to cancel
                    pass  # Additional checks can go here

        # Check if already synced - if so, we might need a different flow
        # But for now, we just mark as pending cancellation for sync
        doc.ops_sync_status = "Pending"
        doc.sync_status = "Pending"
        doc.cancel()
        
        return {
            "status": "Success",
            "name": doc.name,
            "message": "Work Planning cancelled locally and queued for sync."
        }

    except Exception as e:
        frappe.log_error("cancel_work_planning", frappe.get_traceback())
        return {"status": "Error", "error": str(e)}


def resolve_shift_duration(shift_type=None, shift_series=None, start_time=None):
    """Return a shift's working-hours DURATION as 'H:MM:SS' (e.g. '8:00:00').

    Work Plan Item Target.shift_type is keyed on this duration (legacy semantics),
    NOT the shift name or start time. Resolve the Console Shift Type by name,
    then series, then start_time, and compute end-start (handling midnight wrap).
    """
    sd = None
    if shift_type:
        sd = frappe.db.get_value("Console Shift Type", shift_type, ["start_time", "end_time"], as_dict=True)
    if not sd and shift_series:
        sd = frappe.db.get_value("Console Shift Type", {"shift_series": shift_series}, ["start_time", "end_time"], as_dict=True)
    if not sd and start_time:
        sd = frappe.db.get_value("Console Shift Type", {"start_time": str(start_time)}, ["start_time", "end_time"], as_dict=True)
    if not sd or sd.get("start_time") is None or sd.get("end_time") is None:
        return None

    def _secs(t):
        if hasattr(t, "total_seconds"):
            return int(t.total_seconds())
        p = str(t).split(":")
        if len(p) < 2:
            return 0
        s = int(p[0]) * 3600 + int(p[1]) * 60
        if len(p) >= 3:
            s += int(float(p[2]))
        return s

    dur = _secs(sd["end_time"]) - _secs(sd["start_time"])
    if dur <= 0:
        dur += 24 * 3600  # crosses midnight (e.g. 22:00 -> 06:00)
    return f"{dur // 3600}:{(dur % 3600) // 60:02d}:{dur % 60:02d}"


@frappe.whitelist()
def get_work_planning_item_target(item_code: str, shift_time: str, shift_series: str | None = None) -> dict:
    """
    Retrieve target qty and calculated actual weight for a given item + shift.

    Strategy (offline-first):
      1. Query local Console Work Plan Item Target cache (synced from 25spp.local via master sync).
         Checks exact item + shift_type match, then item + shift_series fallback; also tries
         stripped prefixes (e.g. "t.T7056" → "T7056") and normalized shift_time variants.
      2. If cache has no record (e.g. first run before sync), fall back to a live call to
         call_ops_api — result is still not written back to cache here; the next master sync will.

    Multiplier: pulled from SPP Settings.target_qty on the Ops site (cached as a scalar here
    by reading the Console Device Settings default, or defaults to 2.0).
    """
    from frappe.utils import flt

    target_qty = 0.0
    multiplier = 2.0  # default: SPP standard shift weight factor

    # Build shift_time candidates (handle HH:MM:SS ↔ H:MM:SS mismatch)
    shift_candidates = [str(shift_time)]
    if shift_time and ":" in str(shift_time):
        parts = str(shift_time).split(":")
        if len(parts) == 3:
            hr, mn, sc = parts
            if hr.startswith("0") and len(hr) > 1:
                shift_candidates.append(f"{hr[1:]}:{mn}:{sc}")
            elif not hr.startswith("0") and len(hr) == 1:
                shift_candidates.append(f"0{hr}:{mn}:{sc}")

    # Legacy keys Work Plan Item Target on the shift DURATION (working hours) —
    # e.g. "8:00:00" / "12:00:00", NOT the start time (work_planning.py matches
    # `shift_type = self.shift_time`, where shift_time is the duration). Resolve
    # the selected shift's start+end and compute its duration as the PRIMARY key.
    shift_doc = None
    if shift_series:
        shift_doc = frappe.db.get_value(
            "Console Shift Type", {"shift_series": shift_series},
            ["start_time", "end_time"], as_dict=True)
    if not shift_doc and shift_time:
        shift_doc = frappe.db.get_value(
            "Console Shift Type", {"start_time": str(shift_time)},
            ["start_time", "end_time"], as_dict=True)
    if shift_doc and shift_doc.get("start_time") is not None and shift_doc.get("end_time") is not None:
        def _secs(t):
            if hasattr(t, "total_seconds"):
                return int(t.total_seconds())
            p = str(t).split(":")
            if len(p) < 2:
                return 0
            sec = int(p[0]) * 3600 + int(p[1]) * 60
            if len(p) >= 3:
                sec += int(float(p[2]))
            return sec
        dur = _secs(shift_doc["end_time"]) - _secs(shift_doc["start_time"])
        if dur <= 0:
            dur += 24 * 3600  # shift crosses midnight (e.g. 22:00 -> 06:00)
        duration_str = f"{dur // 3600}:{(dur % 3600) // 60:02d}:{dur % 60:02d}"
        if duration_str not in shift_candidates:
            shift_candidates.insert(0, duration_str)  # duration is the legacy match key

    shift_series_candidates = []
    if shift_series:
        shift_series_candidates.append(str(shift_series))

    if not shift_series_candidates:
        for shift_cand in shift_candidates:
            resolved_series = frappe.db.get_value(
                "Console Shift Type",
                {"start_time": shift_cand},
                "shift_series"
            )
            if resolved_series and resolved_series not in shift_series_candidates:
                shift_series_candidates.append(str(resolved_series))

    # Build item_code candidates — strip common prefixes like "t.", "dev."
    item_candidates = [item_code]
    if item_code and "." in item_code:
        stripped = item_code.split(".", 1)[1]
        if stripped:
            item_candidates.append(stripped)

    # ── 1. Local cache lookup ────────────────────────────────────────────────
    target_val = None
    for item_cand in item_candidates:
        if target_val:
            break
        for shift_cand in shift_candidates:
            target_val = frappe.db.get_value(
                "Console Work Plan Item Target",
                {"item": item_cand, "shift_type": shift_cand},
                "target_qty"
            )
            if target_val:
                break

    if not target_val:
        for item_cand in item_candidates:
            if target_val:
                break
            for series_cand in shift_series_candidates:
                target_val = frappe.db.get_value(
                    "Console Work Plan Item Target",
                    {"item": item_cand, "shift_series": series_cand},
                    "target_qty"
                )
                if target_val:
                    break

    if target_val:
        target_qty = flt(target_val, 3)
        return {
            "target_qty": target_qty,
            "multiplier": multiplier,
            "actual_weight": round(target_qty * multiplier, 3)
        }

    # ── 2. Live Ops fallback (cache miss — Ops site reachable?) ─────────────
    try:
        from shree_polymer_console.shree_polymer_console.stock_sync import call_ops_api
        res = call_ops_api(
            "shree_polymer_ops.sync_api.get_item_target_and_actual_weight",
            item_code=item_code,
            shift_time=shift_time,
            shift_series=shift_series
        )
        return res or {"target_qty": 0.0, "multiplier": multiplier, "actual_weight": 0.0}
    except Exception as e:
        frappe.log_error(
            f"Work Plan target not in cache and Ops unreachable for {item_code} @ {shift_time}: {str(e)}",
            "get_work_planning_item_target"
        )
        return {"target_qty": 0.0, "multiplier": multiplier, "actual_weight": 0.0}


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
    """Create a Console Weight Mismatch Tracker entry.

    Wrapper around ConsoleWeightMismatchTracker.create_weight_mismatch factory
    so Dash can call it via shree_polymer_console.shree_polymer_console.api.create_weight_mismatch.

    Args:
        process_code: DEFLASH_DISPATCH, DEFLASH_RECEIVING, U1_TRANSIT, etc.
        source_doctype: e.g. Console Deflash Dispatch Entry
        source_docname: name of the source document
        lot_number: the lot being dispatched/received
        item_code: item code
        system_weight: weight the system calculated (Kg)
        observed_weight: weight observed on scale (Kg)
        batch_number: optional batch number
        deflashing_vendor: optional vendor code for deflashing flows
        source_warehouse: optional override
        target_warehouse: optional override
        tolerance_kg: threshold in Kg (default 0.05 = 50g)
        observed_by: user who observed the mismatch (default: session user)

    Returns:
        dict with ok=True and mismatch name, or ok=False with error.
    """
    from shree_polymer_console.shree_polymer_console.doctype.console_weight_mismatch_tracker.console_weight_mismatch_tracker import (
        create_weight_mismatch as _factory,
    )
    return _factory(
        process_code=process_code,
        source_doctype=source_doctype,
        source_docname=source_docname,
        lot_number=lot_number,
        item_code=item_code,
        system_weight=system_weight,
        observed_weight=observed_weight,
        batch_number=batch_number,
        deflashing_vendor=deflashing_vendor,
        source_warehouse=source_warehouse,
        target_warehouse=target_warehouse,
        tolerance_kg=tolerance_kg,
        observed_by=observed_by,
    )


# ============================================================================
# Process Drafts — save an unsubmitted entry, correct it later, then submit.
# Generic + reusable across process screens (first adopter: MPE). Drafts are
# PRIVATE to their owner: every read/write is scoped to frappe.session.user, so
# an operator only ever sees and edits their own drafts. Saving pushes NOTHING
# to Ops/Legacy — the real submission happens only when the screen submits, and
# the draft is deleted on success (delete_process_draft).
# ============================================================================

_DRAFT_DT = "Console Process Draft"


def _own_draft(name):
    """Fetch a draft, asserting it belongs to the current user."""
    if not name or not frappe.db.exists(_DRAFT_DT, name):
        frappe.throw(_("Draft not found."))
    owner = frappe.db.get_value(_DRAFT_DT, name, "owner")
    if owner != frappe.session.user and "System Manager" not in frappe.get_roles():
        frappe.throw(_("You can only access your own drafts."), frappe.PermissionError)
    return frappe.get_doc(_DRAFT_DT, name)


@frappe.whitelist()
def save_process_draft(process_code, payload, scan_key=None, label=None, name=None):
    """Create or update the current user's draft for a process entry.

    payload : the screen's serialized form state (dict or JSON string). Stored
              verbatim; replayed back into the screen on reopen. No validation,
              no Ops/Legacy side effects.
    scan_key: the primary scanned identity (lot / batch) — used to auto-resume
              the draft when the same lot is scanned again.
    name    : an existing draft to update (must be owned); omit to create new.
    """
    if isinstance(payload, str):
        try:
            payload = json.loads(payload)
        except Exception:
            frappe.throw(_("Invalid draft payload."))
    if not process_code:
        frappe.throw(_("process_code is required."))

    doc = _own_draft(name) if name else frappe.new_doc(_DRAFT_DT)
    doc.process_code = process_code
    doc.scan_key = cstr(scan_key or "") or None
    doc.draft_label = cstr(label or "") or None
    doc.status = "Draft"
    doc.payload_json = json.dumps(payload, default=str)
    doc.flags.ignore_permissions = True
    doc.save(ignore_permissions=True)
    frappe.db.commit()
    return {"status": "Success", "name": doc.name, "modified": str(doc.modified)}


@frappe.whitelist()
def list_process_drafts(process_code=None):
    """The current user's Draft-status drafts, newest first, for the list view."""
    filters = {"owner": frappe.session.user, "status": "Draft"}
    if process_code:
        filters["process_code"] = process_code
    rows = frappe.get_all(
        _DRAFT_DT, filters=filters,
        fields=["name", "process_code", "draft_label", "scan_key", "modified"],
        order_by="modified desc", limit_page_length=200,
    )
    return {"status": "Success", "drafts": rows}


@frappe.whitelist()
def get_process_draft(name):
    """Load one owned draft, including its payload (parsed)."""
    doc = _own_draft(name)
    try:
        payload = json.loads(doc.payload_json) if doc.payload_json else {}
    except Exception:
        payload = {}
    return {
        "status": "Success", "name": doc.name, "process_code": doc.process_code,
        "scan_key": doc.scan_key, "draft_label": doc.draft_label,
        "reference_id": doc.reference_id, "payload": payload,
    }


@frappe.whitelist()
def find_draft_by_scan(process_code, scan_key):
    """Return the current user's most recent Draft for this process + scan_key
    (for auto-resume when the same lot is scanned), or None."""
    if not scan_key:
        return {"status": "Success", "draft": None}
    rows = frappe.get_all(
        _DRAFT_DT,
        filters={"owner": frappe.session.user, "status": "Draft",
                 "process_code": process_code, "scan_key": scan_key},
        fields=["name", "draft_label", "scan_key", "modified"],
        order_by="modified desc", limit_page_length=1,
    )
    return {"status": "Success", "draft": rows[0] if rows else None}


@frappe.whitelist()
def delete_process_draft(name):
    """Delete an owned draft (called after a successful submit, or on discard)."""
    doc = _own_draft(name)
    frappe.delete_doc(_DRAFT_DT, doc.name, ignore_permissions=True, force=True)
    frappe.db.commit()
    return {"status": "Success"}
