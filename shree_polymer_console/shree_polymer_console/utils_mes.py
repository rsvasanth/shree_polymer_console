import frappe

def create_role():
    if not frappe.db.exists("Role", "Mixing Operator"):
        role = frappe.get_doc({
            "doctype": "Role",
            "role_name": "Mixing Operator"
        })
        role.insert(ignore_permissions=True)
        frappe.db.commit()
    return "Done"
