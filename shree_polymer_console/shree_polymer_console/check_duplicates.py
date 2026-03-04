import frappe
import json

def get_duplicates():
    frappe.connect()
    count = frappe.db.count("Console Stock Cache")
    print(f"Total records in Console Stock Cache: {count}")
    
    # Broad patterns from user screenshot
    barcode_pattern = "26C03X001"
    
    records = frappe.get_all("Console Stock Cache", 
                            filters={"barcode": ["like", f"%{barcode_pattern}%"]},
                            fields=["name", "item_code", "warehouse", "batch_no", "barcode", "actual_qty", "synced_at"])
    
    print(f"\nFound {len(records)} records for barcode pattern '{barcode_pattern}':")
    for r in records:
        print(f"ID: {r.name}")
        print(f"  Item: {r.item_code}")
        print(f"  Warehouse: {r.warehouse}")
        print(f"  Batch: {r.batch_no}")
        print(f"  Barcode: {r.barcode}")
        print(f"  Qty: {r.actual_qty}")
        print(f"  Synced At: {r.synced_at}")
        print("-" * 20)

    # Search for anything with barcode like %C_6122%
    records_6122 = frappe.get_all("Console Stock Cache", 
                            filters={"barcode": ["like", "%C_6122%"]},
                            fields=["name", "item_code", "warehouse", "batch_no", "barcode", "actual_qty", "synced_at"])
    print(f"\nFound {len(records_6122)} records for barcode pattern 'C_6122':")
    for r in records_6122[:10]: # Show first 10
        print(f"ID: {r.name}")
        print(f"  Warehouse: {r.warehouse}")
        print(f"  Barcode: {r.barcode}")
        print(f"  Qty: {r.actual_qty}")
        print("-" * 20)

if __name__ == "__main__":
    get_duplicates()
