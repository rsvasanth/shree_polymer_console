import json

import frappe
from frappe.utils import flt


def execute():
    rows = frappe.get_all(
        "Console Blank Bin Issue",
        filters={"docstatus": ["!=", 2]},
        fields=["name", "payload_snapshot", "scan_production_lot"],
    )

    for row in rows:
        if row.scan_production_lot or not row.payload_snapshot:
            continue

        try:
            payload = json.loads(row.payload_snapshot)
        except Exception:
            continue

        outer_ctx = payload.get("context") or {}
        ctx = outer_ctx.get("context") if isinstance(outer_ctx.get("context"), dict) else outer_ctx
        if not isinstance(ctx, dict):
            continue

        items = ctx.get("items") or []
        first_item = items[0] if items else {}

        def pick(field, default=None):
            return ctx.get(field) or first_item.get(field) or default

        scan_production_lot = pick("scan_production_lot")
        if not scan_production_lot:
            continue

        doc = frappe.get_doc("Console Blank Bin Issue", row.name)
        doc.scan_production_lot = scan_production_lot
        doc.scan_bin = pick("scan_bin")
        doc.operator_id = pick("operator_id") or (outer_ctx.get("metadata") or {}).get("run_as") or outer_ctx.get("run_as")
        doc.job_card = pick("job_card")
        doc.production_item = pick("production_item")
        doc.qty_to_manufacture = flt(pick("qty_to_manufacture"))
        doc.press = pick("press")
        doc.mould = pick("mould")
        doc.bin = pick("bin")
        doc.asset_name = pick("asset_name")
        doc.bin_weight = flt(pick("bin_weight"))
        doc.compound = pick("compound")
        doc.spp_batch_number = pick("spp_batch_number")
        doc.qty = flt(pick("qty"))

        if not doc.items and items:
            for item in items:
                doc.append("items", {
                    "job_card": item.get("job_card"),
                    "production_item": item.get("production_item"),
                    "qty_to_manufacture": flt(item.get("qty_to_manufacture")),
                    "press": item.get("press"),
                    "mould": item.get("mould"),
                    "bin": item.get("bin"),
                    "asset_name": item.get("asset_name"),
                    "bin_weight": flt(item.get("bin_weight")),
                    "compound": item.get("compound"),
                    "spp_batch_number": item.get("spp_batch_number"),
                    "qty": flt(item.get("qty")),
                })

        doc.flags.ignore_links = True
        doc.flags.ignore_mandatory = True
        doc.save(ignore_permissions=True)
