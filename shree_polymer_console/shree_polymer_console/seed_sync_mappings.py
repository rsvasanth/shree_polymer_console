import frappe
from frappe import _

def seed_legacy_mappings():
    """
    Seed Legacy Sync Mapping records on the Console site.
    These mappings define how Console process payloads are transformed for the Legacy system.
    """
    mappings = [
        {
            "console_process_code": "MIXING_PROCESS",
            "legacy_doctype": "Delivery Challan Receipt",
            "is_active": 1,
            "field_mappings": [
                # Global fields (mapped from enriched config/metadata)
                {"console_field": "reference_id", "legacy_field": "reference_id"},
                {"console_field": "reference_id", "legacy_field": "dc_no"},
                {"console_field": "stock_entry_data.posting_date", "legacy_field": "dc_receipt_date"},
                {"console_field": "stock_entry_data.posting_time", "legacy_field": "mixing_time"},
                {"console_field": "config.source_warehouse", "legacy_field": "source_warehouse"},
                {"console_field": "config.operation", "legacy_field": "operation"},
                {"console_field": "config.scan_barcode", "legacy_field": "scan_barcode"},
                {"console_field": "metadata.produced_item", "legacy_field": "item_to_manufacture"},
                {"console_field": "metadata.item_group", "legacy_field": "inward_material_type"},
                {"console_field": None, "legacy_field": "is_internal_mixing", "default_value": 0},
                {"console_field": None, "legacy_field": "enter_manually", "default_value": 0},
                
                # Child Table fields (replicated from stock_entry_data.items)
                {"is_child_table": 1, "child_table_fieldname": "dc_items", "console_field": "stock_entry_data.items.item_code", "legacy_field": "item_code"},
                {"is_child_table": 1, "child_table_fieldname": "dc_items", "console_field": "stock_entry_data.items.qty", "legacy_field": "qty"},
                {"is_child_table": 1, "child_table_fieldname": "dc_items", "console_field": "stock_entry_data.items.batch_no", "legacy_field": "batch_no"},
                {"is_child_table": 1, "child_table_fieldname": "dc_items", "console_field": "stock_entry_data.items.spp_batch_number", "legacy_field": "spp_batch_no"},
                {"is_child_table": 1, "child_table_fieldname": "dc_items", "console_field": "stock_entry_data.items.mix_barcode", "legacy_field": "scan_barcode"},
                {"is_child_table": 1, "child_table_fieldname": "dc_items", "console_field": None, "legacy_field": "qty_uom", "default_value": "Kg"},
                
                # Grouping values (required by legacy DCR grouping logic in child rows)
                {"is_child_table": 1, "child_table_fieldname": "dc_items", "console_field": "reference_id", "legacy_field": "dc_no"},
                {"is_child_table": 1, "child_table_fieldname": "dc_items", "console_field": "config.operation", "legacy_field": "operation"},
                {"is_child_table": 1, "child_table_fieldname": "dc_items", "console_field": "metadata.produced_item", "legacy_field": "item_to_manufacture"}
            ]
        },
        {
            "console_process_code": "COMPOUND_INSPECTION",
            "legacy_doctype": "Delivery Challan Receipt",
            "is_active": 1,
            "field_mappings": [
                {"console_field": "reference_id", "legacy_field": "reference_id"},
                {"console_field": "reference_id", "legacy_field": "dc_no"},
                {"console_field": "inspection_date", "legacy_field": "dc_receipt_date"},
                {"console_field": "operation", "legacy_field": "operation"},
                {"console_field": "produced_item", "legacy_field": "item_to_manufacture"},
                {"console_field": "item_group", "legacy_field": "inward_material_type"},
                
                {"is_child_table": 1, "child_table_fieldname": "dc_items", "console_field": "items.item_code", "legacy_field": "item_code"},
                {"is_child_table": 1, "child_table_fieldname": "dc_items", "console_field": "items.qty", "legacy_field": "qty"},
                {"is_child_table": 1, "child_table_fieldname": "dc_items", "console_field": "items.batch_no", "legacy_field": "batch_no"},
                
                {"is_child_table": 1, "child_table_fieldname": "dc_items", "console_field": "reference_id", "legacy_field": "dc_no"},
                {"is_child_table": 1, "child_table_fieldname": "dc_items", "console_field": "operation", "legacy_field": "operation"},
                {"is_child_table": 1, "child_table_fieldname": "dc_items", "console_field": "produced_item", "legacy_field": "item_to_manufacture"}
            ]
        }
    ]

    for mapping in mappings:
        if frappe.db.exists("Legacy Sync Mapping", mapping["console_process_code"]):
            doc = frappe.get_doc("Legacy Sync Mapping", mapping["console_process_code"])
            doc.force_save = True
        else:
            doc = frappe.new_doc("Legacy Sync Mapping")
            doc.console_process_code = mapping["console_process_code"]
        
        doc.legacy_doctype = mapping["legacy_doctype"]
        doc.is_active = mapping["is_active"]
        doc.set("field_mappings", [])
        for row in mapping["field_mappings"]:
            doc.append("field_mappings", row)
        
        doc.save(ignore_permissions=True)
        print(f"Seeded mapping for {mapping['console_process_code']}")

    frappe.db.commit()

if __name__ == "__main__":
    seed_legacy_mappings()
