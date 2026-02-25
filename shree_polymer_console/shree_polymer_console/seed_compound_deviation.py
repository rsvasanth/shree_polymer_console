"""
Seed Script — COMPOUND_DEVIATION Process Template

Creates / updates the Console Process Template for Compound Deviation Entry.

Three deviation modes:
  1. BYPASS   — Item used for production before inspection.
               Moves item from Compound Testing wh → U3-Store.
               Logs an Exception Report. No QI required.

  2. OVERRIDE — Quality Inspection failed but batch being pushed through.
               Reason + Approver captured.
               Moves item from Compound Testing wh → U3-Store.

  3. SCRAP    — Batch rejected and scrapped.
               Closure reason captured.
               Moves item from Compound Testing wh → Scrap warehouse.

Sync Strategy: Both (Parallel) → Legacy Bridge + Ops GTE

Run:
  from shree_polymer_console.shree_polymer_console.seed_compound_deviation import (
      seed_compound_deviation_template,
      seed_compound_deviation_legacy_mapping
  )
  seed_compound_deviation_template()
  seed_compound_deviation_legacy_mapping()
"""

import frappe
from frappe import _

COMPOUND_TESTING_WH = "Compound Inspection - SPP INDIA"
U3_STORE_WH         = "U3-Store - SPP INDIA"
SCRAP_WH            = "Scrap - SPP INDIA"


def seed_compound_deviation_template():
    """
    Upsert the COMPOUND_DEVIATION Console Process Template.
    Safe to run multiple times — idempotent.
    """
    process_code = "COMPOUND_DEVIATION"

    if frappe.db.exists("Console Process Template", process_code):
        doc = frappe.get_doc("Console Process Template", process_code)
    else:
        doc = frappe.new_doc("Console Process Template")
        doc.process_code = process_code

    doc.template_name   = "Compound Deviation"
    doc.description     = (
        "Deviation / exception handling for compound batches. "
        "Handles three modes: Bypass (pre-use), Override (failed QI), Scrap."
    )
    doc.component_name  = "CompoundDeviationEntry"
    doc.is_active       = 1
    doc.sync_strategy   = "Both (Parallel)"

    # ── Steps ──────────────────────────────────────────────────────────────────
    doc.set("steps", [])

    steps = [
        # 1. Operator
        {
            "idx": 1,
            "label": "Scan Employee ID",
            "method": "validate_operator_role",
            "output_mapping": "operator_id,operator_name",
            "validations": "designation IN ['R&D Assistant', 'Lab Assistant', 'Quality Inspector']",
            "is_primary_input": 1,
        },
        # 2. Compound Barcode
        {
            "idx": 2,
            "label": "Scan Compound Barcode",
            "method": "validate_compound_barcode",
            "output_mapping": "item_code,compound_ref,batch_no,qty,stock_id,dc_receipt_id,warehouse",
            "validations": f"warehouse == '{COMPOUND_TESTING_WH}'",
        },
        # 3. Deviation Mode
        {
            "idx": 3,
            "label": "Select Deviation Mode",
            "method": "",
            "output_mapping": "deviation_mode",
            "validations": "deviation_mode IN ['BYPASS', 'OVERRIDE', 'SCRAP']",
        },
        # 4. Reason
        {
            "idx": 4,
            "label": "Enter Reason",
            "method": "",
            "output_mapping": "deviation_reason",
            "validations": "deviation_reason != ''",
        },
        # 5. Approver (required for OVERRIDE and BYPASS, optional for SCRAP)
        {
            "idx": 5,
            "label": "Scan Approver",
            "method": "validate_operator_role",
            "output_mapping": "approver_id,approver_name",
            "validations": "CONDITION:deviation_mode IN ['BYPASS', 'OVERRIDE']",
        },
        # 6. Submit
        {
            "idx": 6,
            "label": "Submit Deviation",
            "method": "",
            "output_mapping": "",
        },
    ]

    for step in steps:
        row = doc.append("steps", {})
        for k, v in step.items():
            row.set(k, v)

    # ── Actions ────────────────────────────────────────────────────────────────
    doc.set("actions", [])

    # Action 1 — Material Transfer to U3-Store (BYPASS or OVERRIDE only)
    transfer_to_u3 = doc.append("actions", {})
    transfer_to_u3.idx           = 1
    transfer_to_u3.action_id     = "transfer_to_u3_store"
    transfer_to_u3.action_type   = "create_doc"
    transfer_to_u3.target_doctype = "Stock Entry"
    transfer_to_u3.condition     = "deviation_mode in ('BYPASS', 'OVERRIDE')"
    transfer_to_u3.payload_template = frappe.as_json({
        "doctype": "Stock Entry",
        "stock_entry_type": "Material Transfer",
        "company": "{{config.company}}",
        "posting_date": "{{posting_date}}",
        "from_warehouse": COMPOUND_TESTING_WH,
        "to_warehouse": U3_STORE_WH,
        "__submit": True,
        "__set_missing_values": True,
        "items": [
            {
                "item_code": "{{compound_ref}}",
                "qty": "{{qty}}",
                "batch_no": "{{batch_no}}",
                "s_warehouse": COMPOUND_TESTING_WH,
                "t_warehouse": U3_STORE_WH,
            }
        ],
    })

    # Action 2 — Material Transfer to Scrap warehouse (SCRAP only)
    transfer_to_scrap = doc.append("actions", {})
    transfer_to_scrap.idx            = 2
    transfer_to_scrap.action_id      = "transfer_to_scrap"
    transfer_to_scrap.action_type    = "create_doc"
    transfer_to_scrap.target_doctype = "Stock Entry"
    transfer_to_scrap.condition      = "deviation_mode == 'SCRAP'"
    transfer_to_scrap.payload_template = frappe.as_json({
        "doctype": "Stock Entry",
        "stock_entry_type": "Material Transfer",
        "company": "{{config.company}}",
        "posting_date": "{{posting_date}}",
        "from_warehouse": COMPOUND_TESTING_WH,
        "to_warehouse": SCRAP_WH,
        "__submit": True,
        "__set_missing_values": True,
        "items": [
            {
                "item_code": "{{compound_ref}}",
                "qty": "{{qty}}",
                "batch_no": "{{batch_no}}",
                "s_warehouse": COMPOUND_TESTING_WH,
                "t_warehouse": SCRAP_WH,
            }
        ],
    })

    # Action 3 — Log Exception Report (BYPASS only — used before inspection)
    exception_log = doc.append("actions", {})
    exception_log.idx            = 3
    exception_log.action_id      = "log_exception_report"
    exception_log.action_type    = "create_doc"
    exception_log.target_doctype = "Console Exception Log"
    exception_log.condition      = "deviation_mode == 'BYPASS'"
    exception_log.payload_template = frappe.as_json({
        "doctype": "Console Exception Log",
        "process_code": "COMPOUND_DEVIATION",
        "reference_id": "{{reference_id}}",
        "item_code": "{{compound_ref}}",
        "batch_no": "{{batch_no}}",
        "deviation_mode": "BYPASS",
        "reason": "{{deviation_reason}}",
        "operator_id": "{{operator_id}}",
        "approver_id": "{{approver_id}}",
        "posting_date": "{{posting_date}}",
        "status": "Open",   # Remains Open until inspection entry is closed
    })

    doc.save(ignore_permissions=True)
    frappe.db.commit()
    frappe.msgprint(
        _("✅ COMPOUND_DEVIATION process template seeded/updated successfully"),
        alert=True
    )


def seed_compound_deviation_legacy_mapping():
    """
    Upsert the Legacy Sync Mapping for COMPOUND_DEVIATION → Compound Deviation (legacy site).
    Safe to run multiple times.
    """
    process_code  = "COMPOUND_DEVIATION"
    legacy_doctype = "Compound Deviation"

    field_mappings = [
        {"console_field": "scan_compound",     "legacy_field": "scan_compound"},
        {"console_field": "operator_id",       "legacy_field": "scan_employee"},
        {"console_field": "operator_id",       "legacy_field": "operator_id"},
        {"console_field": "operator_name",     "legacy_field": "operator_name"},
        {"console_field": "posting_date",      "legacy_field": "posting_date"},
        {"console_field": "batch_no",          "legacy_field": "batch_no"},
        {"console_field": "compound_ref",      "legacy_field": "compound_ref"},
        {"console_field": "qty",               "legacy_field": "qty"},
        {"console_field": "stock_id",          "legacy_field": "stock_id"},
        {"console_field": "dc_receipt_id",     "legacy_field": "dc_receipt_id"},
        {"console_field": "deviation_mode",    "legacy_field": "deviation_mode"},
        {"console_field": "deviation_reason",  "legacy_field": "deviation_reason"},
        {"console_field": "approver_id",       "legacy_field": "approver_id"},
        {"console_field": "approver_name",     "legacy_field": "approver_name"},
        {"console_field": "status",            "legacy_field": "status"},
    ]

    if frappe.db.exists("Legacy Sync Mapping", process_code):
        mapping = frappe.get_doc("Legacy Sync Mapping", process_code)
    else:
        mapping = frappe.new_doc("Legacy Sync Mapping")
        mapping.console_process_code = process_code

    mapping.legacy_doctype = legacy_doctype
    mapping.is_active = 1

    mapping.set("field_mappings", [])
    for fm in field_mappings:
        row = mapping.append("field_mappings", {})
        row.console_field = fm["console_field"]
        row.legacy_field  = fm["legacy_field"]
        row.is_child_table = 0
        row.child_table_fieldname = ""
        row.default_value = fm.get("default_value", "")

    mapping.save(ignore_permissions=True)
    frappe.db.commit()
    frappe.msgprint(
        _("✅ COMPOUND_DEVIATION Legacy Sync Mapping seeded/updated"),
        alert=True
    )
