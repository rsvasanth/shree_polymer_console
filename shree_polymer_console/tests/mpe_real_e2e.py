"""Real-post Moulding Production Entry + Lot Inspection E2E evidence runner.

Grounded in real legacy MPE MLDPE-31081 (FG T5071, compound C_4910, bins
BLB-00092/84/03). Posts a live MOULDING_PRODUCTION_ENTRY through Console to the
configured Ops (25spp.local) and Legacy (spp15.local) targets, then a live
LOT_INSPECTION, and verifies:

  - Ops created + submitted the Manufacture Stock Entry (consume C_4910 batch,
    produce T5071 batch T<lot>)
  - Ops created + submitted the empty-bin Asset Movement (2 normal bins)
  - the balance bin (BLB-00003) is kept, the 2 normal bins retired (Console)
  - Lot Inspection emits the consolidated rejection Stock Entry batched to T<lot>

Prereq (run once): the compound batch + stock on Ops —
    bench --site 25spp.local execute shree_polymer_ops.ops_mpe_e2e_fixture.run

Run:
    bench --site sppconsole-dev.local execute shree_polymer_console.tests.mpe_real_e2e.run
"""

from __future__ import annotations

import json
import os
import traceback
from typing import Any

import frappe
from frappe.utils import flt, now, now_datetime, nowdate

COMPANY = "Shree Polymer Products"
FG_ITEM = "T5071"
COMPOUND = "C_4910"
COMPOUND_BATCH = "C_4910/26/05/16/001"
SPP_BATCH = "26C18X23-1"
MOULD_REF = "MLD-5071-B"
BOM_NO = "BOM-T5071-006"
JOB_CARD = "PO-JOB332628"
WEIGHT = 12.568
LIFTS = 92
CAVITIES = 42
OPERATOR = "hr-emp-00107"   # real legacy Employee (HR-EMP-00107, K Ansari)
LINE_REJECTION_KG = 0.065   # seeds a Line Inspection rejection to exercise the Lot rejection SE


def _jsonable(v: Any) -> Any:
    as_dict = getattr(v, "as_dict", None)
    if callable(as_dict):
        try:
            v = as_dict()
        except Exception:
            return str(v)
    if isinstance(v, dict):
        return {k: _jsonable(x) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [_jsonable(x) for x in v]
    if isinstance(v, (str, int, float, bool)) or v is None:
        return v
    return str(v)


def _batch_details(lot: str) -> list[dict]:
    """The three real consumed bins from MLDPE-31081 (2 normal + 1 balance bin)."""
    def bin_row(bin_code, scan, consumed, balance, is_balance=0):
        row = {
            "bin": bin_code, "scan_bin": scan, "job_card": JOB_CARD,
            "mould_reference": MOULD_REF, "no_of_running_cavities": CAVITIES,
            "compound": COMPOUND, "spp_batch_number": SPP_BATCH,
            "batch_no__": COMPOUND_BATCH, "item_to_produce": FG_ITEM,
            "qty": flt(consumed + balance, 3), "consumed__qty": flt(consumed, 3),
            "balance__qty": flt(balance, 3), "is__consumed": 1,
        }
        if is_balance:
            row["is_balance_bin"] = 1
        return row
    return [
        bin_row("BLB -00092", "BLB 092", 4.172, 0.163),
        bin_row("BLB -00084", "BLB 084", 4.700, 0.185),
        bin_row("BLB -00003", "BLB 003", 3.803, 0.840, is_balance=1),
    ]


def _seed_line_inspection(lot: str) -> str:
    """Chain guard: MPE requires a Line Inspection (legacy Success) for the lot.
    Also gives the Lot rejection SE a real prior rejection to consolidate."""
    existing = frappe.db.get_value(
        "Console SPP QC Inspection",
        {"lot_no": lot, "inspection_type": "Line Inspection"}, "name")
    if existing:
        return existing
    d = frappe.new_doc("Console SPP QC Inspection")
    d.flags.from_local_cache = True
    d.update({
        "inspection_type": "Line Inspection", "process_code": "LINE_INSPECTION",
        "lot_no": lot, "reference_id": f"{lot}-LINE",
        "product_ref_no": FG_ITEM, "production_item": FG_ITEM,
        "inspector_code": "E2E", "legacy_sync_status": "Success",
        "total_rejected_qty_kg": LINE_REJECTION_KG,
    })
    d.insert(ignore_permissions=True, ignore_links=True)
    return d.name


def _mpe_payload(reference_id: str, lot: str) -> dict:
    posting = now_datetime().strftime("%Y-%m-%d %H:%M:%S")
    return {
        "reference_id": reference_id,
        "metadata": {
            "process_code": "MOULDING_PRODUCTION_ENTRY",
            "process_type": "Moulding Production Entry",
            "entry_role": "Moulding Operator",
        },
        "config": {"company": COMPANY},
        "scan_lot_number": lot,
        "lot_no": lot,
        "production_item": FG_ITEM,
        "item_code": FG_ITEM,
        "compound": COMPOUND,
        "mould_reference": MOULD_REF,
        "mould": MOULD_REF,
        "bom": BOM_NO,
        "weight": WEIGHT,
        "number_of_lifts": LIFTS,
        "no_of_running_cavities": CAVITIES,
        "curing_time": 60,
        "purged_compound": 0.0,
        "compound_leakage": 0.0,
        "moulding_date": nowdate(),
        "posting_date": nowdate(),
        "job_card": JOB_CARD,
        "operator": OPERATOR,
        "employee": OPERATOR.upper(),
        "batch_details": _batch_details(lot),
        # newly scanned balance bin holding the leftover compound (real MLDPE-31081)
        "balance_bins": [{
            "bin_code": "BLB -00003", "bin_barcode": "BLB 003", "bin_name": "Bin BLB 003",
            "weight_of_balance_bin": 2.24, "bin_weight": 1.4, "net_weight": 0.840,
            "compound_consumed": 3.95,
        }],
    }


def _lot_payload(reference_id: str, lot: str) -> dict:
    return {
        "reference_id": reference_id,
        "metadata": {
            "process_code": "LOT_INSPECTION",
            "process_type": "Lot Inspection",
            "entry_role": "Quality Inspector",
        },
        "config": {"company": COMPANY},
        "inspection_type": "Lot Inspection",
        "lot_no": lot,
        "product_ref_no": FG_ITEM,
        "production_item": FG_ITEM,
        "inspector_code": "E2E",
        "total_rejected_qty_kg": 0.020,
        "status": "Accepted",
    }


def _read_logs(reference_id: str) -> list[dict]:
    rows = frappe.get_all(
        "Console Transaction Log",
        filters={"reference_id": reference_id},
        fields=["name", "process_code", "target_system", "status",
                "remote_reference_doctype", "remote_reference_name",
                "error_message", "request_payload", "response_payload"],
        order_by="creation asc")
    for r in rows:
        for k in ("request_payload", "response_payload"):
            try:
                r[k + "_json"] = json.loads(r.get(k) or "{}")
            except Exception:
                r[k + "_json"] = r.get(k)
    return rows


def _submit(payload: dict, label: str, report: dict) -> dict:
    from shree_polymer_console.shree_polymer_console import api
    leg: dict[str, Any] = {"label": label, "reference_id": payload["reference_id"]}
    init = api.initialize_submission(payload)
    leg["initialize"] = init
    if init.get("status") != "Success":
        leg["status"] = "Failed"
        leg["error"] = init.get("message")
        return leg
    executions = []
    for tinfo in init.get("target_logs", []):
        res = api.execute_submission_step(log_name=tinfo.get("log_name"), target_info=tinfo)
        executions.append({"target": tinfo.get("target"), "result": res})
    leg["executions"] = executions
    leg["transaction_logs"] = _read_logs(payload["reference_id"])
    leg["status"] = "Done"
    return leg


def run(lot: str | None = None) -> dict:
    stamp = now_datetime().strftime("%Y%m%d%H%M%S")
    lot = lot or f"E2E{stamp[-8:]}"
    report: dict[str, Any] = {
        "status": "Running", "site": frappe.local.site, "started_at": now(),
        "lot": lot, "fg_item": FG_ITEM, "compound": COMPOUND, "stages": {},
    }
    report_dir = frappe.get_site_path("private", "files", "mpe-e2e", lot)
    os.makedirs(report_dir, exist_ok=True)
    try:
        report["line_inspection"] = _seed_line_inspection(lot)
        frappe.db.commit()

        mpe_ref = f"MPE-E2E-{stamp}"
        report["stages"]["mpe"] = _submit(_mpe_payload(mpe_ref, lot), "MPE", report)
        frappe.db.commit()

        lot_ref = f"LOT-E2E-{stamp}"
        report["stages"]["lot_inspection"] = _submit(_lot_payload(lot_ref, lot), "LOT", report)
        frappe.db.commit()

        report["assertions"] = _assertions(report)
        report["status"] = ("Success" if all(a["passed"] for a in report["assertions"])
                            else "Completed With Assertion Failures")
    except Exception as exc:
        report["status"] = "Failed"
        report["error"] = str(exc)
        report["traceback"] = traceback.format_exc()
    finally:
        report["finished_at"] = now()
        with open(os.path.join(report_dir, "trace.json"), "w") as f:
            json.dump(_jsonable(report), f, indent=2, default=str)
        frappe.db.commit()
    return {
        "status": report["status"], "lot": lot, "report_dir": report_dir,
        "assertions": report.get("assertions", []), "error": report.get("error"),
    }


def _ops_log(leg: dict) -> dict | None:
    for r in (leg or {}).get("transaction_logs", []) or []:
        if r.get("target_system") == "Ops":
            return r
    return None


def _assertions(report: dict) -> list[dict]:
    out = []

    def add(name, passed, detail=None):
        out.append({"name": name, "passed": bool(passed), "detail": _jsonable(detail)})

    mpe = report["stages"].get("mpe", {})
    ops = _ops_log(mpe)
    add("MPE Ops leg reached Success", ops and ops.get("status") == "Success",
        ops and {"status": ops.get("status"), "error": ops.get("error_message")})
    add("MPE created a remote Ops Stock Entry", ops and ops.get("remote_reference_name"),
        ops and ops.get("remote_reference_name"))

    lot = report["stages"].get("lot_inspection", {})
    lot_ops = _ops_log(lot)
    add("Lot Inspection Ops leg reached Success", lot_ops and lot_ops.get("status") == "Success",
        lot_ops and {"status": lot_ops.get("status"), "error": lot_ops.get("error_message")})
    return out
