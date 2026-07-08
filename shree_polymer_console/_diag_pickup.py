"""Diagnose the failed FINISHING_PICKUP on console.m staging."""
import frappe, json, os, urllib.request, urllib.parse


def run():
    creds = json.load(open(f"{os.path.expanduser('~')}/.spp-cloud-creds.json"))["console_m"]
    cons_url = creds["url"].rstrip("/")
    cons_hdr = {"Authorization": f"token {creds['api_key']}:{creds['api_secret']}"}

    def cget(dt, name, fields=None):
        u = f"{cons_url}/api/resource/{urllib.parse.quote(dt)}/{urllib.parse.quote(name)}"
        if fields: u += "?fields=" + urllib.parse.quote(json.dumps(fields))
        return json.load(urllib.request.urlopen(urllib.request.Request(u, headers=cons_hdr), timeout=45)).get("data", {})

    def clist(dt, filters, fields, limit=5):
        p = {"fields": json.dumps(fields), "filters": json.dumps(filters),
             "limit_page_length": str(limit), "order_by": "creation desc"}
        u = f"{cons_url}/api/resource/{urllib.parse.quote(dt)}?{urllib.parse.urlencode(p)}"
        try:
            return json.load(urllib.request.urlopen(urllib.request.Request(u, headers=cons_hdr), timeout=45)).get("data", [])
        except Exception as e:
            return f"ERR {dt}: {e}"

    ref = "FPE-26f24x04-1782449148655"

    print("=" * 70)
    print("1. Console Transaction Log for the failed Pickup")
    print("=" * 70)
    for r in clist("Console Transaction Log", {"reference_id": ref},
                   ["name", "target_system", "status", "remote_method",
                    "request_payload", "response_payload"], 5):
        print(f"\n[{r.get('target_system')}] {r.get('name')}  status={r.get('status')}")
        print(f"  method:   {r.get('remote_method')}")
        req = r.get('request_payload') or ''
        print(f"  REQUEST (len {len(req)}):")
        print("  " + req[:2000])
        print(f"\n  RESPONSE:")
        print("  " + (r.get('response_payload') or '(empty)')[:700])

    print("\n" + "=" * 70)
    print("2. What warehouses Ops actually has (search 'F1')")
    print("=" * 70)
    s = frappe.get_single("Console Device Settings")
    ops_url = s.ops_site_url
    oh = {"Authorization": f"token {s.get_password('ops_api_key')}:{s.get_password('ops_api_secret')}"}
    def olist(dt, filters, fields, limit=20):
        p = {"fields": json.dumps(fields), "filters": json.dumps(filters),
             "limit_page_length": str(limit), "order_by": "name asc"}
        u = f"{ops_url.rstrip('/')}/api/resource/{urllib.parse.quote(dt)}?{urllib.parse.urlencode(p)}"
        try:
            return json.load(urllib.request.urlopen(urllib.request.Request(u, headers=oh), timeout=45)).get("data", [])
        except Exception as e:
            return f"ERR: {e}"
    whs = olist("Warehouse", {"name": ["like", "%F1%"]}, ["name", "is_group", "disabled"], 30)
    if isinstance(whs, list):
        for w in whs:
            mark = "[grp]" if w.get("is_group") else "     "
            dis = " DISABLED" if w.get("disabled") else ""
            print(f"   {mark} {w['name']}{dis}")
    else:
        print(" ", whs)
    # Also check for finishing
    fwhs = olist("Warehouse", {"name": ["like", "%Finishing%"]}, ["name", "is_group", "disabled"], 30)
    print("\n   Warehouses matching 'Finishing':")
    if isinstance(fwhs, list):
        for w in fwhs:
            mark = "[grp]" if w.get("is_group") else "     "
            print(f"   {mark} {w['name']}")

    print("\n" + "=" * 70)
    print("3. Console Process Template warehouses for FINISHING_PICKUP")
    print("=" * 70)
    try:
        tpl = frappe.get_doc("Console Process Template", "FINISHING_PICKUP")
        print(f"  source_warehouse: {tpl.source_warehouse}")
        print(f"  target_warehouse: {tpl.target_warehouse}")
        print(f"  scrap_warehouse : {getattr(tpl, 'scrap_warehouse', None)}")
        print(f"  sync_strategy   : {tpl.sync_strategy}")
    except Exception as e:
        print("  template lookup error:", e)
