
import frappe

def update_stock_settings():
    print("Updating Console Stock Settings...")
    try:
        settings = frappe.get_single("Console Stock Settings")
        settings.ops_site_url = "http://spp15.local"
        settings.ops_api_key = "f795f73cccd7879"
        settings.ops_api_secret = "cf42b4d097ca14d"
        settings.is_sync_enabled = 1
        settings.save(ignore_permissions=True)
        frappe.db.commit()
        print("Success: Console Stock Settings updated!")
    except Exception as e:
        print(f"Error: {str(e)}")

def run():
    update_stock_settings()
