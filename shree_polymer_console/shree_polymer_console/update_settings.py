
import frappe
import json

@frappe.whitelist()
def update_console_settings(settings):
    """
    Update Console Device Settings.
    Accepts a JSON string or dict of settings to update.
    """
    try:
        if isinstance(settings, str):
            settings = json.loads(settings)

        doc = frappe.get_single("Console Device Settings")
        
        # List of allowed fields to update
        allowed_fields = [
            "ops_site_url", "ops_api_key", "ops_api_secret",
            "device_id", "device_name", "is_sync_enabled",
            "auto_sync_enabled", "sync_interval_minutes"
        ]

        password_fields = ["ops_api_key", "ops_api_secret"]

        for field in allowed_fields:
            if field in settings:
                val = settings[field]
                
                # Check for password field masking or empty value
                if field in password_fields:
                    if not val or val == "*****":
                        continue
                    
                doc.set(field, val)

        doc.save(ignore_permissions=True)
        frappe.db.commit()

        return {"status": "success", "message": "Settings updated successfully"}

    except Exception as e:
        frappe.log_error(f"Settings Update Failed: {str(e)}", "Console Settings Update")
        return {"status": "error", "message": str(e)}
