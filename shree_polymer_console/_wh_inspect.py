"""STEP 1 — READ-ONLY inspection of F1 warehouses on cloud Ops staging.
No writes. Just shows what's there + stock so we know what's safe to rename/create."""
import frappe, json, urllib.request, urllib.parse


def run():
    s = frappe.get_single("Console Device Settings")
    ops_url = s.ops_site_url
    assert "spp15" not in ops_url, "REFUSING: prod boundary"
    hdr = {"Authorization": f"token {s.get_password('ops_api_key')}:{s.get_password('ops_api_secret')}"}

    def olist(dt, fields, filters=None, limit=50):
        p = {"fields": json.dumps(fields), "limit_page_length": str(limit), "order_by": "name asc"}
        if filters: p["filters"] = json.dumps(filters)
        u = f"{ops_url.rstrip('/')}/api/resource/{urllib.parse.quote(dt)}?{urllib.parse.urlencode(p)}"
        try:
            return json.load(urllib.request.urlopen(urllib.request.Request(u, headers=hdr), timeout=45)).get("data", [])
        except Exception as e:
            return f"ERR: {e}"

    print("Target host:", ops_url, "(staging, not prod)")
    print()
    print("=" * 78)
    print("F1* warehouses on cloud Ops (with parent + group flag)")
    print("=" * 78)
    whs = olist("Warehouse", ["name", "warehouse_name", "parent_warehouse", "is_group", "disabled", "company"],
                {"name": ["like", "F1%"]})
    if isinstance(whs, str):
        print(whs); return
    for w in whs:
        flag = " [GROUP]" if w.get("is_group") else ""
        dis = " DISABLED" if w.get("disabled") else ""
        print(f"   {w['name']!r}   parent={w.get('parent_warehouse')}  company={w.get('company')}{flag}{dis}")

    print()
    print("=" * 78)
    print("Stock in the typo'd warehouse 'F1 -  Store - SPP' (double space)")
    print("=" * 78)
    bins = olist("Bin", ["item_code", "actual_qty", "valuation_rate"],
                 {"warehouse": "F1 -  Store - SPP", "actual_qty": [">", 0]})
    if isinstance(bins, str):
        print(bins)
    elif not bins:
        print("  (no positive stock — safe to rename)")
    else:
        print(f"  ⚠️  {len(bins)} item(s) with positive stock — rename is still safe via Frappe rename_doc")
        print("       (it atomically updates Bin/SLE refs). Showing first 10:")
        for b in bins[:10]:
            print(f"     {b['item_code']:30}  qty={b['actual_qty']}")

    print()
    print("=" * 78)
    print("Does 'F1 - Finishing - SPP' already exist?  (we'll create only if missing)")
    print("=" * 78)
    exists = olist("Warehouse", ["name"], {"name": "F1 - Finishing - SPP"})
    print(f"   exists: {bool(exists)}")
