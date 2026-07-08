"""STEP 2 — WRITE to cloud Ops staging:
  (a) rename 'F1 -  Store - SPP' (double space) -> 'F1 - Store - SPP'
  (b) create 'F1 - Finishing - SPP' under parent 'Factory 1 - SPP'
Each step logs request + response. Refuses if Ops URL is spp15."""
import frappe, json, urllib.request, urllib.parse


def run():
    s = frappe.get_single("Console Device Settings")
    ops_url = s.ops_site_url.rstrip("/")
    assert "spp15" not in ops_url, "REFUSING: prod boundary"
    key = s.get_password("ops_api_key")
    secret = s.get_password("ops_api_secret")
    hdr = {"Authorization": f"token {key}:{secret}"}

    print(f"Target: {ops_url}  (staging)")

    def post(method_path, body, headers_extra=None):
        h = {**hdr, **(headers_extra or {})}
        data = urllib.parse.urlencode(body).encode() if isinstance(body, dict) and "Content-Type" not in h else json.dumps(body).encode()
        req = urllib.request.Request(f"{ops_url}{method_path}", data=data, headers=h, method="POST")
        try:
            resp = urllib.request.urlopen(req, timeout=60)
            return resp.status, json.loads(resp.read().decode() or "{}")
        except urllib.error.HTTPError as e:
            return e.code, e.read().decode()[:500]
        except Exception as e:
            return 0, str(e)

    # ---- (a) RENAME ----
    print("\n" + "=" * 78)
    print("(a) RENAME  'F1 -  Store - SPP'  ->  'F1 - Store - SPP'")
    print("=" * 78)
    body = {
        "doctype": "Warehouse",
        "old_name": "F1 -  Store - SPP",
        "new_name": "F1 - Store - SPP",
        "merge": 0,
    }
    code, body_resp = post("/api/method/frappe.client.rename_doc", body)
    print(f"  status={code}")
    print(f"  response: {str(body_resp)[:400]}")

    # ---- (b) CREATE — already succeeded in prior run, skip if exists ----
    print("\n" + "=" * 78)
    print("(b) CREATE  'F1 - Finishing - SPP'  — checking if already created")
    print("=" * 78)
    check_u = f"{ops_url}/api/resource/Warehouse/F1%20-%20Finishing%20-%20SPP"
    try:
        urllib.request.urlopen(urllib.request.Request(check_u, headers=hdr), timeout=20)
        print("  already exists — skipping create")
    except Exception:
        wh_doc = {
            "doctype": "Warehouse",
            "warehouse_name": "F1 - Finishing",
            "parent_warehouse": "Factory 1 - SPP",
            "is_group": 0,
            "company": "Shree Polymer Products",
        }
        code, body_resp = post("/api/resource/Warehouse", wh_doc,
                               headers_extra={"Content-Type": "application/json"})
        print(f"  status={code}  response: {str(body_resp)[:300]}")

    # ---- VERIFY ----
    print("\n" + "=" * 78)
    print("VERIFY — read back both warehouses")
    print("=" * 78)
    def get_wh(name):
        u = f"{ops_url}/api/resource/Warehouse/{urllib.parse.quote(name)}"
        try:
            d = json.load(urllib.request.urlopen(urllib.request.Request(u, headers=hdr), timeout=30)).get("data", {})
            return {k: d.get(k) for k in ("name", "warehouse_name", "parent_warehouse", "company", "is_group", "disabled")}
        except Exception as e:
            return f"NOT FOUND / err: {e}"
    print("  'F1 - Store - SPP'   :", get_wh("F1 - Store - SPP"))
    print("  'F1 - Finishing - SPP':", get_wh("F1 - Finishing - SPP"))
    print("  'F1 -  Store - SPP' (old, should be gone): ", get_wh("F1 -  Store - SPP"))
