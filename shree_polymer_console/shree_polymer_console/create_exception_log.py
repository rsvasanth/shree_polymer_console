import frappe
from frappe.custom.doctype.custom_field.custom_field import create_custom_fields

def create_exception_log_doctype():
    if not frappe.db.exists("DocType", "Console Exception Log"):
        doc = frappe.get_doc({
            "doctype": "DocType",
            "name": "Console Exception Log",
            "module": "Shree Polymer Console",
            "custom": 1,
            "istable": 0,
            "naming_rule": "Expression",
            "autoname": "EXC-.YYYY.-.####",
            "fields": [
                {"fieldname": "process_code", "label": "Process Code", "fieldtype": "Data"},
                {"fieldname": "reference_id", "label": "Reference ID", "fieldtype": "Data"},
                {"fieldname": "item_code", "label": "Item Code", "fieldtype": "Data"},
                {"fieldname": "batch_no", "label": "Batch No", "fieldtype": "Data"},
                {"fieldname": "deviation_mode", "label": "Deviation Mode", "fieldtype": "Data"},
                {"fieldname": "reason", "label": "Reason", "fieldtype": "Text"},
                {"fieldname": "operator_id", "label": "Operator ID", "fieldtype": "Data"},
                {"fieldname": "approver_id", "label": "Approver ID", "fieldtype": "Data"},
                {"fieldname": "posting_date", "label": "Posting Date", "fieldtype": "Date"},
                {"fieldname": "status", "label": "Status", "fieldtype": "Select", "options": "Open\nClosed"}
            ]
        })
        doc.insert(ignore_permissions=True)
        frappe.db.commit()
        print("Console Exception Log doctype created")
    else:
        print("Console Exception Log doctype already exists")

if __name__ == "__main__":
    frappe.init(site="smartscreen.local")
    frappe.connect()
    create_exception_log_doctype()
