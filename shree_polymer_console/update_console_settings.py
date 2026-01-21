
import frappe

def update_settings():
    print("Updating Console Device Settings...")
    try:
        settings = frappe.get_single("Console Device Settings")
        settings.ops_site_url = "http://spp15.local"
        settings.ops_api_key = "f795f73cccd7879"
        settings.ops_api_secret = "cf42b4d097ca14d"
        settings.save(ignore_permissions=True)
        frappe.db.commit()
        print("Success: Console Device Settings updated!")
    except Exception as e:
        print(f"Error: {str(e)}")

def run():
    update_settings()
