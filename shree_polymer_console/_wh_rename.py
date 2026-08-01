"""STEP 2b — enable Warehouse rename via Property Setter, then rename the typo,
then leave the Property Setter in place (allow_rename=1 is a normal Frappe setting
and harmless). On cloud Ops staging only."""
import frappe, json, urllib.request, urllib.parse


def run():
    s = frappe.get_single("Console Device Settings")
    ops_url = s.ops_site_url.rstrip("/")
    assert "spp15" not in ops_url, "REFUSING: prod boundary"
    hdr = {"Authorization": f"token {s.get_password('ops_api_key')}:{s.get_password('ops_api_secret')}"}

    def call(path, body, method="POST", json_body=True):
        h = dict(hdr)
        if json_body:
            h["Content-Type"] = "application/json"
            data = json.dumps(body).encode()
        else:
            data = urllib.parse.urlencode(body).encode()
        req = urllib.request.Request(f"{ops_url}{path}", data=data, headers=h, method=method)
        try:
            r = urllib.request.urlopen(req, timeout=60)
            return r.status, json.loads(r.read().decode() or "{}")
        except urllib.error.HTTPError as e:
            return e.code, e.read().decode()[:500]
        except Exception as e:
            return 0, str(e)

    print(f"Target: {ops_url}")

    # 1) Property Setter to allow_rename = 1 on Warehouse
    print("\n[1] Creating Property Setter: Warehouse.allow_rename = 1")
    ps = {
        "doctype": "Property Setter",
        "doc_type": "Warehouse",
        "doctype_or_field": "DocType",
        "property": "allow_rename",
        "value": "1",
        "property_type": "Check",
    }
    code, body = call("/api/resource/" + urllib.parse.quote("Property Setter"), ps)
    print(f"   status={code}  {str(body)[:250]}")

    # 2) Property Setter insert triggers its own clear_cache via on_update;
    #    skip explicit call (not whitelisted on Frappe Cloud)
    print("\n[2] (skipping explicit clear_cache — Property Setter triggers it on insert)")

    # 3) Retry rename
    print("\n[3] Renaming 'F1 -  Store - SPP' -> 'F1 - Store - SPP'")
    code, body = call("/api/method/frappe.client.rename_doc", {
        "doctype": "Warehouse",
        "old_name": "F1 -  Store - SPP",
        "new_name": "F1 - Store - SPP",
        "merge": 0,
    }, json_body=False)
    print(f"   status={code}  {str(body)[:400]}")

    # 4) Verify
    print("\n[4] Verify the new name resolves + old name is gone")
    for nm in ("F1 - Store - SPP", "F1 -  Store - SPP"):
        u = f"{ops_url}/api/resource/Warehouse/{urllib.parse.quote(nm)}"
        try:
            d = json.load(urllib.request.urlopen(urllib.request.Request(u, headers=hdr), timeout=30)).get("data", {})
            print(f"   {nm!r:30}  EXISTS  parent={d.get('parent_warehouse')}")
        except Exception as e:
            print(f"   {nm!r:30}  not found ({type(e).__name__})")

    # 5) Quick sanity — the lot's stock should still be reachable under the new name
    print("\n[5] Stock under new name (sample, should match prior 6459/4983)")
    u = f"{ops_url}/api/resource/Bin?{urllib.parse.urlencode({'fields':json.dumps(['item_code','actual_qty']),'filters':json.dumps({'warehouse':'F1 - Store - SPP','actual_qty':['>',0]}),'limit_page_length':'5'})}"
    try:
        d = json.load(urllib.request.urlopen(urllib.request.Request(u, headers=hdr), timeout=30)).get("data", [])
        for b in d:
            print(f"   {b.get('item_code'):30}  qty={b.get('actual_qty')}")
    except Exception as e:
        print(f"   err: {e}")
