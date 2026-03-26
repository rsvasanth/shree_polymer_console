import frappe

def on_doctype_update():
    frappe.db.add_index(
        "Console Open Purchase Order",
        ["purchase_order", "item_code"]
    )
