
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

        for field in allowed_fields:
            if field in settings:
                # Handle password field specifically - only update if not empty
                if field == "ops_api_secret":
                    if settings[field]:
                         doc.ops_api_secret = settings[field]
                else:
                    doc.set(field, settings[field])

        doc.save(ignore_permissions=True)
        frappe.db.commit()

        return {"status": "success", "message": "Settings updated successfully"}

    except Exception as e:
        frappe.log_error(f"Settings Update Failed: {str(e)}", "Console Settings Update")
        return {"status": "error", "message": str(e)}
