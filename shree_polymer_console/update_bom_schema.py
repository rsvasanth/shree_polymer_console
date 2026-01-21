"""
Script to add Console BOM Item child table and update Console BOM
Run via: bench --site smartscreen.local execute shree_polymer_console.update_bom_schema.main
"""

import frappe

def create_doctype(dt_dict):
    if frappe.db.exists("DocType", dt_dict["name"]):
        print(f"DocType {dt_dict['name']} already exists")
        return
    
    doc = frappe.get_doc(dt_dict)
    doc.insert(ignore_permissions=True)
    print(f"✅ Created {dt_dict['name']}")

def main():
    module = "Shree Polymer Console"

    # 1. Create Child Table: Console BOM Item
    create_doctype({
        "doctype": "DocType",
        "name": "Console BOM Item",
        "module": module,
        "istable": 1,
        "fields": [
            {"fieldname": "item_code", "fieldtype": "Data", "label": "Item Code", "in_list_view": 1},
            {"fieldname": "item_name", "fieldtype": "Data", "label": "Item Name", "in_list_view": 1},
            {"fieldname": "qty", "fieldtype": "Float", "label": "Quantity", "in_list_view": 1},
            {"fieldname": "uom", "fieldtype": "Data", "label": "UOM"},
            {"fieldname": "rate", "fieldtype": "Currency", "label": "Rate (Optional)"}
        ]
    })

    # 2. Update Console BOM to include the child table
    if frappe.db.exists("DocType", "Console BOM"):
        bom_dt = frappe.get_doc("DocType", "Console BOM")
        
        # Check if 'items' field already exists
        if not any(f.fieldname == "items" for f in bom_dt.fields):
            bom_dt.append("fields", {
                "fieldname": "items_section",
                "fieldtype": "Section Break",
                "label": "BOM Items"
            })
            bom_dt.append("fields", {
                "fieldname": "items",
                "fieldtype": "Table",
                "label": "Items",
                "options": "Console BOM Item"
            })
            bom_dt.save(ignore_permissions=True)
            print("✅ Updated Console BOM with items child table")
        else:
            print("Console BOM already has items field")

if __name__ == "__main__":
    main()
