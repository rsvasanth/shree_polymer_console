import frappe
import os

@frappe.whitelist()
def get_html():
    """Returns the HTML for the page template"""
    template_path = os.path.join(
        frappe.get_app_path("shree_polymer_console"),
        "shree_polymer_console",
        "page",
        "system_setup_operati",
        "system_setup_operati.html"
    )
    with open(template_path, "r") as f:
        return f.read()
