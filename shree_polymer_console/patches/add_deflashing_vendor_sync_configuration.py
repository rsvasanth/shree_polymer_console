import frappe


def execute():
	"""Add the "Deflashing Vendor" master to Console Device Settings sync list.

	Without this row, sync_master_data never requests deflashing vendors from Ops
	(the sync is gated by the enabled sync_configurations), so the Console Deflashing
	Vendor master stays empty and Deflash Dispatch / Receiving can't resolve a vendor.
	Mirrors add_blanking_bin_sync_configuration. Ops already serves them via
	get_master_updates -> get_deflashing_vendors.
	"""
	settings = frappe.get_single("Console Device Settings")
	row = next((c for c in settings.sync_configurations if c.sync_doctype == "Deflashing Vendor"), None)
	if not row:
		settings.append("sync_configurations", {
			"sync_doctype": "Deflashing Vendor",
			"is_enabled": 1,
			"sync_priority": 22,
		})
		settings.save(ignore_permissions=True)
		frappe.db.commit()
		return

	changed = False
	if not row.is_enabled:
		row.is_enabled = 1
		changed = True
	if not row.sync_priority:
		row.sync_priority = 22
		changed = True
	if changed:
		settings.save(ignore_permissions=True)
		frappe.db.commit()
