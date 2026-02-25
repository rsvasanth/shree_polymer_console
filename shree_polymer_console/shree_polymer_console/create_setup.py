import frappe

def create_page():
    if not frappe.db.exists("Page", "system-setup-operation"):
        page = frappe.get_doc({
            "doctype": "Page",
            "page_name": "system-setup-operation",
            "title": "System Setup Operations",
            "module": "Shree Polymer Console",
            "standard": "Yes",
            "type": "Page"
        })
        page.insert(ignore_permissions=True)
        frappe.db.commit()
        print("Page 'system-setup-operation' created.")
    else:
        print("Page already exists.")
