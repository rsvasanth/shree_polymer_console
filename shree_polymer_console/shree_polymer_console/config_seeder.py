"""
Console Configuration Seeder
Initializes Console Device Settings with default sync configurations.
"""

import frappe

def run():
    print("🔧 Initializing Console Device Settings...")
    seed_sync_configurations()
    frappe.db.commit()
    print("✅ Configuration setup complete!")

def seed_sync_configurations():
    """Seed default sync doctypes in Console Device Settings."""
    settings = frappe.get_single("Console Device Settings")
    
    # List of doctypes to sync with their priorities
    # Higher priority means it syncs first (dependencies)
    default_configs = [
        {"doctype": "Item Group", "priority": 100},
        {"doctype": "UOM", "priority": 95},
        {"doctype": "Warehouse", "priority": 90},
        {"doctype": "Item", "priority": 85},
        {"doctype": "Workstation", "priority": 80},
        {"doctype": "Operation", "priority": 75},
        {"doctype": "BOM", "priority": 70},
        {"doctype": "Employee", "priority": 65},
        {"doctype": "User", "priority": 60},
        {"doctype": "Quality Parameter", "priority": 55},
        {"doctype": "Quality Inspection Template", "priority": 50},
        {"doctype": "Quality Template Parameter", "priority": 45},
        {"doctype": "Batch", "priority": 40},
        {"doctype": "Shift Type", "priority": 35},
        {"doctype": "Asset", "priority": 30},
        {"doctype": "Blanking Bin", "priority": 28},
        {"doctype": "Mould Specification", "priority": 25},
        {"doctype": "Product Mould Definition", "priority": 24},
        {"doctype": "Press Mould Specification", "priority": 23},
        {"doctype": "Deflashing Vendor", "priority": 22},
        {"doctype": "Work Plan Item Target", "priority": 20},
        # SPP QC masters
        {"doctype": "SPP Defect Type", "priority": 54},
        {"doctype": "SPP Inspection Template", "priority": 53},
        {"doctype": "SPP Inspection Template Defect", "priority": 52},
        {"doctype": "Sheeting Clip", "priority": 38},
        # Transaction-like mirrors — sync after masters
        {"doctype": "Quality Inspection", "priority": 18},
        {"doctype": "SPP Material Receipt", "priority": 16},
    ]
    
    existing_doctypes = [d.sync_doctype for d in settings.sync_configurations]
    
    added_count = 0
    for config in default_configs:
        if config["doctype"] not in existing_doctypes:
            settings.append("sync_configurations", {
                "sync_doctype": config["doctype"],
                "sync_priority": config["priority"],
                "is_enabled": 1
            })
            added_count += 1
            print(f"  + Added sync config for: {config['doctype']}")
            
    if added_count > 0:
        settings.save(ignore_permissions=True)
        print(f"  ✅ Added {added_count} sync configurations")
    else:
        print("  ℹ️  All sync configurations already exist")

if __name__ == "__main__":
    run()
