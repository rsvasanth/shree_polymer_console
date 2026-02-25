"""
Seed Script — COMPOUND_INSPECTION Process Template

Creates / updates the Console Process Template for Compound Inspection.
This template:
  - Routes to BOTH Legacy Bridge and Ops GTE ("Both (Parallel)")
  - Defines 10 UI steps (employee, date, barcode, sample weight, cavity,
    aging check, maturation approver, QC values, quality approver, submit)
  - Defines 2 payload actions on Ops:
      1. create_quality_inspection  (always)
      2. create_material_transfer   (only if status == "Accepted")

Run: import the function and call seed_compound_inspection_template()
"""

import frappe
from frappe import _

COMPOUND_INSPECTION_WH = "Compound Inspection - SPP INDIA"
U3_STORE_WH = "U3-Store - SPP INDIA"


def seed_compound_inspection_template():
    """
    Upsert the COMPOUND_INSPECTION Console Process Template.
    Safe to run multiple times — idempotent.
    """
    process_code = "COMPOUND_INSPECTION"

    if frappe.db.exists("Console Process Template", process_code):
        doc = frappe.get_doc("Console Process Template", process_code)
    else:
        doc = frappe.new_doc("Console Process Template")
        doc.process_code = process_code

    doc.template_name = "Compound Inspection"
    doc.description = (
        "Inspect compound batches from the Compound Testing warehouse. "
        "Records Quality Inspection and conditionally transfers batch to U3-Store."
    )
    doc.component_name = "CompoundInspectionEntry"
    doc.is_active = 1
    doc.sync_strategy = "Both (Parallel)"  # G12: fire both Legacy Bridge + Ops GTE

    # ─── Steps (UI inputs in order) ────────────────────────────────────────────
    doc.set("steps", [])

    steps = [
        # 1. Employee ID
        {
            "idx": 1,
            "label": "Scan Employee ID",
            "method": "validate_operator_role",
            "output_mapping": "operator_id,operator_name",
            "validations": "designation IN ['R&D Assistant', 'Lab Assistant']",
            "is_primary_input": 1,
        },
        # 2. Posting Date
        {
            "idx": 2,
            "label": "Posting Date",
            "method": "",
            "output_mapping": "posting_date",
            "validations": "posting_date <= today AND posting_date >= today-1",
        },
        # 3. Compound Barcode
        {
            "idx": 3,
            "label": "Scan Compound Barcode",
            "method": "validate_compound_barcode",
            "output_mapping": "item_code,compound_ref,batch_no,qty,stock_id,dc_receipt_id,warehouse,parameters,qc_template",
            "validations": f"warehouse == '{COMPOUND_INSPECTION_WH}'",
            "is_primary_input": 1,
        },
        # 3a. Sample Weight
        {
            "idx": 4,
            "label": "Sample Weight (gms)",
            "method": "",
            "output_mapping": "sample_weight",
            "validations": "sample_weight > 0 AND sample_weight <= 100",
        },
        # 4. Cavity Number
        {
            "idx": 5,
            "label": "Cavity No.",
            "method": "",
            "output_mapping": "cavity_no",
            "validations": "cavity_no > 0",
        },
        # 5. Compound Aging check
        {
            "idx": 6,
            "label": "Aging Check",
            "method": "check_compound_aging",
            "output_mapping": "no_enough_aging",
        },
        # 6. Maturation Approver (conditional)
        {
            "idx": 7,
            "label": "Scan Maturation Approver",
            "method": "validate_operator_role",
            "output_mapping": "approver_id,approver_name",
            "validations": "CONDITION:no_enough_aging == 1",
        },
        # 7. Observed QC Values
        {
            "idx": 8,
            "label": "Enter Observed QC Values",
            "method": "",
            "output_mapping": "hardness_obs,sg_obs,ts2_obs,tc90_obs,oor_hardness,oor_sg,oor_ts2,oor_tc90,param_readings,status",
        },
        # 8. Quality Approver (conditional)
        {
            "idx": 9,
            "label": "Scan Quality Approver",
            "method": "validate_operator_role",
            "output_mapping": "quality_approver_id,quality_approver_name,q_hardness_observed,q_sg_observed,q_ts2_observed,q_tc_90_observed",
            "validations": "CONDITION:no_enough_hardness OR no_enough_sg OR no_enough_ts2 OR no_enough_tc90",
        },
        # 9. Submit
        {
            "idx": 10,
            "label": "Submit",
            "method": "",
            "output_mapping": "",
        },
    ]


    for step in steps:
        row = doc.append("steps", {})
        for k, v in step.items():
            row.set(k, v)

    # ─── Actions (Ops-side documents) ──────────────────────────────────────────
    doc.set("actions", [])

    # Action 1 — Create Quality Inspection (always)
    qi_action = doc.append("actions", {})
    qi_action.idx = 1
    qi_action.action_id = "create_quality_inspection"
    qi_action.action_type = "create_doc"
    qi_action.target_doctype = "Quality Inspection"
    qi_action.condition = ""  # Always execute
    qi_action.payload_template = frappe.as_json({
        "doctype": "Quality Inspection",
        "inspection_type": "Incoming",              # G5 fix: was "In Process"
        "report_date": "{{posting_date}}",
        "reference_type": "Stock Entry",
        "reference_name": "{{stock_id}}",
        "status": "{{status}}",
        "item_code": "{{compound_ref}}",
        "item_name": "{{item_name}}",
        "sample_size": 0,
        "quality_inspection_template": "{{qc_template}}",
        "inspected_by": "{{config.inspected_by}}",
        "company": "{{config.company}}",
        "readings": "{{parameter_readings}}",
    })

    # Action 2 — Create Material Transfer (ONLY if Accepted)  G7/G8 fix
    se_action = doc.append("actions", {})
    se_action.idx = 2
    se_action.action_id = "create_material_transfer"
    se_action.action_type = "create_doc"
    se_action.target_doctype = "Stock Entry"
    # condition evaluated by TransactionEngine._eval_condition() — G16
    se_action.condition = "status == 'Accepted'"
    se_action.depends_on = "create_quality_inspection"
    se_action.payload_template = frappe.as_json({
        "doctype": "Stock Entry",
        "stock_entry_type": "Material Transfer",
        "company": "{{config.company}}",
        "posting_date": "{{posting_date}}",
        "from_warehouse": COMPOUND_INSPECTION_WH,
        "to_warehouse": U3_STORE_WH,
        "__submit": True,
        "__set_missing_values": True,
        "items": [
            {
                "item_code": "{{compound_ref}}",
                "qty": "{{transfer_qty}}",   # = batch_qty - sample_weight (computed frontend)
                "batch_no": "{{batch_no}}",
                "s_warehouse": COMPOUND_INSPECTION_WH,
                "t_warehouse": U3_STORE_WH,
            }
        ],
    })

    doc.save(ignore_permissions=True)
    frappe.db.commit()
    frappe.msgprint(
        _("✅ COMPOUND_INSPECTION process template seeded/updated successfully"),
        alert=True
    )


def seed_compound_inspection_legacy_mapping():
    """
    Upsert the Legacy Sync Mapping for COMPOUND_INSPECTION → Compound Inspection (legacy site).
    36 field mappings — all flat fields (no child tables in legacy doctype).
    Safe to run multiple times.
    """
    process_code = "COMPOUND_INSPECTION"
    legacy_doctype = "Compound Inspection"

    # Build field mappings
    # Pattern: console_field = dot-path into payload.context
    #          legacy_field  = fieldname in legacy Compound Inspection doctype
    field_mappings = [
        # Header fields
        {"console_field": "scan_compound",      "legacy_field": "scan_compound",      "is_child_table": 0},
        {"console_field": "operator_id",         "legacy_field": "scan_employee",      "is_child_table": 0},   # barcode value used as scan field
        {"console_field": "operator_id",         "legacy_field": "operator_id",        "is_child_table": 0},
        {"console_field": "operator_name",       "legacy_field": "operator_name",      "is_child_table": 0},
        {"console_field": "posting_date",        "legacy_field": "posting_date",       "is_child_table": 0},
        {"console_field": "batch_no",            "legacy_field": "batch_no",           "is_child_table": 0},
        {"console_field": "compound_ref",        "legacy_field": "compound_ref",       "is_child_table": 0},
        {"console_field": "qty",                 "legacy_field": "qty",                "is_child_table": 0},
        {"console_field": "stock_id",            "legacy_field": "stock_id",           "is_child_table": 0},
        {"console_field": "dc_receipt_id",       "legacy_field": "dc_receipt_id",      "is_child_table": 0},
        {"console_field": "cavity_no",           "legacy_field": "cavity_no",          "is_child_table": 0},
        # Aging / Approver
        {"console_field": "no_enough_aging",     "legacy_field": "no_enough_aging",    "is_child_table": 0},
        {"console_field": "approver_id",         "legacy_field": "approver_id",        "is_child_table": 0},
        {"console_field": "approver_name",       "legacy_field": "approver_name",      "is_child_table": 0},
        # QC Ranges
        {"console_field": "min_hardness",        "legacy_field": "min_hardness",       "is_child_table": 0},
        {"console_field": "max_hardness",        "legacy_field": "max_hardness",       "is_child_table": 0},
        {"console_field": "sg_min",              "legacy_field": "sg_min",             "is_child_table": 0},
        {"console_field": "sg_max",              "legacy_field": "sg_max",             "is_child_table": 0},
        {"console_field": "ts2_min",             "legacy_field": "ts2_min",            "is_child_table": 0},
        {"console_field": "ts2_max",             "legacy_field": "ts2_max",            "is_child_table": 0},
        {"console_field": "tc_90_min",           "legacy_field": "tc_90_min",          "is_child_table": 0},
        {"console_field": "tc_90_max",           "legacy_field": "tc_90_max",          "is_child_table": 0},
        # Inspector Observed Values
        {"console_field": "hardness_observed",   "legacy_field": "hardness_observed",  "is_child_table": 0},
        {"console_field": "sg_observed",         "legacy_field": "sg_observed",        "is_child_table": 0},
        {"console_field": "ts2_observed",        "legacy_field": "ts2_observed",       "is_child_table": 0},
        {"console_field": "tc_90_observed",      "legacy_field": "tc_90_observed",     "is_child_table": 0},
        # Out-of-range flags
        {"console_field": "no_enough_hardness",  "legacy_field": "no_enough_hardness", "is_child_table": 0},
        {"console_field": "no_enough_sg",        "legacy_field": "no_enough_sg",       "is_child_table": 0},
        {"console_field": "no_enough_ts2",       "legacy_field": "no_enough_ts2",      "is_child_table": 0},
        {"console_field": "no_enough_tc90",      "legacy_field": "no_enough_tc90",     "is_child_table": 0},
        # Quality Approver (if any reading out-of-range)
        {"console_field": "quality_approver_id",     "legacy_field": "quality_approver_id",   "is_child_table": 0},
        {"console_field": "quality_approver_name",   "legacy_field": "quality_approver_name", "is_child_table": 0},
        {"console_field": "q_hardness_observed",     "legacy_field": "q_hardness_observed",   "is_child_table": 0},
        {"console_field": "q_sg_observed",           "legacy_field": "q_sg_observed",         "is_child_table": 0},
        {"console_field": "q_ts2_observed",          "legacy_field": "q_ts2_observed",        "is_child_table": 0},
        {"console_field": "q_tc_90_observed",        "legacy_field": "q_tc_90_observed",      "is_child_table": 0},
        # QC Inspection Reference (written back from Ops after QI created)
        {"console_field": "qc_inspection_ref",       "legacy_field": "qc_inspection_ref",     "is_child_table": 0},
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
        row.legacy_field = fm["legacy_field"]
        row.is_child_table = fm.get("is_child_table", 0)
        row.child_table_fieldname = fm.get("child_table_fieldname", "")
        row.default_value = fm.get("default_value", "")

    mapping.save(ignore_permissions=True)
    frappe.db.commit()
    frappe.msgprint(
        _("✅ COMPOUND_INSPECTION Legacy Sync Mapping seeded/updated (37 fields)"),
        alert=True
    )
