
import frappe

def update_settings():
    settings = frappe.get_single("Console Device Settings")
    settings.ops_api_key = "f795f73cccd7879"
    settings.ops_api_secret = "cf42b4d097ca14d"
    settings.save(ignore_permissions=True)
    frappe.db.commit()
    print("Console Device Settings updated successfully!")

if __name__ == "__main__":
    update_settings()
