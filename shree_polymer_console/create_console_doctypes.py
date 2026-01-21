"""
Script to create configuration-driven DocTypes for Shree Polymer Console
Run via: bench --site smartscreen.local execute shree_polymer_console.create_console_doctypes.main
"""

import frappe

def create_doctype(dt_dict):
    if frappe.db.exists("DocType", dt_dict["name"]):
        print(f"DocType {dt_dict['name']} already exists")
        return
    
    doc = frappe.get_doc(dt_dict)
    doc.insert(ignore_permissions=True)
    print(f"✅ Created {dt_dict['name']}")

def main():
    module = "Shree Polymer Console"

    # --- CHILD TABLES FIRST ---

    # 1. Console Process Step (Child Table for Template)
    create_doctype({
        "doctype": "DocType",
        "name": "Console Process Step",
        "module": module,
        "istable": 1,
        "fields": [
            {"fieldname": "step_id", "fieldtype": "Data", "label": "Step ID", "reqd": 1, "in_list_view": 1},
            {"fieldname": "step_label", "fieldtype": "Data", "label": "Step Label", "reqd": 1, "in_list_view": 1},
            {"fieldname": "step_type", "fieldtype": "Select", "label": "Step Type", "options": "User Input\nData Fetch\nDerived\nAPI Call", "in_list_view": 1},
            {"fieldname": "field_name", "fieldtype": "Data", "label": "Field Name"},
            {"fieldname": "field_type", "fieldtype": "Select", "label": "Field Type", "options": "Text\nNumber\nBarcode\nSelect\nTable"},
            {"fieldname": "is_required", "fieldtype": "Check", "label": "Is Required"},
            {"fieldname": "validation_rule", "fieldtype": "Code", "label": "Validation Rule"},
            {"fieldname": "data_source", "fieldtype": "Select", "label": "Data Source", "options": "User\nMaster Data\nConfig\nPrevious Step"},
            {"fieldname": "source_reference", "fieldtype": "Data", "label": "Source Reference"},
            {"fieldname": "default_value", "fieldtype": "Data", "label": "Default Value"},
        ]
    })

    # 2. Console Payload Action (Child Table for Template)
    create_doctype({
        "doctype": "DocType",
        "name": "Console Payload Action",
        "module": module,
        "istable": 1,
        "fields": [
            {"fieldname": "action_id", "fieldtype": "Data", "label": "Action ID", "reqd": 1, "in_list_view": 1},
            {"fieldname": "action_type", "fieldtype": "Select", "label": "Action Type", "options": "create_doc\nsubmit_doc\nmake_mapped_doc\nupdate_doc", "in_list_view": 1},
            {"fieldname": "target_doctype", "fieldtype": "Data", "label": "Target DocType", "in_list_view": 1},
            {"fieldname": "payload_template", "fieldtype": "Code", "label": "Payload Template (JSON)"},
            {"fieldname": "depends_on", "fieldtype": "Data", "label": "Depends On (Action ID)"},
            {"fieldname": "error_handling", "fieldtype": "Select", "label": "Error Handling", "options": "Halt\nContinue\nRetry"},
        ]
    })

    # 3. Console Warehouse Mapping (Child Table for Config)
    create_doctype({
        "doctype": "DocType",
        "name": "Console Warehouse Mapping",
        "module": module,
        "istable": 1,
        "fields": [
            {"fieldname": "source_type", "fieldtype": "Select", "label": "Source Type", "options": "Raw Material\nWIP\nFinished Goods", "in_list_view": 1},
            {"fieldname": "source_warehouse", "fieldtype": "Link", "label": "Source Warehouse", "options": "Console Warehouse", "in_list_view": 1},
            {"fieldname": "target_warehouse", "fieldtype": "Link", "label": "Target Warehouse", "options": "Console Warehouse", "in_list_view": 1},
            {"fieldname": "auto_apply", "fieldtype": "Check", "label": "Auto Apply"},
        ]
    })

    # 4. Console Workstation Mapping (Child Table for Config)
    create_doctype({
        "doctype": "DocType",
        "name": "Console Workstation Mapping",
        "module": module,
        "istable": 1,
        "fields": [
            {"fieldname": "material_type", "fieldtype": "Select", "label": "Material Type", "options": "Compound\nMaster Batch\nFinished Goods", "in_list_view": 1},
            {"fieldname": "item_group", "fieldtype": "Link", "label": "Item Group", "options": "Console Item Group", "in_list_view": 1},
            {"fieldname": "workstation", "fieldtype": "Link", "label": "Workstation", "options": "Console Workstation", "in_list_view": 1},
        ]
    })

    # 5. Console Default Value (Child Table for Config)
    create_doctype({
        "doctype": "DocType",
        "name": "Console Default Value",
        "module": module,
        "istable": 1,
        "fields": [
            {"fieldname": "field_name", "fieldtype": "Data", "label": "Field Name", "in_list_view": 1},
            {"fieldname": "default_value", "fieldtype": "Data", "label": "Default Value", "in_list_view": 1},
            {"fieldname": "derive_logic", "fieldtype": "Code", "label": "Derive Logic (Python)"},
        ]
    })

    # 6. Console Instance Data (Child Table for Instance)
    create_doctype({
        "doctype": "DocType",
        "name": "Console Instance Data",
        "module": module,
        "istable": 1,
        "fields": [
            {"fieldname": "field_name", "fieldtype": "Data", "label": "Field Name", "in_list_view": 1},
            {"fieldname": "field_value", "fieldtype": "Long Text", "label": "Field Value (JSON)", "in_list_view": 1},
            {"fieldname": "source", "fieldtype": "Select", "label": "Source", "options": "User Input\nDerived\nConfig", "in_list_view": 1},
        ]
    })

    # --- PARENT DOCTYPES ---

    # 7. Console Process Template
    create_doctype({
        "doctype": "DocType",
        "name": "Console Process Template",
        "module": module,
        "naming_rule": "By fieldname",
        "autoname": "field:process_code",
        "fields": [
            {"fieldname": "process_code", "fieldtype": "Data", "label": "Process Code", "reqd": 1, "unique": 1},
            {"fieldname": "template_name", "fieldtype": "Data", "label": "Template Name", "reqd": 1},
            {"fieldname": "description", "fieldtype": "Text", "label": "Description"},
            {"fieldname": "icon", "fieldtype": "Data", "label": "Icon (Lucide)"},
            {"fieldname": "is_active", "fieldtype": "Check", "label": "Is Active", "default": "1"},
            {"fieldname": "steps", "fieldtype": "Table", "label": "Steps", "options": "Console Process Step"},
            {"fieldname": "actions", "fieldtype": "Table", "label": "Actions", "options": "Console Payload Action"},
        ]
    })

    # 8. Console Process Config
    create_doctype({
        "doctype": "DocType",
        "name": "Console Process Config",
        "module": module,
        "fields": [
            {"fieldname": "config_name", "fieldtype": "Data", "label": "Config Name", "reqd": 1, "unique": 1},
            {"fieldname": "process_template", "fieldtype": "Link", "label": "Process Template", "options": "Console Process Template", "reqd": 1},
            {"fieldname": "is_default", "fieldtype": "Check", "label": "Is Default"},
            {"fieldname": "enabled", "fieldtype": "Check", "label": "Enabled", "default": "1"},
            {"fieldname": "warehouse_mappings", "fieldtype": "Table", "label": "Warehouse Mappings", "options": "Console Warehouse Mapping"},
            {"fieldname": "workstation_mappings", "fieldtype": "Table", "label": "Workstation Mappings", "options": "Console Workstation Mapping"},
            {"fieldname": "default_values", "fieldtype": "Table", "label": "Default Values", "options": "Console Default Value"},
            {"fieldname": "naming_series", "fieldtype": "Data", "label": "Naming Series"},
        ]
    })

    # 9. Console Process Instance
    create_doctype({
        "doctype": "DocType",
        "name": "Console Process Instance",
        "module": module,
        "autoname": "format:INST-.YYYY.-.#####",
        "fields": [
            {"fieldname": "process_template", "fieldtype": "Link", "label": "Process Template", "options": "Console Process Template", "reqd": 1, "in_list_view": 1},
            {"fieldname": "process_config", "fieldtype": "Link", "label": "Process Config", "options": "Console Process Config", "in_list_view": 1},
            {"fieldname": "reference_doctype", "fieldtype": "Data", "label": "Reference DocType"},
            {"fieldname": "reference_docname", "fieldtype": "Data", "label": "Reference DocName"},
            {"fieldname": "status", "fieldtype": "Select", "label": "Status", "options": "Draft\nIn Progress\nCompleted\nFailed\nQueued", "default": "Draft", "in_list_view": 1},
            {"fieldname": "instance_data", "fieldtype": "Table", "label": "Instance Data", "options": "Console Instance Data"},
            {"fieldname": "generated_payload", "fieldtype": "Long Text", "label": "Generated Payload (JSON)"},
            {"fieldname": "submission_status", "fieldtype": "Select", "label": "Submission Status", "options": "Pending\nSubmitted\nSuccess\nError"},
            {"fieldname": "ops_response", "fieldtype": "Long Text", "label": "Ops Response"},
            {"fieldname": "error_log", "fieldtype": "Text", "label": "Error Log"},
            {"fieldname": "retry_count", "fieldtype": "Int", "label": "Retry Count", "default": "0"},
            {"fieldname": "created_at", "fieldtype": "Datetime", "label": "Created At", "default": "now"},
            {"fieldname": "completed_at", "fieldtype": "Datetime", "label": "Completed At"}
        ]
    })

    # 10. Console Device Settings (Single)
    create_doctype({
        "doctype": "DocType",
        "name": "Console Device Settings",
        "module": module,
        "issingle": 1,
        "fields": [
            {"fieldname": "device_id", "fieldtype": "Data", "label": "Device ID", "unique": 1},
            {"fieldname": "device_name", "fieldtype": "Data", "label": "Device Name"},
            {"fieldname": "ops_site_url", "fieldtype": "Data", "label": "Ops Site URL"},
            {"fieldname": "ops_api_key", "fieldtype": "Password", "label": "API Key"},
            {"fieldname": "ops_api_secret", "fieldtype": "Password", "label": "API Secret"},
            {"fieldname": "auto_sync_enabled", "fieldtype": "Check", "label": "Auto Sync Enabled", "default": "1"},
            {"fieldname": "sync_interval_minutes", "fieldtype": "Int", "label": "Sync Interval (Minutes)", "default": "60"},
            {"fieldname": "last_sync_time", "fieldtype": "Datetime", "label": "Last Sync Time", "read_only": 1},
            {"fieldname": "default_printer", "fieldtype": "Data", "label": "Default Printer Name"},
            {"fieldname": "printer_ip", "fieldtype": "Data", "label": "Printer IP"},
            {"fieldname": "offline_mode", "fieldtype": "Check", "label": "Offline Mode"}
        ]
    })

    print("\n✅ Done creating configuration-driven DocTypes.")

if __name__ == "__main__":
    main()
