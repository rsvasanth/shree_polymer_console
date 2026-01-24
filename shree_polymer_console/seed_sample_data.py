import frappe
from frappe import _

def seed_dcr_sample_data():
    print("Seeding DCR Sample Data...")

    # 1. Create Warehouses
    warehouses = [
        {"name": "DCR Store", "warehouse_type": "Store"},
        {"name": "Production Floor", "warehouse_type": "Warehouse"},
        {"name": "Quality Inspection", "warehouse_type": "Warehouse"}
    ]
    if not frappe.db.exists("Warehouse Type", "Store"):
        wt = frappe.new_doc("Warehouse Type")
        wt.name = "Store"
        wt.insert(ignore_permissions=True)

    for wh in warehouses:
        if not frappe.db.exists("Warehouse", wh["name"]):
            doc = frappe.new_doc("Warehouse")
            doc.warehouse_name = wh["name"]
            doc.warehouse_type = wh["warehouse_type"]
            doc.insert(ignore_permissions=True)
            print(f"Created Warehouse: {wh['name']}")

    # 2. Create Items
    items = [
        {"name": "RM-POLY-001", "item_name": "Polymer Grade A", "item_group": "Raw Material"},
        {"name": "RM-CHEM-002", "item_name": "Chemical Catalyst", "item_group": "Raw Material"}
    ]
    if not frappe.db.exists("Item Group", "Raw Material"):
        ig = frappe.new_doc("Item Group")
        ig.item_group_name = "Raw Material"
        ig.parent_item_group = "All Item Groups"
        ig.insert(ignore_permissions=True)

    for item in items:
        if not frappe.db.exists("Item", item["name"]):
            doc = frappe.new_doc("Item")
            doc.item_code = item["name"]
            doc.item_name = item["item_name"]
            doc.item_group = item["item_group"]
            doc.is_stock_item = 1
            doc.stock_uom = "Nos"
            doc.insert(ignore_permissions=True)
            print(f"Created Item: {item['name']}")

    # 3. Create Process Template for DCR
    process_code = "DCR-RECEIPT-01"
    if frappe.db.exists("Console Process Template", process_code):
        frappe.delete_doc("Console Process Template", process_code)
        print(f"Deleted existing Process Template: {process_code}")

    template = frappe.new_doc("Console Process Template")
    template.process_code = process_code
    template.template_name = "Delivery Challan Receipt"
    template.description = "Standard workflow for receiving materials from delivery challans"
        
    # Step 1: Select Warehouse
    template.append("steps", {
        "step_id": "SELECT_WH",
        "step_label": "Select Warehouse",
        "step_type": "User Input",
        "field_name": "warehouse",
        "field_type": "Select",
        "data_source": "Master Data",
        "source_reference": "Warehouse",
        "is_required": 1
    })

    # Step 2: Scan Items
    template.append("steps", {
        "step_id": "SCAN_ITEMS",
        "step_label": "Scan Items",
        "step_type": "User Input",
        "field_name": "items_list",
        "field_type": "Table",
        "is_required": 1
    })

    template.insert(ignore_permissions=True)
    print(f"Created Process Template: {process_code}")

    frappe.db.commit()
    print("Seeding Complete.")

if __name__ == "__main__":
    seed_dcr_sample_data()
