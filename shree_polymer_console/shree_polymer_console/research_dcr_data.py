import frappe
import json

def run():
    filters = [
        ["dc_receipt_date", ">=", "2025-11-01"],
        ["dc_receipt_date", "<=", "2025-12-31"],
        ["docstatus", "=", 1]
    ]
    
    # Get DCR entries
    dcr_list = frappe.get_all(
        "Delivery Challan Receipt",
        filters=filters,
        fields=["name", "produced_item", "dc_receipt_date", "operator", "fg_weight"],
        limit=50
    )
    
    full_data = []
    for dcr in dcr_list:
        # Get the first child table name dynamically
        meta = frappe.get_meta("Delivery Challan Receipt")
        child_table_field = meta.get("fields", {"fieldname": "dc_items"})[0]
        child_doctype = child_table_field.options
        
        items = frappe.get_all(
            child_doctype,
            filters={"parent": dcr.name},
            fields=["*"]
        )
        dcr["items"] = items
        full_data.append(dcr)
        
    print(json.dumps(full_data, indent=4, default=str))

if __name__ == "__main__":
    run()
