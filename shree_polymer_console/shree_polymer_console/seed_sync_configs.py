import frappe

def initialize_sync_configs():
    settings = frappe.get_single("Console Device Settings")
    
    # Define standard doctypes to sync with their priorities
    # Higher priority means it syncs first (dependencies)
    default_configs = [
        {"sync_doctype": "Item Group", "sync_priority": 100},
        {"sync_doctype": "UOM", "sync_priority": 95},
        {"sync_doctype": "Warehouse", "sync_priority": 90},
        {"sync_doctype": "Item", "sync_priority": 85},
        {"sync_doctype": "Batch", "sync_priority": 82},
        {"sync_doctype": "Quality Parameter", "sync_priority": 80},
        {"sync_doctype": "Quality Inspection Template", "sync_priority": 75},
        {"sync_doctype": "Quality Template Parameter", "sync_priority": 70},
        {"sync_doctype": "Workstation", "sync_priority": 60},
        {"sync_doctype": "Operation", "sync_priority": 50},
        {"sync_doctype": "BOM", "sync_priority": 40},
        {"sync_doctype": "Employee", "sync_priority": 30},
        {"sync_doctype": "User", "sync_priority": 20}
    ]
    
    existing_doctypes = [d.sync_doctype for d in settings.sync_configurations]
    
    added = 0
    for config in default_configs:
        found = False
        for existing in settings.sync_configurations:
            if existing.sync_doctype == config["sync_doctype"]:
                if existing.sync_priority != config["sync_priority"]:
                    existing.sync_priority = config["sync_priority"]
                    added += 1 # Count as update
                found = True
                break
        
        if not found:
            settings.append("sync_configurations", {
                "sync_doctype": config["sync_doctype"],
                "sync_priority": config["sync_priority"],
                "is_enabled": 1
            })
            added += 1
            
    if added > 0:
        settings.save()
        frappe.db.commit()
        print(f"✅ Added {added} default sync configurations.")
    else:
        print("ℹ️ Sync configurations are already initialized.")

if __name__ == "__main__":
    initialize_sync_configs()
