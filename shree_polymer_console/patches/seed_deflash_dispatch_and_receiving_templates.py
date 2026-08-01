"""Seed DEFLASH_DISPATCH + DEFLASH_RECEIVING Console Process Templates and
deactivate the legacy DEFLASHING stub.

The DEFLASHING template was a placeholder with no output_doctypes and no
proper actions — replaced now with two distinct operator-facing flows that
mirror the legacy Deflashing Despatch Entry / Deflashing Receipt Entry.

On the Ops side both flows create a Stock Entry (Material Transfer). On the
Legacy side both call_method into Legacy Sync Mapping which routes to the
respective legacy doctype's full creation logic (~500-800 lines each).
"""

import json

import frappe

from shree_polymer_console.shree_polymer_console.console_template_seeder import (
    upsert_template,
)


def _dispatch_template():
    return {
        "process_code": "DEFLASH_DISPATCH",
        "template_name": "Deflash Dispatch Entry",
        "process_category": "Production",
        "sequence": 60,
        "description": "Dispatch lots to deflashing vendor — moves stock from U2-Store to vendor warehouse",
        "icon": "package-x",
        "is_active": 1,
        "company": "Shree Polymer Products",
        "component_name": "DeflashDispatchEntry",
        "entry_role": "Deflashing Operator",
        "output_doctypes": "Console Deflash Dispatch Entry, Stock Entry",
        "sync_strategy": "Both (Parallel)",
        "warehouses": [
            {"purpose": "Source", "legacy_warehouse": "U2-Store - SPP INDIA", "ops_warehouse": "U2-Store - SPP"},
            {"purpose": "Target", "legacy_warehouse": "{{vendor_warehouse}}", "ops_warehouse": "{{vendor_warehouse}}"},
        ],
        "actions": [
            {
                "action_id": "ops_stock_entry",
                "action_type": "create_doc",
                "target_doctype": "Stock Entry",
                "condition": "target_system == 'Ops'",
                "payload_template": json.dumps({
                    "doctype": "Stock Entry",
                    "stock_entry_type": "Material Transfer",
                    "purpose": "Material Transfer",
                    "company": "{{config.company}}",
                    "posting_date": "{{entry_date}}",
                    "reference_doctype": "Console Deflash Dispatch Entry",
                    "reference_name": "{{reference_id}}",
                    "items": [{
                        "item_code": "{{item}}",
                        "qty": "{{qty}}",
                        "s_warehouse": "{{config.ops_source_warehouse}}",
                        "t_warehouse": "{{vendor_warehouse}}",
                        "batch_no": "{{batch_no}}",
                        "spp_batch_number": "{{spp_batch_no}}",
                    }],
                    "__submit": True,
                }),
            },
            {
                "action_id": "legacy_sync",
                "action_type": "call_method",
                "target_doctype": "Legacy Sync Mapping",
                "condition": "target_system == 'Legacy'",
                "payload_template": json.dumps({
                    "process_type": "DEFLASH_DISPATCH",
                    "reference_id": "{{reference_id}}",
                }),
            },
        ],
        "steps": [
            {"idx": 1, "label": "Scan Employee ID", "method": "validate_operator_role", "validations": "required_role IN ['Deflashing Operator', 'Production Supervisor']", "is_primary_input": 1, "output_mapping": "operator_id,operator_name"},
            {"idx": 2, "label": "Scan Deflashing Vendor", "settings": "{\"input_type\": \"scan\", \"required\": true}", "is_primary_input": 1, "output_mapping": "vendor_warehouse_id,vendor_warehouse"},
            {"idx": 3, "label": "Scan Lot Number", "method": "validate_lot_number", "validations": "{\"required\": true}", "is_primary_input": 1, "output_mapping": "lot_number,batch_no,spp_batch_no,item,job_card,source_warehouse,qty"},
            {"idx": 4, "label": "Confirm & Dispatch", "settings": "{\"trigger_button\": true}"},
        ],
    }


def _receiving_template():
    return {
        "process_code": "DEFLASH_RECEIVING",
        "template_name": "Deflash Receiving Entry",
        "process_category": "Production",
        "sequence": 61,
        "description": "Receive deflashed lots back from vendor — moves stock from vendor warehouse to U2-Store with variance tracking",
        "icon": "package-check",
        "is_active": 1,
        "company": "Shree Polymer Products",
        "component_name": "DeflashReceivingEntry",
        "entry_role": "Deflashing Operator",
        "output_doctypes": "Console Deflash Receiving Entry, Stock Entry",
        "sync_strategy": "Both (Parallel)",
        "warehouses": [
            {"purpose": "Source", "legacy_warehouse": "{{vendor_warehouse}}", "ops_warehouse": "{{vendor_warehouse}}"},
            {"purpose": "Target", "legacy_warehouse": "U2-Store - SPP INDIA", "ops_warehouse": "U2-Store - SPP"},
            {"purpose": "Scrap", "legacy_warehouse": "U3-Scrap - SPP INDIA", "ops_warehouse": "F1 - Scrap - SPP"},
        ],
        "actions": [
            {
                "action_id": "ops_stock_entry",
                "action_type": "create_doc",
                "target_doctype": "Stock Entry",
                "condition": "target_system == 'Ops'",
                "payload_template": json.dumps({
                    "doctype": "Stock Entry",
                    "stock_entry_type": "Material Transfer",
                    "purpose": "Material Transfer",
                    "company": "{{config.company}}",
                    "posting_date": "{{entry_date}}",
                    "reference_doctype": "Console Deflash Receiving Entry",
                    "reference_name": "{{reference_id}}",
                    "items": [{
                        "item_code": "{{item}}",
                        "qty": "{{product_weight}}",
                        "s_warehouse": "{{vendor_warehouse}}",
                        "t_warehouse": "{{config.ops_target_warehouse}}",
                        "batch_no": "{{batch_no}}",
                        "spp_batch_number": "{{spp_batch_no}}",
                    }],
                    "__submit": True,
                }),
            },
            {
                "action_id": "legacy_sync",
                "action_type": "call_method",
                "target_doctype": "Legacy Sync Mapping",
                "condition": "target_system == 'Legacy'",
                "payload_template": json.dumps({
                    "process_type": "DEFLASH_RECEIVING",
                    "reference_id": "{{reference_id}}",
                }),
            },
        ],
        "steps": [
            {"idx": 1, "label": "Scan Employee ID", "method": "validate_operator_role", "validations": "required_role IN ['Deflashing Operator', 'Production Supervisor']", "is_primary_input": 1, "output_mapping": "operator_id,operator_name"},
            {"idx": 2, "label": "Scan Deflashing Vendor", "settings": "{\"input_type\": \"scan\", \"required\": true}", "is_primary_input": 1, "output_mapping": "vendor_warehouse_id,vendor_warehouse"},
            {"idx": 3, "label": "Scan Lot Number", "method": "validate_lot_number", "validations": "{\"required\": true}", "is_primary_input": 1, "output_mapping": "lot_number,batch_no,spp_batch_no,item,dispatch_reference,qty_despatched_nos"},
            {"idx": 4, "label": "Product Weight (Kg)", "settings": "{\"input_type\": \"number\", \"required\": true}", "output_mapping": "product_weight"},
            {"idx": 5, "label": "Scrap Weight (Kg)", "settings": "{\"input_type\": \"number\", \"required\": true}", "output_mapping": "scrap_weight"},
            {"idx": 6, "label": "Confirm & Receive", "settings": "{\"trigger_button\": true}"},
        ],
    }


def execute():
    upsert_template("DEFLASH_DISPATCH", _dispatch_template())
    print("  [seed_deflash_*] DEFLASH_DISPATCH seeded")

    upsert_template("DEFLASH_RECEIVING", _receiving_template())
    print("  [seed_deflash_*] DEFLASH_RECEIVING seeded")

    # Deactivate the old DEFLASHING stub if it survived on this site.
    if frappe.db.exists("Console Process Template", "DEFLASHING"):
        frappe.db.set_value(
            "Console Process Template",
            "DEFLASHING",
            "is_active",
            0,
            update_modified=False,
        )
        print("  [seed_deflash_*] DEFLASHING stub deactivated")

    frappe.db.commit()
    print("  [seed_deflash_*] Done")
