import frappe
import json
print(json.dumps(frappe.get_doc('Console Process Template', 'SHEETING_PROCESS').as_dict(), default=str))
