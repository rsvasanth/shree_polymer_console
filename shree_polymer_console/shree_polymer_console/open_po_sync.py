import frappe
import requests

# 🔐 OPS API CONFIG
OPS_URL = "https://newspp.m.frappe.cloud/api/method/frappe.desk.query_report.run"
API_KEY = "62e39ae49eebbf4"
API_SECRET = "429f6e9559a3dcf"


def fetch_open_po():
    headers = {
        "Authorization": f"token {API_KEY}:{API_SECRET}"
    }

    params = {
        "report_name": "Open Purchase Orders"
    }

    res = requests.get(OPS_URL, headers=headers, params=params)
    res.raise_for_status()

    return res.json()["message"]["result"]

def sync_open_purchase_orders():
    data = fetch_open_po()

    print(f"Fetched {len(data)} records")

    seen = set()

    for row in data:
        po = row.get("purchase_order")
        item = row.get("item_code")

        if not po or not item:
            print("Skipping row:", row)
            continue

        key = f"{po}::{item}"
        seen.add(key)

        existing = frappe.db.exists("Console Open Purchase Order", {
            "purchase_order": po,
            "item_code": item
        })

        values = {
            "supplier": row.get("supplier"),
            "transaction_date": row.get("date"),  # ✅ FIXED
            "company": row.get("company"),
            "warehouse": row.get("warehouse"),
            "required_by": row.get("required_by"),
            "ordered_qty": row.get("ordered_qty"),
            "received_qty": row.get("received_qty"),
            "pending_qty": row.get("pending_qty"),
            "rate": row.get("rate"),
            "amount": row.get("amount"),
        }

        try:
            if existing:
                doc = frappe.get_doc("Console Open Purchase Order", existing)
                doc.update(values)
                doc.save(ignore_permissions=True)
                print(f"Updated: {po} - {item}")

            else:
                frappe.get_doc({
                    "doctype": "Console Open Purchase Order",
                    "purchase_order": po,
                    "item_code": item,
                    **values
                }).insert(ignore_permissions=True)
                print(f"Inserted: {po} - {item}")

        except Exception as e:
            print("Error:", e)

    frappe.db.commit()
    print("Sync completed")
