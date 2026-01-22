import frappe

def execute():
	indices = [
		("barcode", "idx_barcode"),
		("batch_no", "idx_batch_no"),
		("spp_batch_no", "idx_spp_batch_no")
	]
	
	for column, index_name in indices:
		if not frappe.db.has_index("tabConsole Stock Cache", index_name):
			try:
				frappe.db.add_index("Console Stock Cache", [column], index_name)
			except Exception:
				# Log but continue if index already exists or other minor issue
				pass
