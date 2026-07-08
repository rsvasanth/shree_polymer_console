"""Real-data Master Batch Mixing E2E evidence runner.

Run:
    bench --site sppconsole-dev.local execute shree_polymer_console.tests.mbm_real_e2e.run

This intentionally posts to the configured Ops and Legacy targets when the
MASTER_BATCH_MIXING template is configured as Both (Parallel). It leaves local
audit records intact and writes JSON/Markdown evidence under private/files.
"""

from __future__ import annotations

import json
import os
import traceback
from typing import Any

import frappe
from frappe.utils import flt, now, now_datetime


PROCESS_CODE = "MASTER_BATCH_MIXING"


def _jsonable(value: Any) -> Any:
    if hasattr(value, "as_dict"):
        value = value.as_dict()
    if isinstance(value, dict):
        return {k: _jsonable(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_jsonable(v) for v in value]
    return value


def _loads(raw: str | None, fallback: Any = None) -> Any:
    if not raw:
        return fallback
    try:
        return json.loads(raw)
    except Exception:
        return raw


def _write_json(path: str, data: Any) -> None:
    with open(path, "w", encoding="utf-8") as f:
        json.dump(_jsonable(data), f, indent=2, default=str)


def _stock_rows(item_code: str | None = None, barcode: str | None = None) -> list[dict]:
    filters = []
    params: dict[str, Any] = {}
    if item_code:
        filters.append("item_code = %(item_code)s")
        params["item_code"] = item_code
    if barcode:
        filters.append("(mix_barcode = %(barcode)s OR spp_batch_no = %(barcode)s OR batch_no = %(barcode)s)")
        params["barcode"] = barcode
    where = " AND ".join(filters) if filters else "1=1"
    return frappe.db.sql(
        f"""
        SELECT item_code, item_name, item_group, warehouse, batch_no, spp_batch_no,
               mix_barcode, actual_qty, reserved_qty, available_qty, projected_qty,
               stock_uom, batch_expiry, batch_manufacturing_date, synced_at, modified
        FROM `tabConsole Stock Cache`
        WHERE {where}
        ORDER BY item_code, warehouse, available_qty DESC
        """,
        params,
        as_dict=True,
    )


def _select_operator(operator_id: str | None) -> dict:
    if operator_id:
        row = frappe.db.sql(
            """
            SELECT ce.employee_id, ce.employee_name, ce.user_id, cu.roles
            FROM `tabConsole Employee` ce
            LEFT JOIN `tabConsole User` cu ON cu.name = ce.user_id
            WHERE ce.is_active = 1 AND ce.employee_id = %(operator_id)s
            LIMIT 1
            """,
            {"operator_id": operator_id},
            as_dict=True,
        )
    else:
        row = frappe.db.sql(
            """
            SELECT ce.employee_id, ce.employee_name, ce.user_id, cu.roles
            FROM `tabConsole Employee` ce
            LEFT JOIN `tabConsole User` cu ON cu.name = ce.user_id
            WHERE ce.is_active = 1
              AND ce.user_id IS NOT NULL
              AND cu.roles LIKE '%%Mixing Operator%%'
            ORDER BY ce.employee_id
            LIMIT 1
            """,
            as_dict=True,
        )
    if not row:
        frappe.throw("No active Console Employee with Mixing Operator role was found")
    return row[0]


def _select_fixture(
    produced_item: str | None,
    scan_barcode: str | None,
    min_available_qty: float,
) -> dict:
    if produced_item and scan_barcode:
        bom = frappe.db.get_value(
            "Console BOM",
            {"item": produced_item, "is_active": 1},
            ["name", "item", "workstation", "operation"],
            as_dict=True,
        )
        if not bom:
            frappe.throw(f"No active Console BOM found for {produced_item}")

        stock = frappe.db.sql(
            """
            SELECT item_code AS required_item, mix_barcode, batch_no, spp_batch_no,
                   warehouse, available_qty, stock_uom
            FROM `tabConsole Stock Cache`
            WHERE (mix_barcode = %(barcode)s OR spp_batch_no = %(barcode)s OR batch_no = %(barcode)s)
              AND available_qty > 0
            ORDER BY available_qty DESC
            LIMIT 1
            """,
            {"barcode": scan_barcode},
            as_dict=True,
        )
        if not stock:
            frappe.throw(f"Barcode {scan_barcode} was not found with positive stock")
        return {**bom, **stock[0]}

    rows = frappe.db.sql(
        """
        SET SQL_BIG_SELECTS=1
        """,
        as_dict=True,
    )
    del rows
    rows = frappe.db.sql(
        """
        SELECT b.item, b.name, b.workstation, b.operation,
               bi.item_code AS required_item, bi.qty AS required_qty, bi.uom,
               sc.mix_barcode, sc.batch_no, sc.spp_batch_no, sc.warehouse,
               sc.available_qty, sc.stock_uom
        FROM `tabConsole BOM` b
        INNER JOIN `tabConsole Item` ci ON ci.name = b.item
        INNER JOIN `tabConsole BOM Item` bi ON bi.parent = b.name
        INNER JOIN `tabConsole Stock Cache` sc
                ON sc.item_code = bi.item_code
               AND sc.available_qty >= %(min_available_qty)s
        WHERE b.is_active = 1
          AND ci.item_group = 'Master Batch'
          AND ci.is_active = 1
          AND (%(produced_item)s IS NULL OR b.item = %(produced_item)s)
          AND (%(scan_barcode)s IS NULL OR sc.mix_barcode = %(scan_barcode)s
               OR sc.spp_batch_no = %(scan_barcode)s OR sc.batch_no = %(scan_barcode)s)
        ORDER BY sc.available_qty ASC, b.modified DESC
        LIMIT 1
        """,
        {
            "produced_item": produced_item,
            "scan_barcode": scan_barcode,
            "min_available_qty": min_available_qty,
        },
        as_dict=True,
    )
    if not rows:
        frappe.throw("No real Master Batch Mixing fixture with positive stock was found")
    return rows[0]


def _get_bom_items(bom_name: str) -> list[dict]:
    return frappe.get_all(
        "Console BOM Item",
        filters={"parent": bom_name},
        fields=["item_code", "item_name", "qty", "uom"],
        order_by="idx asc",
    )


def _build_payload(
    reference_id: str,
    operator: dict,
    fixture: dict,
    bom_items: list[dict],
    produced_qty: float,
    consumption_qty: float,
) -> dict:
    mix_barcode = fixture.get("mix_barcode") or fixture.get("spp_batch_no") or fixture.get("batch_no")
    posting_date = now_datetime().strftime("%Y-%m-%d")
    posting_time = now_datetime().strftime("%H:%M:%S")
    workstation = fixture.get("workstation") or "Two Roll Mixing Mill"
    operation = fixture.get("operation") or "Master Batch Mixing"
    source_warehouse = fixture.get("warehouse") or "Mixing - SPP"
    target_warehouse = "Mixing - SPP"

    return {
        "reference_id": reference_id,
        "metadata": {
            "process_type": "Master Batch Mixing",
            "process_code": PROCESS_CODE,
            "entry_role": "Mixing Operator",
            "produced_item": fixture["item"],
            "item_group": "Master Batch",
        },
        "config": {
            "source_warehouse": source_warehouse,
            "target_warehouse": target_warehouse,
            "wip_warehouse": "Packet - SPP",
            "legacy_source_warehouse": "U3-Store - SPP INDIA",
            "legacy_target_warehouse": "U3-Store - SPP INDIA",
            "legacy_wip_warehouse": "U3-WIP - SPP INDIA",
            "operation": operation,
            "scan_barcode": mix_barcode,
        },
        "work_order_data": {
            "item_to_manufacture": fixture["item"],
            "qty_to_manufacture": produced_qty,
            "bom_no": fixture["name"],
            "planned_start_date": f"{posting_date} {posting_time}",
            "reference_id": reference_id,
            "referenceid": reference_id,
            "duration": 30,
            "workstation": workstation,
            "operation": operation,
        },
        "job_card_data": {
            "employee_code": operator["employee_id"],
            "completed_qty": produced_qty,
            "start_time": f"{posting_date} {posting_time}",
            "end_time": f"{posting_date} {posting_time}",
            "workstation": workstation,
            "operation": operation,
        },
        "stock_entry_data": {
            "posting_date": posting_date,
            "posting_time": posting_time,
            "fg_item": fixture["item"],
            "fg_qty": produced_qty,
            "consumption_items": [
                {
                    "item_code": fixture["required_item"],
                    "qty": consumption_qty,
                    "batch_no": fixture.get("batch_no"),
                    "spp_batch_number": fixture.get("spp_batch_no"),
                    "mix_barcode": mix_barcode,
                    "s_warehouse": source_warehouse,
                    "is_finished_item": 0,
                }
            ],
            "items": [
                {
                    "item_code": fixture["required_item"],
                    "qty": consumption_qty,
                    "batch_no": fixture.get("batch_no"),
                    "spp_batch_number": fixture.get("spp_batch_no"),
                    "mix_barcode": mix_barcode,
                    "s_warehouse": source_warehouse,
                    "is_finished_item": 0,
                    "allow_zero_valuation_rate": 1,
                },
                {
                    "item_code": fixture["item"],
                    "qty": produced_qty,
                    "t_warehouse": target_warehouse,
                    "is_finished_item": 1,
                    "spp_batch_number": mix_barcode,
                    "mix_barcode": mix_barcode,
                    "barcode_attach": mix_barcode,
                    "barcode_text": mix_barcode,
                    "allow_zero_valuation_rate": 1,
                },
            ],
        },
        "mix_barcode": mix_barcode,
        "test_context": {
            "runner": "shree_polymer_console.tests.mbm_real_e2e.run",
            "bom_items": bom_items,
            "consumption_qty": consumption_qty,
        },
    }


def _read_logs(reference_id: str) -> list[dict]:
    rows = frappe.get_all(
        "Console Transaction Log",
        filters={"reference_id": reference_id},
        fields=[
            "name",
            "process_code",
            "reference_id",
            "target_system",
            "status",
            "submission_time",
            "submitted_by",
            "remote_log_name",
            "remote_reference_doctype",
            "remote_reference_name",
            "mix_barcode",
            "fg_item_batch_no",
            "site_url",
            "remote_method",
            "auth_method",
            "error_message",
            "detailed_error",
            "request_payload",
            "response_payload",
        ],
        order_by="creation asc",
    )
    for row in rows:
        row["request_payload_json"] = _loads(row.get("request_payload"), {})
        row["response_payload_json"] = _loads(row.get("response_payload"), {})
    return rows


def _read_parent(reference_id: str) -> dict | None:
    name = frappe.db.get_value("Console Master Batch Mixing", {"reference_id": reference_id}, "name")
    if not name:
        return None
    doc = frappe.get_doc("Console Master Batch Mixing", name)
    data = doc.as_dict()
    data["consumption_items"] = [row.as_dict() for row in doc.consumption_items]
    return data


def _run_gate_checks(payload: dict, fixture: dict, bom_items: list[dict]) -> dict:
    from shree_polymer_console.shree_polymer_console import api

    gates: dict[str, Any] = {}
    barcode = payload["mix_barcode"]

    gates["valid_barcode"] = api.validate_rm_barcode(
        barcode=barcode,
        bom_items=json.dumps(bom_items, default=str),
    )
    gates["invalid_barcode"] = api.validate_rm_barcode(
        barcode=f"INVALID-{payload['reference_id']}",
        bom_items=json.dumps(bom_items, default=str),
    )

    wrong = frappe.db.sql(
        """
        SELECT mix_barcode, item_code
        FROM `tabConsole Stock Cache`
        WHERE available_qty > 0
          AND item_code != %(required_item)s
          AND mix_barcode IS NOT NULL
          AND mix_barcode != ''
        ORDER BY available_qty DESC
        LIMIT 1
        """,
        {"required_item": fixture["required_item"]},
        as_dict=True,
    )
    if wrong:
        gates["wrong_bom_barcode"] = {
            "barcode": wrong[0].mix_barcode,
            "item_code": wrong[0].item_code,
            "result": api.validate_rm_barcode(
                barcode=wrong[0].mix_barcode,
                bom_items=json.dumps(bom_items, default=str),
            ),
        }
    else:
        gates["wrong_bom_barcode"] = {"status": "Skipped", "message": "No alternate positive-stock barcode found"}

    zero = frappe.db.sql(
        """
        SELECT mix_barcode, item_code, available_qty
        FROM `tabConsole Stock Cache`
        WHERE item_code = %(required_item)s
          AND IFNULL(available_qty, 0) <= 0
          AND mix_barcode IS NOT NULL
          AND mix_barcode != ''
        ORDER BY modified DESC
        LIMIT 1
        """,
        {"required_item": fixture["required_item"]},
        as_dict=True,
    )
    if zero:
        gates["zero_stock_barcode"] = {
            "barcode": zero[0].mix_barcode,
            "item_code": zero[0].item_code,
            "available_qty": zero[0].available_qty,
            "result": api.validate_rm_barcode(
                barcode=zero[0].mix_barcode,
                bom_items=json.dumps(bom_items, default=str),
            ),
        }
    else:
        gates["zero_stock_barcode"] = {"status": "Skipped", "message": "No zero-stock required-item barcode found"}

    gates["duplicate_scan_frontend_gate"] = {
        "status": "Simulated",
        "expected": "Second scan of the same mix_barcode is rejected before API submission",
        "barcode": barcode,
    }
    gates["missing_produced_qty_frontend_gate"] = {
        "status": "Simulated",
        "expected": "Completion is blocked when produced_qty is missing or <= 0",
    }
    return gates


def _assertions(report: dict) -> list[dict]:
    payload = report.get("payload", {})
    parent = report.get("final", {}).get("parent") or {}
    logs = report.get("final", {}).get("transaction_logs") or []
    before = report.get("before", {})
    after = report.get("after", {})
    barcode = payload.get("mix_barcode")
    assertions = []

    def add(name: str, passed: bool, detail: Any = None) -> None:
        assertions.append({"name": name, "passed": bool(passed), "detail": detail})

    items = payload.get("stock_entry_data", {}).get("items", [])
    fg_rows = [row for row in items if row.get("is_finished_item")]
    rm_rows = [row for row in items if not row.get("is_finished_item")]
    add("MBM reuses scanned mix barcode on RM row", bool(rm_rows and rm_rows[0].get("mix_barcode") == barcode), rm_rows)
    add("MBM reuses scanned mix barcode on FG row", bool(fg_rows and fg_rows[0].get("mix_barcode") == barcode), fg_rows)
    add("No generated compound C_ barcode used for MBM", bool(barcode and not str(barcode).startswith("C_")), barcode)
    add("Local audit parent exists", bool(parent), parent.get("name"))
    add("Local audit parent stores same mix barcode", parent.get("mix_barcode") == barcode, parent.get("mix_barcode"))
    add("Both target logs exist", {row.get("target_system") for row in logs} >= {"Ops", "Legacy"}, [row.get("target_system") for row in logs])

    status_by_target = {row.get("target_system"): row.get("status") for row in logs}
    add("Ops log reached Success", status_by_target.get("Ops") == "Success", status_by_target)
    add("Legacy log reached Success", status_by_target.get("Legacy") == "Success", status_by_target)
    add("Parent ops sync status is Synced", parent.get("ops_sync_status") == "Synced", parent.get("ops_sync_status"))
    add("Parent legacy sync status is Synced", parent.get("legacy_sync_status") == "Synced", parent.get("legacy_sync_status"))

    before_scan_qty = sum(flt(row.get("available_qty")) for row in before.get("scan_barcode_stock", []))
    after_scan_qty = sum(flt(row.get("available_qty")) for row in after.get("scan_barcode_stock", []))
    add("Scanned barcode stock did not increase", after_scan_qty <= before_scan_qty, {"before": before_scan_qty, "after": after_scan_qty})

    produced_item = payload.get("metadata", {}).get("produced_item")
    after_produced_rows = [
        row for row in after.get("produced_item_barcode_stock", [])
        if row.get("item_code") == produced_item and row.get("mix_barcode") == barcode
    ]
    add("Produced item exists in cache with same mix barcode", bool(after_produced_rows), after_produced_rows)
    return assertions


def _markdown(report: dict) -> str:
    fixture = report.get("fixture", {})
    final = report.get("final", {})
    assertions = report.get("assertions", [])
    lines = [
        "# Master Batch Mixing Real E2E Report",
        "",
        f"- Reference ID: `{report.get('reference_id')}`",
        f"- Status: `{report.get('status')}`",
        f"- Started: `{report.get('started_at')}`",
        f"- Finished: `{report.get('finished_at')}`",
        f"- Produced item: `{fixture.get('item')}`",
        f"- BOM: `{fixture.get('name')}`",
        f"- Required item: `{fixture.get('required_item')}`",
        f"- Scanned mix barcode: `{report.get('payload', {}).get('mix_barcode')}`",
        f"- Consumption qty: `{report.get('payload', {}).get('test_context', {}).get('consumption_qty')}`",
        f"- Produced qty: `{report.get('payload', {}).get('stock_entry_data', {}).get('fg_qty')}`",
        "",
        "## Target Results",
    ]
    for row in final.get("transaction_logs", []):
        lines.extend([
            f"- `{row.get('target_system')}`: `{row.get('status')}`",
            f"  - Log: `{row.get('name')}`",
            f"  - Remote reference: `{row.get('remote_reference_doctype') or ''}` `{row.get('remote_reference_name') or ''}`",
            f"  - Error: `{row.get('error_message') or ''}`",
        ])
    parent = final.get("parent") or {}
    lines.extend([
        "",
        "## Parent Status",
        f"- Console Master Batch Mixing: `{parent.get('name')}`",
        f"- sync_status: `{parent.get('sync_status')}`",
        f"- ops_sync_status: `{parent.get('ops_sync_status')}`",
        f"- legacy_sync_status: `{parent.get('legacy_sync_status')}`",
        "",
        "## Assertions",
    ])
    for item in assertions:
        mark = "PASS" if item.get("passed") else "FAIL"
        lines.append(f"- {mark}: {item.get('name')}")
    lines.extend([
        "",
        "## Report Files",
    ])
    for key, path in sorted((report.get("files") or {}).items()):
        lines.append(f"- `{key}`: `{path}`")
    return "\n".join(lines) + "\n"


@frappe.whitelist()
def run(
    produced_item: str | None = None,
    scan_barcode: str | None = None,
    produced_qty: float | str | None = None,
    consumption_qty: float | str | None = None,
    operator_id: str | None = None,
    min_available_qty: float | str = 0.05,
) -> dict:
    """Run a live MBM transaction against configured Ops and Legacy targets."""
    from shree_polymer_console.shree_polymer_console import api

    reference_id = f"MBM-REAL-E2E-{now_datetime().strftime('%Y%m%d-%H%M%S')}"
    report_dir = frappe.get_site_path("private", "files", "mbm-test-runs", reference_id)
    os.makedirs(report_dir, exist_ok=True)
    report: dict[str, Any] = {
        "status": "Running",
        "reference_id": reference_id,
        "started_at": now(),
        "site": frappe.local.site,
        "runner": "shree_polymer_console.tests.mbm_real_e2e.run",
        "inputs": {
            "produced_item": produced_item,
            "scan_barcode": scan_barcode,
            "produced_qty": produced_qty,
            "consumption_qty": consumption_qty,
            "operator_id": operator_id,
            "min_available_qty": min_available_qty,
        },
        "stages": [],
        "files": {},
    }

    def stage(name: str, status: str, data: Any = None) -> None:
        report["stages"].append({"name": name, "status": status, "data": _jsonable(data), "at": now()})

    try:
        template = frappe.db.get_value(
            "Console Process Template",
            PROCESS_CODE,
            ["name", "process_code", "template_name", "sync_strategy", "is_active", "component_name"],
            as_dict=True,
        )
        stage("template", "Success" if template and template.is_active else "Failed", template)
        if not template or not template.is_active:
            frappe.throw("MASTER_BATCH_MIXING template is missing or inactive")
        if template.sync_strategy != "Both (Parallel)":
            frappe.throw(f"Expected Both (Parallel), found {template.sync_strategy}")

        settings = frappe.get_single("Console Device Settings")
        stage(
            "target_configuration",
            "Success",
            {
                "ops_site_url": settings.ops_site_url or frappe.get_site_config().get("ops_site_url"),
                "legacy_bridge_url": settings.legacy_bridge_url,
                "is_sync_enabled": settings.is_sync_enabled,
            },
        )

        operator = _select_operator(operator_id)
        stage("operator", "Success", operator)

        fixture = _select_fixture(produced_item, scan_barcode, flt(min_available_qty))
        report["fixture"] = fixture
        stage("fixture", "Success", fixture)

        bom_res = api.get_bom_for_produced_item(fixture["item"])
        stage("bom_lookup", bom_res.get("status"), bom_res)
        if bom_res.get("status") != "Success":
            frappe.throw(bom_res.get("message") or "BOM lookup failed")
        bom_items = bom_res["bom_items"]

        selected_consumption_qty = flt(consumption_qty) if consumption_qty is not None else flt(fixture.available_qty)
        selected_produced_qty = flt(produced_qty) if produced_qty is not None else selected_consumption_qty
        if selected_consumption_qty <= 0 or selected_consumption_qty > flt(fixture.available_qty):
            frappe.throw(
                f"Invalid consumption_qty {selected_consumption_qty}; available is {fixture.available_qty}"
            )
        if selected_produced_qty <= 0:
            frappe.throw("Produced quantity must be greater than zero")

        payload = _build_payload(reference_id, operator, fixture, bom_items, selected_produced_qty, selected_consumption_qty)
        report["payload"] = payload
        stage("payload_built", "Success", payload)

        report["before"] = {
            "scan_barcode_stock": _stock_rows(barcode=payload["mix_barcode"]),
            "produced_item_barcode_stock": _stock_rows(item_code=fixture["item"], barcode=payload["mix_barcode"]),
        }
        report["gate_checks"] = _run_gate_checks(payload, fixture, bom_items)
        stage("gate_checks", "Success", report["gate_checks"])
        valid_gate = report["gate_checks"].get("valid_barcode") or {}
        if valid_gate.get("status") != "Success":
            frappe.throw(valid_gate.get("message") or "Selected scan barcode failed the real validation gate")

        final_payload = api.get_final_payload(payload)
        report["final_payload_preview"] = final_payload
        stage("final_payload_preview", final_payload.get("status", "Success") if isinstance(final_payload, dict) else "Success", final_payload)

        init_res = api.initialize_submission(payload)
        report["initialize_submission"] = init_res
        stage("initialize_submission", init_res.get("status"), init_res)
        if init_res.get("status") != "Success":
            frappe.throw(init_res.get("message") or "initialize_submission failed")

        execution_results = []
        for target_info in init_res.get("target_logs", []):
            log_name = target_info.get("log_name")
            stage(f"{target_info.get('target')}_before_execute", "Pending", target_info)
            result = api.execute_submission_step(log_name=log_name, target_info=target_info)
            execution_results.append({"target": target_info.get("target"), "log_name": log_name, "result": result})
            stage(f"{target_info.get('target')}_execute", result.get("status"), result)

        report["execution_results"] = execution_results
        report["after"] = {
            "scan_barcode_stock": _stock_rows(barcode=payload["mix_barcode"]),
            "produced_item_barcode_stock": _stock_rows(item_code=fixture["item"], barcode=payload["mix_barcode"]),
        }
        report["final"] = {
            "parent": _read_parent(reference_id),
            "transaction_logs": _read_logs(reference_id),
        }
        report["assertions"] = _assertions(report)
        report["status"] = "Success" if all(a["passed"] for a in report["assertions"]) else "Completed With Assertion Failures"

    except Exception as exc:
        report["status"] = "Failed"
        report["error"] = str(exc)
        report["traceback"] = traceback.format_exc()
        stage("exception", "Failed", {"error": str(exc), "traceback": report["traceback"]})
        report.setdefault("after", {})
        if report.get("payload"):
            report["after"] = {
                "scan_barcode_stock": _stock_rows(barcode=report["payload"]["mix_barcode"]),
                "produced_item_barcode_stock": _stock_rows(
                    item_code=report["payload"].get("metadata", {}).get("produced_item"),
                    barcode=report["payload"]["mix_barcode"],
                ),
            }
        report["final"] = {
            "parent": _read_parent(reference_id),
            "transaction_logs": _read_logs(reference_id),
        }
        report["assertions"] = _assertions(report) if report.get("payload") else []
    finally:
        report["finished_at"] = now()
        paths = {
            "trace_json": os.path.join(report_dir, "trace.json"),
            "payload_console_input": os.path.join(report_dir, "payload-console-input.json"),
            "payload_ops_preview": os.path.join(report_dir, "payload-ops-preview.json"),
            "before_stock": os.path.join(report_dir, "before-stock.json"),
            "after_stock": os.path.join(report_dir, "after-stock.json"),
            "assertions": os.path.join(report_dir, "assertions.json"),
            "summary_md": os.path.join(report_dir, "summary.md"),
        }
        report["files"] = paths
        for row in report.get("final", {}).get("transaction_logs", []):
            target = (row.get("target_system") or "unknown").lower()
            _write_json(os.path.join(report_dir, f"payload-{target}.json"), row.get("request_payload_json"))
            _write_json(os.path.join(report_dir, f"{target}-response.json"), row.get("response_payload_json"))
            report["files"][f"payload_{target}"] = os.path.join(report_dir, f"payload-{target}.json")
            report["files"][f"{target}_response"] = os.path.join(report_dir, f"{target}-response.json")

        _write_json(paths["trace_json"], report)
        _write_json(paths["payload_console_input"], report.get("payload", {}))
        _write_json(paths["payload_ops_preview"], report.get("final_payload_preview", {}))
        _write_json(paths["before_stock"], report.get("before", {}))
        _write_json(paths["after_stock"], report.get("after", {}))
        _write_json(paths["assertions"], report.get("assertions", []))

        with open(paths["summary_md"], "w", encoding="utf-8") as f:
            f.write(_markdown(report))
        frappe.db.commit()

    return {
        "status": report["status"],
        "reference_id": reference_id,
        "report_dir": report_dir,
        "summary_md": report["files"]["summary_md"],
        "trace_json": report["files"]["trace_json"],
        "assertions": report.get("assertions", []),
        "error": report.get("error"),
    }
