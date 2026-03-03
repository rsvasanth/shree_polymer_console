"""
Console Legacy Mapping Seeder

Seeds all Legacy Sync Mapping records on the Console site.
These mappings tell the sync_handler how to transform Console payloads
into Legacy-compatible payloads before sending them to spp15.local.

Processes covered:
  - MIXING_PROCESS      → Delivery Challan Receipt
  - COMPOUND_INSPECTION → Compound Inspection (legacy doctype)
  - COMPOUND_DEVIATION  → (Ops Only — no legacy mapping needed)

Run: bench --site [site] execute \
     shree_polymer_console.shree_polymer_console.console_mapping_seeder.run
"""

import frappe


def run():
    print("🔧 Seeding Legacy Sync Mappings on Console site...")

    seed_mixing_process_mapping()
    seed_compound_inspection_mapping()

    frappe.db.commit()
    print("✅ Legacy Sync Mappings seeded!")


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
        # Derive inward_material_type from operation (Master Batch Mixing → Master Batch, Final Batch Mixing → Compound)
        {"console_field": "config.operation", "legacy_field": "inward_material_type",
         "value_map": inward_material_map, "default_value": "Compound"},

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

    _upsert_mapping("MIXING_PROCESS", "Delivery Challan Receipt", field_mappings)
    print("  ✅ MIXING_PROCESS mapping seeded")


def seed_compound_inspection_mapping():
    """COMPOUND_INSPECTION → Compound Inspection (legacy doctype)"""

    field_mappings = [
        # --- Header fields ---
        {"console_field": "context.scan_compound", "legacy_field": "scan_compound"},
        {"console_field": "context.scan_employee", "legacy_field": "scan_employee"},
        {"console_field": "context.compound_ref", "legacy_field": "compound_ref"},
        {"console_field": "context.posting_date", "legacy_field": "posting_date"},
        {"console_field": "context.sample_weight", "legacy_field": "qty"},
        {"console_field": "context.cavity_no", "legacy_field": "cavity_no"},
        {"console_field": "context.from_warehouse", "legacy_field": "source_warehouse"},

        # --- QC Readings ---
        {"console_field": "context.parameters[0].observed", "legacy_field": "hardness_observed"},
        {"console_field": "context.parameters[1].observed", "legacy_field": "sg_observed"},
        {"console_field": "context.parameters[2].observed", "legacy_field": "ts2_observed"},
        {"console_field": "context.parameters[3].observed", "legacy_field": "tc_90_observed"},

        # --- Quality Approver ---
        {"console_field": "context.status", "legacy_field": "quality_approver_readings"},
        {"console_field": "context.quality_approver", "legacy_field": "scan_quality_approver"},
    ]

    _upsert_mapping("COMPOUND_INSPECTION", "Compound Inspection", field_mappings)
    print("  ✅ COMPOUND_INSPECTION mapping seeded")


# NOTE: COMPOUND_DEVIATION has sync_strategy = "Ops Only" — no legacy mapping needed.
# If a mapping is ever needed in the future, add seed_compound_deviation_mapping() here.
