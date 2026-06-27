"""Trace where the P26F27Y04 stock came from on cloud Ops."""
import frappe, json, urllib.request, urllib.parse


def run():
    s = frappe.get_single("Console Device Settings")
    ops_url = s.ops_site_url.rstrip("/")
    hdr = {"Authorization": f"token {s.get_password('ops_api_key')}:{s.get_password('ops_api_secret')}"}

    def olist(dt, filters, fields, limit=10):
        p = {"fields": json.dumps(fields), "filters": json.dumps(filters),
             "limit_page_length": str(limit), "order_by": "creation desc"}
        u = f"{ops_url}/api/resource/{urllib.parse.quote(dt)}?{urllib.parse.urlencode(p)}"
        try:
            return json.load(urllib.request.urlopen(urllib.request.Request(u, headers=hdr), timeout=45)).get("data", [])
        except Exception as e:
            return f"ERR: {e}"

    # SED requires elevated perms — try MES log + Batch master instead
    print("=== Ops Batch P26F27Y04 details ===")
    u = f"{ops_url}/api/resource/Batch/P26F27Y04"
    try:
        d = json.load(urllib.request.urlopen(urllib.request.Request(u, headers=hdr), timeout=30)).get("data", {})
        print(f"  item={d.get('item')}  manufacturing_date={d.get('manufacturing_date')}  "
              f"creation={d.get('creation')}  batch_qty={d.get('batch_qty')}  "
              f"reference_doctype={d.get('reference_doctype')}  reference_name={d.get('reference_name')}")
    except Exception as e:
        print(f"  batch read err: {e}")

    print("\n=== MES Transaction Log entries containing 26F27Y04 ===")
    mes = olist("MES Transaction Log",
                {"reference_name": ["like", "%26F27Y04%"]},
                ["name", "creation", "reference_name", "reference_doctype", "process_code", "status"], 20)
    if isinstance(mes, str):
        # try idempotency_key
        mes = olist("MES Transaction Log",
                    {"idempotency_key": ["like", "%26F27Y04%"]},
                    ["name", "creation", "idempotency_key", "process_code", "status"], 20)
    if isinstance(mes, str):
        print("  ", mes)
    else:
        for r in mes:
            print(f"  {r.get('creation')[:19]} {r.get('name')} pc={r.get('process_code')} status={r.get('status')} "
                  f"key={r.get('idempotency_key', r.get('reference_name', ''))}")
