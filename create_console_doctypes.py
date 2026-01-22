"""
Console App DocTypes Creation Script
Run via: bench --site smartscreen.local console < create_console_doctypes.py
"""

import frappe
from frappe.custom.doctype.custom_field.custom_field import create_custom_fields

def create_console_device_settings():
    """Create Console Device Settings (Single DocType)"""
    if frappe.db.exists("DocType", "Console Device Settings"):
        print("Console Device Settings already exists")
        return
    
    doc = frappe.get_doc({
        "doctype": "DocType",
        "name": "Console Device Settings",
        "module": "Shree Polymer Console",
        "issingle": 1,
        "is_submittable": 0,
        "track_changes": 1,
        "fields": [
            {"fieldname": "device_info_section", "fieldtype": "Section Break", "label": "Device Information"},
            {"fieldname": "device_id", "fieldtype": "Data", "label": "Device ID", "reqd": 1, "unique": 1},
            {"fieldname": "device_name", "fieldtype": "Data", "label": "Device Name", "reqd": 1},
            
            {"fieldname": "column_break_1", "fieldtype": "Column Break"},
            
            {"fieldname": "ops_connection_section", "fieldtype": "Section Break", "label": "Ops App Connection"},
            {"fieldname": "ops_site_url", "fieldtype": "Data", "label": "Ops Site URL", "reqd": 1},
            {"fieldname": "ops_api_key", "fieldtype": "Password", "label": "API Key"},
            {"fieldname": "ops_api_secret", "fieldtype": "Password", "label": "API Secret"},
            {"fieldname": "test_connection", "fieldtype": "Button", "label": "Test Connection"},
            
            {"fieldname": "column_break_2", "fieldtype": "Column Break"},
            
            {"fieldname": "sync_settings_section", "fieldtype": "Section Break", "label": "Sync Settings"},
            {"fieldname": "auto_sync_enabled", "fieldtype": "Check", "label": "Auto Sync Enabled", "default": "1"},
            {"fieldname": "sync_interval_minutes", "fieldtype": "Int", "label": "Sync Interval (Minutes)", "default": "60"},
            {"fieldname": "last_sync_time", "fieldtype": "Datetime", "label": "Last Sync Time", "read_only": 1},
            
            {"fieldname": "printer_section", "fieldtype": "Section Break", "label": "Printer Settings"},
            {"fieldname": "default_printer", "fieldtype": "Data", "label": "Default Printer"},
            {"fieldname": "printer_ip", "fieldtype": "Data", "label": "Printer IP Address"},
            
            {"fieldname": "column_break_3", "fieldtype": "Column Break"},
            {"fieldname": "offline_mode", "fieldtype": "Check", "label": "Offline Mode"},
        ]
    })
    doc.insert()
    print("✅ Created Console Device Settings")

def create_console_process_template():
    """Create Console Process Template"""
    if frappe.db.exists("DocType", "Console Process Template"):
        print("Console Process Template already exists")
        return
    
    doc = frappe.get_doc({
        "doctype": "DocType",
        "name": "Console Process Template",
        "module": "Shree Polymer Console",
        "naming_rule": "By fieldname",
        "autoname": "field:process_code",
        "track_changes": 1,
        "fields": [
            {"fieldname": "process_code", "fieldtype": "Data", "label": "Process Code", "reqd": 1, "unique": 1},
            {"fieldname": "template_name", "fieldtype": "Data", "label": "Template Name", "reqd": 1},
            {"fieldname": "description", "fieldtype": "Text", "label": "Description"},
            {"fieldname": "icon", "fieldtype": "Data", "label": "Icon (Lucide)"},
            {"fieldname": "is_active", "fieldtype": "Check", "label": "Is Active", "default": "1"},
            
            {"fieldname": "steps_section", "fieldtype": "Section Break", "label": "Process Steps"},
            {"fieldname": "steps", "fieldtype": "Table", "label": "Steps", "options": "Console Process Step"},
            
            {"fieldname": "actions_section", "fieldtype": "Section Break", "label": "Payload Actions"},
            {"fieldname": "actions", "fieldtype": "Table", "label": "Actions", "options": "Console Payload Action"},
        ]
    })
    doc.insert()
    print("✅ Created Console Process Template")
    
    # Create child table: Console Process Step
    step_doc = frappe.get_doc({
        "doctype": "DocType",
        "name": "Console Process Step",
        "module": "Shree Polymer Console",
        "istable": 1,
        "fields": [
            {"fieldname": "step_id", "fieldtype": "Data", "label": "Step ID", "reqd": 1, "in_list_view": 1},
            {"fieldname": "step_label", "fieldtype": "Data", "label": "Step Label", "reqd": 1, "in_list_view": 1},
            {"fieldname": "step_type", "fieldtype": "Select", "label": "Step Type", "options": "User Input\\nData Fetch\\nDerived\\nAPI Call", "in_list_view": 1},
            {"fieldname": "field_name", "fieldtype": "Data", "label": "Field Name"},
            {"fieldname": "field_type", "fieldtype": "Select", "label": "Field Type", "options": "Text\\nNumber\\nBarcode\\nSelect\\nTable"},
            {"fieldname": "is_required", "fieldtype": "Check", "label": "Is Required"},
            {"fieldname": "validation_rule", "fieldtype": "Code", "label": "Validation Rule"},
            {"fieldname": "data_source", "fieldtype": "Select", "label": "Data Source", "options": "User\\nMaster Data\\nConfig\\nPrevious Step"},
            {"fieldname": "source_reference", "fieldtype": "Data", "label": "Source Reference"},
            {"fieldname": "default_value", "fieldtype": "Data", "label": "Default Value"},
        ]
    })
    step_doc.insert()
    print("✅ Created Console Process Step")
    
    # Create child table: Console Payload Action
    action_doc = frappe.get_doc({
        "doctype": "DocType",
        "name": "Console Payload Action",
        "module": "Shree Polymer Console",
        "istable": 1,
        "fields": [
            {"fieldname": "action_id", "fieldtype": "Data", "label": "Action ID", "reqd": 1, "in_list_view": 1},
            {"fieldname": "action_type", "fieldtype": "Select", "label": "Action Type", "options": "create_doc\\nsubmit_doc\\nmake_mapped_doc\\nupdate_doc", "in_list_view": 1},
            {"fieldname": "target_doctype", "fieldtype": "Data", "label": "Target DocType", "in_list_view": 1},
            {"fieldname": "payload_template", "fieldtype": "Code", "label": "Payload Template (JSON)"},
            {"fieldname": "depends_on", "fieldtype": "Data", "label": "Depends On (Action ID)"},
            {"fieldname": "error_handling", "fieldtype": "Select", "label": "Error Handling", "options": "Halt\\nContinue\\nRetry"},
        ]
    })
    action_doc.insert()
    print("✅ Created Console Payload Action")

def create_console_process_config():
    """Create Console Process Config"""
    if frappe.db.exists("DocType", "Console Process Config"):
        print("Console Process Config already exists")
        return
    
    doc = frappe.get_doc({
        "doctype": "DocType",
        "name": "Console Process Config",
        "module": "Shree Polymer Console",
        "track_changes": 1,
        "fields": [
            {"fieldname": "config_name", "fieldtype": "Data", "label": "Config Name", "reqd": 1, "unique": 1},
            {"fieldname": "process_template", "fieldtype": "Link", "label": "Process Template", "options": "Console Process Template", "reqd": 1},
            {"fieldname": "is_default", "fieldtype": "Check", "label": "Is Default"},
            {"fieldname": "company", "fieldtype": "Link", "label": "Company", "options": "Company"},
            {"fieldname": "enabled", "fieldtype": "Check", "label": "Enabled", "default": "1"},
            
            {"fieldname": "warehouse_mappings_section", "fieldtype": "Section Break", "label": "Warehouse Mappings"},
            {"fieldname": "warehouse_mappings", "fieldtype": "Table", "label": "Warehouse Mappings", "options": "Console Warehouse Mapping"},
            
            {"fieldname": "workstation_mappings_section", "fieldtype": "Section Break", "label": "Workstation Mappings"},
            {"fieldname": "workstation_mappings", "fieldtype": "Table", "label": "Workstation Mappings", "options": "Console Workstation Mapping"},
            
            {"fieldname": "defaults_section", "fieldtype": "Section Break", "label": "Default Values"},
            {"fieldname": "default_values", "fieldtype": "Table", "label": "Default Values", "options": "Console Default Value"},
            {"fieldname": "naming_series", "fieldtype": "Data", "label": "Naming Series"},
        ]
    })
    doc.insert()
    print("✅ Created Console Process Config")
    
    # Child tables
    warehouse_mapping = frappe.get_doc({
        "doctype": "DocType",
        "name": "Console Warehouse Mapping",
        "module": "Shree Polymer Console",
        "istable": 1,
        "fields": [
            {"fieldname": "source_type", "fieldtype": "Select", "label": "Source Type", "options": "Raw Material\\nWIP\\nFinished Goods", "in_list_view": 1},
            {"fieldname": "source_warehouse", "fieldtype": "Link", "label": "Source Warehouse", "options": "Warehouse", "in_list_view": 1},
            {"fieldname": "target_warehouse", "fieldtype": "Link", "label": "Target Warehouse", "options": "Warehouse", "in_list_view": 1},
            {"fieldname": "auto_apply", "fieldtype": "Check", "label": "Auto Apply"},
        ]
    })
    warehouse_mapping.insert()
    print("✅ Created Console Warehouse Mapping")
    
    workstation_mapping = frappe.get_doc({
        "doctype": "DocType",
        "name": "Console Workstation Mapping",
        "module": "Shree Polymer Console",
        "istable": 1,
        "fields": [
            {"fieldname": "material_type", "fieldtype": "Select", "label": "Material Type", "options": "Compound\\nMaster Batch\\nFinished Goods", "in_list_view": 1},
            {"fieldname": "item_group", "fieldtype": "Link", "label": "Item Group", "options": "Item Group", "in_list_view": 1},
            {"fieldname": "workstation", "fieldtype": "Link", "label": "Workstation", "options": "Workstation", "in_list_view": 1},
        ]
    })
    workstation_mapping.insert()
    print("✅ Created Console Workstation Mapping")
    
    default_value = frappe.get_doc({
        "doctype": "DocType",
        "name": "Console Default Value",
        "module": "Shree Polymer Console",
        "istable": 1,
        "fields": [
            {"fieldname": "field_name", "fieldtype": "Data", "label": "Field Name", "in_list_view": 1},
            {"fieldname": "default_value", "fieldtype": "Data", "label": "Default Value", "in_list_view": 1},
            {"fieldname": "derive_logic", "fieldtype": "Code", "label": "Derive Logic (Python)"},
        ]
    })
    default_value.insert()
    print("✅ Created Console Default Value")

def create_console_process_instance():
    """Create Console Process Instance"""
    if frappe.db.exists("DocType", "Console Process Instance"):
        print("Console Process Instance already exists")
        return
    
    doc = frappe.get_doc({
        "doctype": "DocType",
        "name": "Console Process Instance",
        "module": "Shree Polymer Console",
        "autoname": "format:INST-{YYYY}-{#####}",
        "track_changes": 1,
        "fields": [
            {"fieldname": "instance_id", "fieldtype": "Data", "label": "Instance ID", "read_only": 1},
            {"fieldname": "process_template", "fieldtype": "Link", "label": "Process Template", "options": "Console Process Template", "reqd": 1},
            {"fieldname": "process_config", "fieldtype": "Link", "label": "Process Config", "options": "Console Process Config"},
            {"fieldname": "reference_doctype", "fieldtype": "Data", "label": "Reference DocType"},
            {"fieldname": "reference_docname", "fieldtype": "Dynamic Link", "label": "Reference DocName", "options": "reference_doctype"},
            {"fieldname": "status", "fieldtype": "Select", "label": "Status", "options": "Draft\\nIn Progress\\nCompleted\\nFailed\\nQueued", "default": "Draft"},
            
            {"fieldname": "column_break_1", "fieldtype": "Column Break"},
            {"fieldname": "created_at", "fieldtype": "Datetime", "label": "Created At", "default": "now"},
            {"fieldname": "completed_at", "fieldtype": "Datetime", "label": "Completed At"},
            
            {"fieldname": "data_section", "fieldtype": "Section Break", "label": "Instance Data"},
            {"fieldname": "instance_data", "fieldtype": "Table", "label": "Instance Data", "options": "Console Instance Data"},
            
            {"fieldname": "payload_section", "fieldtype": "Section Break", "label": "Payload"},
            {"fieldname": "generated_payload", "fieldtype": "Long Text", "label": "Generated Payload (JSON)"},
            
            {"fieldname": "submission_section", "fieldtype": "Section Break", "label": "Submission"},
            {"fieldname": "submission_status", "fieldtype": "Select", "label": "Submission Status", "options": "Pending\\nSubmitted\\nSuccess\\nError"},
            {"fieldname": "ops_response", "fieldtype": "Long Text", "label": "Ops Response"},
            {"fieldname": "error_log", "fieldtype": "Text", "label": "Error Log"},
            {"fieldname": "retry_count", "fieldtype": "Int", "label": "Retry Count", "default": "0"},
        ]
    })
    doc.insert()
    print("✅ Created Console Process Instance")
    
    # Child table
    instance_data = frappe.get_doc({
        "doctype": "DocType",
        "name": "Console Instance Data",
        "module": "Shree Polymer Console",
        "istable": 1,
        "fields": [
            {"fieldname": "field_name", "fieldtype": "Data", "label": "Field Name", "in_list_view": 1},
            {"fieldname": "field_value", "fieldtype": "Long Text", "label": "Field Value (JSON)", "in_list_view": 1},
            {"fieldname": "source", "fieldtype": "Select", "label": "Source", "options": "User Input\\nDerived\\nConfig", "in_list_view": 1},
        ]
    })
    instance_data.insert()
    print("✅ Created Console Instance Data")

def create_console_master_data():
    """Create Console Master Data"""
    if frappe.db.exists("DocType", "Console Master Data"):
        print("Console Master Data already exists")
        return
    
    doc = frappe.get_doc({
        "doctype": "DocType",
        "name": "Console Master Data",
        "module": "Shree Polymer Console",
        "track_changes": 0,
        "permissions": [{"role": "System Manager", "read": 1, "write": 1, "create": 1, "delete": 1}],
        "fields": [
            {"fieldname": "cache_key", "fieldtype": "Data", "label": "Cache Key", "reqd": 1, "in_list_view": 1},
            {"fieldname": "cache_type", "fieldtype": "Select", "label": "Cache Type", "options": "Item\\nWarehouse\\nWorkstation\\nUser\\nDelivery Note\\nBOM", "reqd": 1, "in_list_view": 1},
            {"fieldname": "cache_data", "fieldtype": "Long Text", "label": "Cache Data (JSON)"},
            {"fieldname": "last_synced", "fieldtype": "Datetime", "label": "Last Synced", "in_list_view": 1},
            {"fieldname": "sync_hash", "fieldtype": "Data", "label": "Sync Hash (MD5)"},
            {"fieldname": "is_active", "fieldtype": "Check", "label": "Is Active", "default": "1"},
            {"fieldname": "company", "fieldtype": "Link", "label": "Company", "options": "Company"},
        ]
    })
    doc.insert()
    
    # Create index
    frappe.db.sql("""
        CREATE UNIQUE INDEX IF NOT EXISTS idx_cache_type_key 
        ON `tabConsole Master Data` (cache_type, cache_key)
    """)
    
    print("✅ Created Console Master Data")

def apply_permissions():
    """Apply default permissions to existing console DocTypes"""
    console_doctypes = [
        "Console Device Settings",
        "Console Process Template",
        "Console Process Config",
        "Console Process Instance",
        "Console Master Data",
        "Console Item",
        "Console Warehouse",
        "Console User",
        "Console Employee",
        "Console BOM",
        "Console UOM",
        "Console Item Group",
        "Console Workstation",
        "Console Operation"
    ]
    
    for dt in console_doctypes:
        if frappe.db.exists("DocType", dt):
            doc = frappe.get_doc("DocType", dt)
            if not doc.permissions:
                doc.append("permissions", {
                    "role": "System Manager",
                    "read": 1, "write": 1, "create": 1, "delete": 1, "export": 1, "import": 1, "report": 1, "select": 1
                })
                doc.append("permissions", {
                    "role": "Administrator",
                    "read": 1, "write": 1, "create": 1, "delete": 1, "export": 1, "import": 1, "report": 1, "select": 1
                })
                doc.save()
                print(f"✅ Applied permissions to {dt}")

if __name__ == "__main__":
    frappe.init(site="smartscreen.local")
    frappe.connect()
    
    try:
        print("\\n🚀 Creating Console App DocTypes...\\n")
        
        create_console_device_settings()
        create_console_process_template()
        create_console_process_config()
        create_console_process_instance()
        create_console_master_data()
        apply_permissions()
        
        frappe.db.commit()
        print("\\n✅ All DocTypes created successfully!")
        
    except Exception as e:
        frappe.db.rollback()
        print(f"\\n❌ Error: {str(e)}")
        import traceback
        traceback.print_exc()
    finally:
        frappe.destroy()
