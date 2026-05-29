"""Seed the INCOMING_INSPECTION Console Process Template on existing sites.

This template was added so operators can run inspection on deflashed material
returned from vendor (legacy `Inspection Entry` sub-type 'Incoming Inspection').
It reuses Console SPP QC Inspection on the Ops side and Legacy Sync Mapping's
INSPECTION_ENTRY route on the Legacy side — same infrastructure that already
serves Line / Patrol / Lot.

Calls the existing console_template_seeder.upsert_template helper with the
INCOMING_INSPECTION block so the patch stays in sync with the seeder source
of truth.
"""

import frappe


def execute():
    if frappe.db.exists("Console Process Template", "INCOMING_INSPECTION"):
        print("  [seed_incoming_inspection_template] INCOMING_INSPECTION already present — re-upserting from seeder")
    else:
        print("  [seed_incoming_inspection_template] Creating INCOMING_INSPECTION")

    # Re-import the seeder definitions and apply just this one template.
    from shree_polymer_console.shree_polymer_console.console_template_seeder import (
        upsert_template,
    )
    # The seeder builds its template dict inline inside its run() function;
    # rather than refactoring it, we re-construct just this template here
    # with the same shape. Keep in sync with console_template_seeder.py.
    import json

    template_data = {
        "process_code": "INCOMING_INSPECTION",
        "template_name": "Incoming Inspection",
        "process_category": "Quality",
        "sequence": 74,
        "description": "Inspection on deflashed material received back from vendor — defect count and rejection routing",
        "icon": "package-check",
        "is_active": 1,
        "company": "Shree Polymer Products",
        "component_name": "InspectionEntryEntry",
        "entry_role": "Quality Inspector",
        "output_doctypes": "Console SPP QC Inspection",
        "sync_strategy": "Both (Parallel)",
        "warehouses": [
            {
                "purpose": "Source",
                "legacy_warehouse": "U2-Store - SPP INDIA",
                "ops_warehouse": "U2-Store - SPP",
            },
            {
                "purpose": "Target",
                "condition": "status == 'Accepted'",
                "ops_warehouse": "U2-Store - SPP",
                "legacy_warehouse": "U2-Store - SPP INDIA",
            },
            {
                "purpose": "Scrap",
                "condition": "status == 'Rejected'",
                "ops_warehouse": "Moulding Rejection - SPP",
                "legacy_warehouse": "Moulding Rejection  - SPP INDIA",
            },
        ],
        "actions": [
            {
                "action_id": "legacy_sync",
                "action_type": "call_method",
                "target_doctype": "Legacy Sync Mapping",
                "condition": "target_system == 'Legacy'",
                "payload_template": json.dumps({
                    "process_type": "INSPECTION_ENTRY",
                    "reference_id": "{{reference_id}}",
                }),
            },
            {
                "action_id": "ops_sync",
                "action_type": "call_method",
                "target_doctype": "Console SPP QC Inspection",
                "condition": "target_system == 'Ops'",
                "payload_template": json.dumps({
                    "process_type": "INCOMING_INSPECTION",
                    "reference_id": "{{reference_id}}",
                }),
            },
        ],
        "steps": [
            {"idx": 1, "label": "Scan Employee ID", "method": "validate_operator_role", "validations": "required_role IN ['Quality Inspector', 'Quality Manager']", "is_primary_input": 1, "output_mapping": "operator_id,operator_name"},
            {"idx": 2, "label": "Scan Lot Number", "method": "validate_lot_number", "validations": "{\"required\": true}", "is_primary_input": 1, "output_mapping": "lot_no,job_card,item_code,production_item,mould,press"},
            {"idx": 3, "label": "Inspection Type", "output_mapping": "inspection_type", "settings": "{\"input_type\": \"select\", \"options\": [{\"label\": \"Incoming Inspection\", \"value\": \"INCOMING_INSPECTION\"}], \"required\": true}"},
            {"idx": 4, "label": "Enter Defects", "output_mapping": "items", "settings": "{\"input_type\": \"table\", \"columns\": [{\"field\": \"defect_type\", \"label\": \"Defect Type\"}, {\"field\": \"rejected_nos\", \"label\": \"Rejected Nos\"}, {\"field\": \"rejected_kg\", \"label\": \"Rejected Kg\"}]}"},
            {"idx": 5, "label": "Submit Inspection", "output_mapping": "status", "settings": "{\"trigger_button\": true}"},
        ],
        "is_inspection_type": 1,
        "inspection_family": "Production",
        "legacy_target_doctype": "Inspection Entry",
        "ops_target_doctype": "Console SPP QC Inspection",
        "validation_dispatch_method": "validate_production_inspection_business_rules",
        "ui_component_name": "InspectionEntryEntry",
    }

    upsert_template("INCOMING_INSPECTION", template_data)
    frappe.db.commit()
    print("  [seed_incoming_inspection_template] Done")
