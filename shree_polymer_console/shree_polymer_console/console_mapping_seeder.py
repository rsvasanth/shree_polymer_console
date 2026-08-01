"""
Console Legacy Mapping Seeder

Seeds all Legacy Sync Mapping records on the Console site.
These mappings tell the sync_handler how to transform Console payloads
into Legacy-compatible payloads before sending them to spp15.local.

Processes covered:
  - MIXING_PROCESS       → Delivery Challan Receipt
  - COMPOUND_INSPECTION  → Compound Inspection (legacy doctype)
  - COMPOUND_DEVIATION   → Compound Inspection (QM approval creates Legacy CI with mix_barcode)
  - SHEETING_PROCESS     → Material Transfer
  - CUT_BIT_TRANSFER     → Cut Bit Transfer

Run: bench --site [site] execute \
     shree_polymer_console.shree_polymer_console.console_mapping_seeder.run
"""

import frappe


def run():
    print("🔧 Seeding Legacy Sync Mappings on Console site...")

    seed_mixing_process_mapping()
    seed_compound_inspection_mapping()
    seed_compound_deviation_mapping()
    seed_sheeting_process_mapping()
    seed_cut_bit_transfer_mapping()
    seed_blanking_dc_entry_mapping()
    seed_blank_bin_issue_mapping()
    seed_bulk_clip_release_mapping()
    seed_blank_bin_inward_mapping()
    seed_moulding_production_entry_mapping()
    seed_work_planning_mapping()
    seed_inspection_entry_mapping()
    seed_ops_action_templates()
    seed_process_warehouses()

    frappe.db.commit()
    print("✅ Legacy Sync Mappings, Ops Action Templates, and Warehouses seeded!")


def seed_process_warehouses():
    """Sync the Warehouse Configuration child table for COMPOUND_DEVIATION.

    Canonical warehouse layout (matches template seeder + frontend expectations):
      Source  → Compound Inspection - SPP  (where rejected compound sits)
      Target  → Compound - SPP             (Accepted: released to production)
      Scrap   → F1 - Scrap - SPP           (Rejected: frontend looks for purpose='Scrap')
      WIP     → Work In Progress - SPP

    Legacy counterparts are also set so the Bridge can look up the correct
    Legacy warehouse when creating the Compound Inspection doc.
    """
    canonical_warehouses = [
        {
            "purpose": "Source",
            "ops_warehouse": "Compound Inspection - SPP",
            "legacy_warehouse": "U3-Store - SPP INDIA",
        },
        {
            "purpose": "Target",
            "ops_warehouse": "Compound - SPP",
            "legacy_warehouse": "U3-Store - SPP INDIA",
        },
        {
            "purpose": "Scrap",
            "ops_warehouse": "F1 - Scrap - SPP",
            "legacy_warehouse": "U3-Scrap - SPP INDIA",
        },
        {
            "purpose": "WIP",
            "ops_warehouse": "Work In Progress - SPP",
            "legacy_warehouse": None,
        },
    ]

    doc = frappe.get_doc("Console Process Template", "COMPOUND_DEVIATION")

    # Full replace: clear all warehouse rows and re-seed from canonical list
    doc.set("warehouses", [])
    for wh in canonical_warehouses:
        doc.append("warehouses", wh)

    doc.save(ignore_permissions=True)
    print("  ✅ COMPOUND_DEVIATION warehouses seeded")



def _upsert_mapping(process_code, legacy_doctype, field_mappings, is_active=1):
    """Helper: create-or-update a Legacy Sync Mapping."""
    if frappe.db.exists("Legacy Sync Mapping", process_code):
        doc = frappe.get_doc("Legacy Sync Mapping", process_code)
    else:
        doc = frappe.new_doc("Legacy Sync Mapping")
        doc.console_process_code = process_code

    doc.legacy_doctype = legacy_doctype
    doc.is_active = is_active
    doc.set("field_mappings", [])

    for row in field_mappings:
        doc.append("field_mappings", row)

    doc.flags.ignore_links = True
    doc.save(ignore_permissions=True)


def seed_mixing_process_mapping():
    """MIXING_PROCESS → Delivery Challan Receipt"""

    # Translate config.operation → legacy inward_material_type option
    import json
    inward_material_map = json.dumps({
        "Master Batch Mixing": "Master Batch",
        "Final Batch Mixing":  "Compound",
    })

    field_mappings = [
        # --- Header fields ---
        {"console_field": "reference_id", "legacy_field": "reference_id"},
        {"console_field": "reference_id", "legacy_field": "dc_no"},
        {"console_field": "stock_entry_data.posting_date", "legacy_field": "dc_receipt_date"},
        {"console_field": "config.operation", "legacy_field": "operation"},
        {"console_field": "metadata.produced_item", "legacy_field": "item_to_manufacture"},
        # Send Console-generated compound barcode to bridge_mix_barcode —
        # Legacy DCR will use this instead of auto-generating when reference_id is set.
        {"console_field": "mix_barcode", "legacy_field": "bridge_mix_barcode"},
        # Derive inward_material_type from operation (Master Batch Mixing → Master Batch, Final Batch Mixing → Compound)
        {"console_field": "config.operation", "legacy_field": "inward_material_type",
         "value_map": inward_material_map, "default_value": "Compound"},
        {"console_field": "config.legacy_source_warehouse", "legacy_field": "source_warehouse"},
        {"console_field": "config.legacy_target_warehouse", "legacy_field": "target_warehouse"},
        {"console_field": "config.legacy_wip_warehouse", "legacy_field": "wip_warehouse"},

        # --- Child table: dc_items ---
        {"is_child_table": 1, "child_table_fieldname": "dc_items",
         "console_field": "stock_entry_data.consumption_items.item_code",
         "legacy_field": "item_code"},
        {"is_child_table": 1, "child_table_fieldname": "dc_items",
         "console_field": "stock_entry_data.consumption_items.qty",
         "legacy_field": "qty"},
        {"is_child_table": 1, "child_table_fieldname": "dc_items",
         "console_field": "stock_entry_data.consumption_items.batch_no",
         "legacy_field": "batch_no"},
        {"is_child_table": 1, "child_table_fieldname": "dc_items",
         "console_field": "stock_entry_data.consumption_items.spp_batch_number",
         "legacy_field": "spp_batch_no"},
        {"is_child_table": 1, "child_table_fieldname": "dc_items",
         "console_field": "stock_entry_data.consumption_items.mix_barcode",
         "legacy_field": "scan_barcode"},
        {"is_child_table": 1, "child_table_fieldname": "dc_items",
         "console_field": "reference_id",
         "legacy_field": "dc_no"},
        {"is_child_table": 1, "child_table_fieldname": "dc_items",
         "console_field": "config.operation",
         "legacy_field": "operation"},
        {"is_child_table": 1, "child_table_fieldname": "dc_items",
         "console_field": "metadata.produced_item",
         "legacy_field": "item_to_manufacture"},
    ]

    _upsert_mapping("MASTER_BATCH_MIXING", "Delivery Challan Receipt", field_mappings)
    _upsert_mapping("FINAL_BATCH_MIXING", "Delivery Challan Receipt", field_mappings)
    print("  ✅ MASTER_BATCH_MIXING and FINAL_BATCH_MIXING mappings seeded")


def seed_compound_inspection_mapping():
    """COMPOUND_INSPECTION → Compound Inspection (legacy doctype)"""

    field_mappings = [
        # --- Header fields ---
        {"console_field": "compound_inspection_data.scan_compound", "legacy_field": "scan_compound"},
        {"console_field": "compound_inspection_data.operator_id", "legacy_field": "operator_id"},
        {"console_field": "compound_inspection_data.compound_ref", "legacy_field": "compound_ref"},
        {"console_field": "compound_inspection_data.posting_date", "legacy_field": "posting_date"},
        {"console_field": "compound_inspection_data.sample_weight", "legacy_field": "qty"},
        {"console_field": "compound_inspection_data.cavity_no", "legacy_field": "cavity_no"},
        {"console_field": "compound_inspection_data.source_warehouse", "legacy_field": "source_warehouse"},

        # --- QC Readings (from readingsMap inside compound_inspection_data) ---
        {"console_field": "compound_inspection_data.hardness_observed", "legacy_field": "hardness_observed"},
        {"console_field": "compound_inspection_data.no_enough_hardness", "legacy_field": "no_enough_hardness"},
        
        {"console_field": "compound_inspection_data.sg_observed", "legacy_field": "sg_observed"},
        {"console_field": "compound_inspection_data.no_enough_sg", "legacy_field": "no_enough_sg"},
        
        {"console_field": "compound_inspection_data.ts2_observed", "legacy_field": "ts2_observed"},
        {"console_field": "compound_inspection_data.no_enough_ts2", "legacy_field": "no_enough_ts2"},
        
        {"console_field": "compound_inspection_data.tc_90_observed", "legacy_field": "tc_90_observed"},
        {"console_field": "compound_inspection_data.no_enough_tc90", "legacy_field": "no_enough_tc90"},

        # --- Quality Approver / Status ---
        {"console_field": "compound_inspection_data.status", "legacy_field": "quality_approver_readings"},
        {"console_field": "compound_inspection_data.quality_approver_id", "legacy_field": "scan_quality_approver"},
    ]

    _upsert_mapping("COMPOUND_INSPECTION", "Compound Inspection", field_mappings)
    print("  ✅ COMPOUND_INSPECTION mapping seeded")


def seed_sheeting_process_mapping():
    """SHEETING_PROCESS → Material Transfer (legacy)"""

    field_mappings = [
        # --- Header fields ---
        {"console_field": "reference_id", "legacy_field": "stock_entry_ref"},
        {"console_field": "posting_date", "legacy_field": "transfer_date"},
        {"console_field": "employee_code", "legacy_field": "employee"},
        {"console_field": "source_item", "legacy_field": "item"},
        {"console_field": "source_batch", "legacy_field": "scan_spp_batch_number"},
        {"console_field": "target_qty", "legacy_field": "qty"},
        {"console_field": "config.legacy_source_warehouse", "legacy_field": "source_warehouse"},
        {"console_field": "config.legacy_target_warehouse", "legacy_field": "target_warehouse"},
        {"console_field": "\"Transfer Compound to Sheeting Warehouse\"", "legacy_field": "material_transfer_type"},
        
        # --- Child table: batches (Material Transfer Item) ---
        {"is_child_table": 1, "child_table_fieldname": "batches",
         "console_field": "items.item_code", "legacy_field": "item_code"},
        {"is_child_table": 1, "child_table_fieldname": "batches",
         "console_field": "items.batch_no", "legacy_field": "batch_no"},
        {"is_child_table": 1, "child_table_fieldname": "batches",
         "console_field": "items.batch_no", "legacy_field": "scan_barcode"},
        {"is_child_table": 1, "child_table_fieldname": "batches",
         "console_field": "items.qty", "legacy_field": "qty"},

        # --- Child table: sheeting_clip ---
        {"is_child_table": 1, "child_table_fieldname": "sheeting_clip",
         "console_field": "sheeting_clips", "legacy_field": "sheeting_clip"},
    ]

    _upsert_mapping("SHEETING_PROCESS", "Material Transfer", field_mappings)
    print("  ✅ SHEETING_PROCESS mapping seeded")


def seed_cut_bit_transfer_mapping():
    """CUT_BIT_TRANSFER → Cut Bit Transfer (legacy)"""

    field_mappings = [
        # --- Header fields ---
        {"console_field": "reference_id", "legacy_field": "stock_entry_reference"},
        {"console_field": "employee", "legacy_field": "employee"},
        {"console_field": "transfer_from", "legacy_field": "transfer_from"},
        {"console_field": "source_warehouse", "legacy_field": "source_warehouse"},
        {"console_field": "target_warehouse", "legacy_field": "target_warehouse"},

        # --- Child table: items (Material Transfer Item) ---
        {"is_child_table": 1, "child_table_fieldname": "items",
         "console_field": "items.item_code", "legacy_field": "item_code"},
        {"is_child_table": 1, "child_table_fieldname": "items",
         "console_field": "items.batch_no", "legacy_field": "batch_no"},
        {"is_child_table": 1, "child_table_fieldname": "items",
         "console_field": "items.spp_batch_no", "legacy_field": "spp_batch_no"},
        {"is_child_table": 1, "child_table_fieldname": "items",
         "console_field": "items.qty", "legacy_field": "qty"},
        {"is_child_table": 1, "child_table_fieldname": "items",
         "console_field": "items.scan_barcode", "legacy_field": "scan_barcode"},
        {"is_child_table": 1, "child_table_fieldname": "items",
         "console_field": "items.sheeting_clip", "legacy_field": "sheeting_clip"},
    ]

    _upsert_mapping("CUT_BIT_TRANSFER", "Cut Bit Transfer", field_mappings)
    print("  ✅ CUT_BIT_TRANSFER mapping seeded")


def seed_blanking_dc_entry_mapping():
    """BLANKING_DC_ENTRY → Blanking DC Entry (legacy)"""

    field_mappings = [
        # --- Header fields ---
        {"console_field": "reference_id", "legacy_field": "stock_entry_reference"},
        {"console_field": "employee", "legacy_field": "employee"},
        {"console_field": "item_to_produce", "legacy_field": "item_to_produce"},

        # --- Child table: items (Blanking DC Item) ---
        {"is_child_table": 1, "child_table_fieldname": "items",
         "console_field": "items.sheeting_clip", "legacy_field": "scan_clip"},
        {"is_child_table": 1, "child_table_fieldname": "items",
         "console_field": "items.compound", "legacy_field": "compound"},
        {"is_child_table": 1, "child_table_fieldname": "items",
         "console_field": "items.spp_batch_number", "legacy_field": "spp_batch_number"},
        {"is_child_table": 1, "child_table_fieldname": "items",
         "console_field": "items.batch_no", "legacy_field": "batch_no"},
        {"is_child_table": 1, "child_table_fieldname": "items",
         "console_field": "items.qty", "legacy_field": "qty"},
        {"is_child_table": 1, "child_table_fieldname": "items",
         "console_field": "items.bin_code", "legacy_field": "bin_code"},
        {"is_child_table": 1, "child_table_fieldname": "items",
         "console_field": "items.bin_weight", "legacy_field": "bin_weight"},
        {"is_child_table": 1, "child_table_fieldname": "items",
         "console_field": "items.gross_weight", "legacy_field": "gross_weight"},
        {"is_child_table": 1, "child_table_fieldname": "items",
         "console_field": "items.net_weight", "legacy_field": "net_weight"},
    ]

    _upsert_mapping("BLANKING_DC_ENTRY", "Blanking DC Entry", field_mappings)
    print("  ✅ BLANKING_DC_ENTRY mapping seeded")


def seed_blank_bin_issue_mapping():
    """BLANK_BIN_ISSUE → Blank Bin Issue (legacy doctype on spp15.local)

    Console Blank Bin Issue mirrors the legacy Blank Bin Issue doctype.
    Field mapping: Console parent header fields → Legacy Blank Bin Issue fields.
    Child table items map to Blank Bin Issue Item child rows.
    """

    field_mappings = [
        # --- Header fields ---
        {"console_field": "reference_id", "legacy_field": "stock_entry_reference"},
        {"console_field": "scan_production_lot", "legacy_field": "scan_production_lot"},
        {"console_field": "job_card", "legacy_field": "job_card"},
        {"console_field": "production_item", "legacy_field": "production_item"},
        {"console_field": "qty_to_manufacture", "legacy_field": "qty_to_manufacture"},
        {"console_field": "press", "legacy_field": "press"},
        {"console_field": "mould", "legacy_field": "mould"},
        {"console_field": "bin", "legacy_field": "bin"},
        {"console_field": "asset_name", "legacy_field": "asset_name"},
        {"console_field": "bin_weight", "legacy_field": "bin_weight"},
        {"console_field": "compound", "legacy_field": "compound"},
        {"console_field": "spp_batch_number", "legacy_field": "spp_batch_number"},
        {"console_field": "qty", "legacy_field": "qty"},

        # --- Child table: items (Console Blank Bin Issue Item → Blank Bin Issue Item) ---
        {"is_child_table": 1, "child_table_fieldname": "items",
         "console_field": "items.job_card", "legacy_field": "job_card"},
        {"is_child_table": 1, "child_table_fieldname": "items",
         "console_field": "items.production_item", "legacy_field": "production_item"},
        {"is_child_table": 1, "child_table_fieldname": "items",
         "console_field": "items.qty_to_manufacture", "legacy_field": "qty_to_manufacture"},
        {"is_child_table": 1, "child_table_fieldname": "items",
         "console_field": "items.press", "legacy_field": "press"},
        {"is_child_table": 1, "child_table_fieldname": "items",
         "console_field": "items.mould", "legacy_field": "mould"},
        {"is_child_table": 1, "child_table_fieldname": "items",
         "console_field": "items.bin", "legacy_field": "bin"},
        {"is_child_table": 1, "child_table_fieldname": "items",
         "console_field": "items.asset_name", "legacy_field": "asset_name"},
        {"is_child_table": 1, "child_table_fieldname": "items",
         "console_field": "items.bin_weight", "legacy_field": "bin_weight"},
        {"is_child_table": 1, "child_table_fieldname": "items",
         "console_field": "items.compound", "legacy_field": "compound"},
        {"is_child_table": 1, "child_table_fieldname": "items",
         "console_field": "items.spp_batch_number", "legacy_field": "spp_batch_number"},
        {"is_child_table": 1, "child_table_fieldname": "items",
         "console_field": "items.qty", "legacy_field": "qty"},
    ]

    _upsert_mapping("BLANK_BIN_ISSUE", "Blank Bin Issue", field_mappings)
    print("  ✅ BLANK_BIN_ISSUE mapping seeded")


def seed_bulk_clip_release_mapping():
    """BULK_CLIP_RELEASE → Bulk Clip Release (legacy)"""

    field_mappings = [
        # --- Header fields ---
        {"console_field": "metadata.reference_id", "legacy_field": "reference_id"},
        {"console_field": "metadata.run_as", "legacy_field": "employee"},
        {"console_field": "posting_date", "legacy_field": "release_date"},

        # --- Child table: items (Bulk Clip Release Item) ---
        {"is_child_table": 1, "child_table_fieldname": "items",
         "console_field": "release_data.clips", "legacy_field": "sheeting_clip"},
        {"is_child_table": 1, "child_table_fieldname": "items",
         "console_field": "release_data.clips", "legacy_field": "barcode"},
    ]

    _upsert_mapping("BULK_CLIP_RELEASE", "Bulk Clip Release", field_mappings)
    print("  ✅ BULK_CLIP_RELEASE mapping seeded")


def seed_blank_bin_inward_mapping():
    """BLANK_BIN_INWARD → Blank Bin Inward (legacy doctype)

    BBIE mirrors the bin inward movement. Two paths:
      - Bin movement (default): Asset Movement → Moulding Unit warehouse
      - Cut-bit repack: Stock Entry (Repack) → Cut-Bit warehouse

    Field mapping: Console Blank Bin Inward Entry → Legacy Blank Bin Inward fields.
    """

    field_mappings = [
        # --- Header fields ---
        {"console_field": "reference_id", "legacy_field": "stock_entry_reference"},
        {"console_field": "bin_code", "legacy_field": "bin_code"},
        {"console_field": "item", "legacy_field": "item_code"},
        {"console_field": "spp_batch_number", "legacy_field": "spp_batch_number"},
        {"console_field": "gross_weight_kgs", "legacy_field": "gross_weight"},
        {"console_field": "net_weight_kgs", "legacy_field": "net_weight"},
        {"console_field": "move_to_cut_bit_warehouse", "legacy_field": "is_repack"},
        {"console_field": "cut_bit_batch", "legacy_field": "target_batch"},
        {"console_field": "source_warehouse", "legacy_field": "source_warehouse"},
        {"console_field": "target_warehouse", "legacy_field": "target_warehouse"},
    ]

    _upsert_mapping("BLANK_BIN_INWARD", "Blank Bin Inward", field_mappings)
    print("  ✅ BLANK_BIN_INWARD mapping seeded")


def seed_moulding_production_entry_mapping():
    """MOULDING_PRODUCTION_ENTRY → Moulding Production Entry (legacy doctype)

    MPE is the terminal production booking. The Legacy MPE doctype creates
    and submits its own Manufacturing Stock Entry in on_submit. The Bridge
    sync here is primarily for audit trail + idempotency.

    Key fields from Console CMPE → Legacy MPE:
      - scan_lot_number (barcode)
      - job_card (link to Job Card)
      - weight / compound
      - number_of_lifts / curing_time / no_of_running_cavities
      - batch_no (updated from SE after submit)
      - spp_batch_number (updated after submit)
    """
    field_mappings = [
        {"console_field": "scan_lot_number",    "legacy_field": "scan_lot_number"},
        {"console_field": "job_card",           "legacy_field": "job_card"},
        {"console_field": "moulding_date",      "legacy_field": "posting_date"},
        {"console_field": "weight",             "legacy_field": "fg_qty"},
        {"console_field": "compound",           "legacy_field": "compound"},
        {"console_field": "number_of_lifts",     "legacy_field": "number_of_lifts"},
        {"console_field": "no_of_running_cavities", "legacy_field": "no_of_running_cavities"},
        {"console_field": "curing_time",        "legacy_field": "curing_time"},
        {"console_field": "is_injection_moulding", "legacy_field": "is_injection_moulding"},
        {"console_field": "operator",           "legacy_field": "operator"},
        {"console_field": "supervisor_id",       "legacy_field": "supervisor_id"},
        {"console_field": "special_instructions", "legacy_field": "special_instructions"},
    ]

    _upsert_mapping("MOULDING_PRODUCTION_ENTRY", "Moulding Production Entry", field_mappings)
    print("  ✅ MOULDING_PRODUCTION_ENTRY mapping seeded")


def seed_compound_deviation_mapping():
    """COMPOUND_DEVIATION → Compound Inspection (legacy doctype)

    Field population is handled entirely by populate_compound_deviation_fields()
    in the Legacy Bridge (sync_api.py).  The mapping record itself only needs to
    exist with the correct legacy_doctype so the Bridge knows which doc to create.

    Key behaviour in the Bridge populate function:
      • scan_compound  ← mix_barcode  (NOT Ops SABB batch ID)
      • batch_no       ← resolved via SE Detail.spp_batch_number or SE Detail.mix_barcode
      • stock_id       ← SE Detail parent (Stock Entry name on Legacy)
      • source_warehouse ← U3-Store - SPP INDIA
      • quality_approver readings + approver ID set from deviation payload
    """
    _upsert_mapping(
        "COMPOUND_DEVIATION",
        "Compound Inspection",
        field_mappings=[],   # Bridge populate function handles all fields
        is_active=1,
    )
    print("  ✅ COMPOUND_DEVIATION mapping seeded")


def seed_ops_action_templates():
    """Seed/update the Console Payload Action templates for COMPOUND_INSPECTION.

    Fixes:
    - create_quality_inspection: adds actual QC readings, dynamic status, batch_no
    - transfer_to_store: uses transfer_qty (full batch minus sample) not sample_weight,
      and correctly uses s_warehouse/t_warehouse on item rows.
    """
    import json

    templates = [
        {
            "action_id": "transfer_to_store",
            "condition": "status == 'Accepted'",
            "payload_template": json.dumps({
                "doctype": "Stock Entry",
                "company": "{{config.company}}",
                "stock_entry_type": "Material Transfer",
                "from_warehouse": "{{from_warehouse}}",
                "to_warehouse": "{{to_warehouse}}",
                "__submit": True,
                "items": [{
                    "item_code": "{{compound_ref}}",
                    "batch_no": "{{batch_no}}",
                    "qty": "{{transfer_qty}}",
                    "s_warehouse": "{{from_warehouse}}",
                    "t_warehouse": "{{to_warehouse}}"
                }]
            })
        },
        {
            "action_id": "create_quality_inspection",
            "condition": None,
            "payload_template": json.dumps({
                "doctype": "Quality Inspection",
                "inspection_type": "In Process",
                "item_code": "{{compound_ref}}",
                "batch_no": "{{batch_no}}",
                "sample_size": "{{sample_weight}}",
                "inspected_by": "{{inspected_by}}",
                "status": "{{status}}",
                "retest_reason": "{{quality_inspection_data.retest_reason}}",
                "__submit": True,
                "readings": "{{quality_inspection_data.readings}}"
            })
        }
    ]

    for tpl in templates:
        rows = frappe.db.get_all(
            "Console Payload Action",
            filters={"parent": "COMPOUND_INSPECTION", "action_id": tpl["action_id"]},
            pluck="name"
        )
        if rows:
            values = {
                "payload_template": tpl["payload_template"]
            }
            if "condition" in tpl:
                values["condition"] = tpl["condition"]
                
            frappe.db.set_value(
                "Console Payload Action", rows[0],
                values,
                update_modified=False
            )
            print(f"  ✅ Updated action template: {tpl['action_id']}")
        else:
            print(f"  ⚠️  Action template not found, skipping: {tpl['action_id']}")

    # ── COMPOUND_DEVIATION templates ──
    deviation_templates = [
        {
            "action_id": "create_quality_inspection",
            "payload_template": json.dumps({
                "doctype": "Quality Inspection",
                "inspection_type": "In Process",
                "item_code": "{{compound_ref}}",
                "batch_no": "{{batch_no}}",
                "sample_size": "{{qty}}",
                "inspected_by": "{{operator_id}}",
                "status": "{{status}}",
                "deviation_reason": "{{quality_inspection_data.deviation_reason}}",
                "__submit": True
            })
        },
        {
            "action_id": "deviation_material_transfer",
            "payload_template": json.dumps({
                "doctype": "Stock Entry",
                "company": "{{config.company}}",
                "stock_entry_type": "Material Transfer",
                "from_warehouse": "{{from_warehouse}}",
                "to_warehouse": "{{to_warehouse}}",
                "__submit": True,
                "items": [{
                    "item_code": "{{compound_ref}}",
                    "batch_no": "{{batch_no}}",
                    "qty": "{{qty}}",
                    "s_warehouse": "{{from_warehouse}}",
                    "t_warehouse": "{{to_warehouse}}"
                }]
            })
        }
    ]

    for tpl in deviation_templates:
        rows = frappe.db.get_all(
            "Console Payload Action",
            filters={"parent": "COMPOUND_DEVIATION", "action_id": tpl["action_id"]},
            pluck="name"
        )
        if rows:
            frappe.db.set_value("Console Payload Action", rows[0], {"payload_template": tpl["payload_template"]}, update_modified=False)
            print(f"  ✅ Updated deviation action: {tpl['action_id']}")
        else:
            # Create if missing, since deviation had NO actions before
            doc = frappe.new_doc("Console Payload Action")
            doc.parent = "COMPOUND_DEVIATION"
            doc.parenttype = "Console Process Template"
            doc.parentfield = "actions"
            doc.action_id = tpl["action_id"]
            doc.payload_template = tpl["payload_template"]
            doc.save(ignore_permissions=True)
            print(f"  🆕 Created deviation action: {tpl['action_id']}")

    # ── BULK_CLIP_RELEASE actions ──
    # Clip retirement is NOT an Ops responsibility: the clip mappings live only on
    # Console (retired locally by bulk_release_clips) and on Legacy. There is no
    # Ops leg — the old ops_release action call_method'd a doctype+method that
    # don't exist on Ops and always failed.
    bcr_actions = [
        {
            "action_id": "legacy_sync",
            "condition": "target_system == 'Legacy'",
            "action_type": "call_method",
            "target_doctype": "Console Sheeting Clip",
            "payload_template": json.dumps({
                "process_type": "BULK_CLIP_RELEASE"
            })
        }
    ]
    # Drop any previously-seeded Ops clip-release action.
    frappe.db.sql("DELETE FROM `tabConsole Payload Action` WHERE parent='BULK_CLIP_RELEASE' AND action_id='ops_release'")

    for tpl in bcr_actions:
        rows = frappe.db.get_all(
            "Console Payload Action",
            filters={"parent": "BULK_CLIP_RELEASE", "action_id": tpl["action_id"]},
            pluck="name"
        )
        if rows:
            frappe.db.set_value("Console Payload Action", rows[0], {
                "payload_template": tpl["payload_template"],
                "condition": tpl["condition"],
                "method": tpl.get("method")
            }, update_modified=False)
            print(f"  ✅ Updated BCR action: {tpl['action_id']}")
        else:
            doc = frappe.new_doc("Console Payload Action")
            doc.parent = "BULK_CLIP_RELEASE"
            doc.parenttype = "Console Process Template"
            doc.parentfield = "actions"
            doc.action_id = tpl["action_id"]
            doc.action_type = tpl["action_type"]
            doc.target_doctype = tpl["target_doctype"]
            doc.condition = tpl["condition"]
            doc.payload_template = tpl["payload_template"]
            doc.method = tpl.get("method")
            doc.save(ignore_permissions=True)
            print(f"  🆕 Created BCR action: {tpl['action_id']}")

    # Clean up the old placeholder action if it exists
    frappe.db.sql("DELETE FROM `tabConsole Payload Action` WHERE parent='BULK_CLIP_RELEASE' AND action_id='bulk_release_clips'")


def seed_work_planning_mapping():
    """WORK_PLANNING → Work Planning (legacy doctype on spp15.local)"""

    field_mappings = [
        # Header fields
        {"console_field": "date",            "legacy_field": "date"},
        {"console_field": "shift_type",        "legacy_field": "shift_type"},
        {"console_field": "shift_series",      "legacy_field": "shift_series"},
        {"console_field": "shift_time",        "legacy_field": "shift_time"},
        {"console_field": "scan_supervisor",   "legacy_field": "scan_supervisor"},
        {"console_field": "supervisor_id",     "legacy_field": "supervisor_id"},
        {"console_field": "supervisor_name",   "legacy_field": "supervisor_name"},
        {"console_field": "is_add_on",         "legacy_field": "is_add_on"},
        # Child table: Console Work Plan Item → Work Plan Item
        {"is_child_table": 1, "child_table_fieldname": "items",
         "console_field": "items.item",          "legacy_field": "item"},
        {"is_child_table": 1, "child_table_fieldname": "items",
         "console_field": "items.work_station",   "legacy_field": "work_station"},
        {"is_child_table": 1, "child_table_fieldname": "items",
         "console_field": "items.mould",          "legacy_field": "mould"},
        {"is_child_table": 1, "child_table_fieldname": "items",
         "console_field": "items.bom",           "legacy_field": "bom"},
    ]

    _upsert_mapping("WORK_PLANNING", "Work Planning", field_mappings)
    print("  ✅ WORK_PLANNING mapping seeded")


def seed_inspection_entry_mapping():
    """INSPECTION_ENTRY → Inspection Entry (legacy doctype on spp15.local)

    Production family inspections (Line/Patrol/Lot) share the same legacy
    doctype. Field mapping from Console Inspection (Production family) to
    legacy Inspection Entry.

    Key fields: lot_no, inspection_type, inspected_qty_nos, rejected rows,
    total_rejected_qty / total_rejected_qty_kg.
    """

    field_mappings = [
        # --- Header fields ---
        {"console_field": "reference_id",      "legacy_field": "reference_id"},
        {"console_field": "lot_no",             "legacy_field": "lot_no"},
        {"console_field": "inspection_type",    "legacy_field": "inspection_type"},
        {"console_field": "posting_date",       "legacy_field": "posting_date"},
        {"console_field": "inspector_id",       "legacy_field": "inspector_id"},
        {"console_field": "inspector_name",      "legacy_field": "inspector_name"},
        {"console_field": "quality_approver_id","legacy_field": "quality_approver_id"},
        {"console_field": "quality_approver_name","legacy_field": "quality_approver_name"},

        # --- Quantity ---
        {"console_field": "total_inspected_qty", "legacy_field": "inspected_qty_nos"},
        {"console_field": "total_rejected_qty",  "legacy_field": "total_rejected_qty"},
        {"console_field": "total_rejected_qty",   "legacy_field": "total_rejected_qty_kg"},

        # --- Status / Disposition ---
        {"console_field": "status",      "legacy_field": "status"},
        {"console_field": "remarks",     "legacy_field": "remarks"},
        {"console_field": "cavity_no",   "legacy_field": "cavity_no"},

        # --- Job Card context (from validate_lot_number resolution) ---
        {"console_field": "job_card",    "legacy_field": "job_card"},
        {"console_field": "mould",       "legacy_field": "mould"},
        {"console_field": "item_code",   "legacy_field": "item_code"},
        {"console_field": "batch_no",    "legacy_field": "batch_no"},

        # --- Child table: readings (Defect rows) ---
        # Console Inspection Reading rows carry defect data for Production family
        {"is_child_table": 1, "child_table_fieldname": "items",
         "console_field": "readings.specification",    "legacy_field": "defect_type"},
        {"is_child_table": 1, "child_table_fieldname": "items",
         "console_field": "readings.reading_value",     "legacy_field": "rejected_nos"},
        {"is_child_table": 1, "child_table_fieldname": "items",
         "console_field": "readings.status",           "legacy_field": "defect_status"},
        {"is_child_table": 1, "child_table_fieldname": "items",
         "console_field": "readings.unit",             "legacy_field": "unit"},
    ]

    _upsert_mapping("INSPECTION_ENTRY", "Inspection Entry", field_mappings)
    print("  ✅ INSPECTION_ENTRY mapping seeded")
