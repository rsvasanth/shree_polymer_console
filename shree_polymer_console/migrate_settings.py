import frappe

def migrate_to_unified_settings():
    """
    Migrate settings from Console Stock Settings to Console Device Settings.
    This is a one-time migration script for Phase 1: Unification.
    """
    print("Starting settings migration...")
    
    try:
        # Check if Console Stock Settings exists
        if not frappe.db.exists("DocType", "Console Stock Settings"):
            print("Console Stock Settings DocType not found. Skipping migration.")
            return
        
        stock_settings = frappe.get_single("Console Stock Settings")
        device_settings = frappe.get_single("Console Device Settings")
        
        # Migrate fields if they exist in stock settings
        migrated_fields = []
        
        if hasattr(stock_settings, 'ops_site_url') and stock_settings.ops_site_url:
            device_settings.ops_site_url = stock_settings.ops_site_url
            migrated_fields.append("ops_site_url")
        
        if hasattr(stock_settings, 'ops_api_key') and stock_settings.ops_api_key:
            device_settings.ops_api_key = stock_settings.ops_api_key
            migrated_fields.append("ops_api_key")
        
        if hasattr(stock_settings, 'ops_api_secret') and stock_settings.ops_api_secret:
            device_settings.ops_api_secret = stock_settings.ops_api_secret
            migrated_fields.append("ops_api_secret")
        
        if hasattr(stock_settings, 'is_sync_enabled'):
            device_settings.is_sync_enabled = stock_settings.is_sync_enabled
            migrated_fields.append("is_sync_enabled")
        else:
            # Default to enabled if field doesn't exist
            device_settings.is_sync_enabled = 1
        
        if migrated_fields:
            device_settings.save(ignore_permissions=True)
            frappe.db.commit()
            print(f"Successfully migrated fields: {', '.join(migrated_fields)}")
        else:
            print("No fields to migrate.")
        
        print("Migration completed successfully!")
        
    except Exception as e:
        print(f"Migration failed: {str(e)}")
        frappe.db.rollback()
        raise

if __name__ == "__main__":
    migrate_to_unified_settings()
