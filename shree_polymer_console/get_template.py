import frappe
import json

def run():
    try:
        doc = frappe.get_doc("Console Process Template", "COMPOUND_INSPECTION")
        print(json.dumps(doc.as_dict(), indent=2, default=str))
    except Exception as e:
        print(f"Error fetching template: {e}")
