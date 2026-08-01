import frappe


def execute():
	settings = frappe.get_single("Console Device Settings")
	row = next((c for c in settings.sync_configurations if c.sync_doctype == "Blanking Bin"), None)
	if not row:
		settings.append("sync_configurations", {
			"sync_doctype": "Blanking Bin",
			"is_enabled": 1,
			"sync_priority": 28,
		})
		settings.save(ignore_permissions=True)
		frappe.db.commit()
		return

	changed = False
	if not row.is_enabled:
		row.is_enabled = 1
		changed = True
	if not row.sync_priority:
		row.sync_priority = 28
		changed = True
	if changed:
		settings.save(ignore_permissions=True)
		frappe.db.commit()
