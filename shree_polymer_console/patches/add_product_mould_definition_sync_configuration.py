import frappe


def execute():
	"""Add the "Product Mould Definition" master to Console Device Settings sync list.

	Without this row, sync_master_data never requests Product Mould Definitions
	from Ops (the sync is gated by the enabled sync_configurations), so the Console
	mirror stays empty and the finishing flow can't resolve a mould's operation
	route. Mirrors add_deflashing_vendor_sync_configuration. Ops serves them via
	get_master_updates -> get_product_mould_definitions.
	"""
	settings = frappe.get_single("Console Device Settings")
	row = next(
		(c for c in settings.sync_configurations if c.sync_doctype == "Product Mould Definition"),
		None,
	)
	if not row:
		settings.append("sync_configurations", {
			"sync_doctype": "Product Mould Definition",
			"is_enabled": 1,
			"sync_priority": 24,
		})
		settings.save(ignore_permissions=True)
		frappe.db.commit()
		return

	changed = False
	if not row.is_enabled:
		row.is_enabled = 1
		changed = True
	if not row.sync_priority:
		row.sync_priority = 24
		changed = True
	if changed:
		settings.save(ignore_permissions=True)
		frappe.db.commit()
