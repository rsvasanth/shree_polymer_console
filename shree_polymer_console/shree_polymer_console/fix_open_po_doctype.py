import frappe
from frappe.modules.import_file import import_file_by_path

def ensure_open_po_doctype():
    path = "/home/subha/frappe-bench/apps/shree_polymer_console/shree_polymer_console/shree_polymer_console/doctype/console_open_purchase_order/console_open_purchase_order.json"
    
    import_file_by_path(path)
    frappe.db.commit()
