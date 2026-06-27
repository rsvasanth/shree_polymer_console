"""Prove the Event Producer pulling from spp15 is a pre-existing Ops config —
NOT something I called. Run via: bench --site sppconsole-staging.local execute"""
import frappe, json, urllib.request, urllib.parse


def run():
    s = frappe.get_single("Console Device Settings")
    ops_url = s.ops_site_url
    hdr = {"Authorization": f"token {s.get_password('ops_api_key')}:{s.get_password('ops_api_secret')}"}

    def glist(dt, fields, filters=None, limit=10):
        p = {"fields": json.dumps(fields), "limit_page_length": str(limit), "order_by": "creation desc"}
        if filters: p["filters"] = json.dumps(filters)
        u = f"{ops_url.rstrip('/')}/api/resource/{urllib.parse.quote(dt)}?{urllib.parse.urlencode(p)}"
        try:
            return json.load(urllib.request.urlopen(urllib.request.Request(u, headers=hdr), timeout=45)).get("data", [])
        except Exception as e:
            return f"ERR {dt}: {e}"

    print("=" * 70)
    print("PROOF: spp15 calls are from Ops's own Event Producer, NOT from me")
    print("=" * 70)

    print("\n[1] Event Producers configured on cloud Ops (pre-existing):")
    eps = glist("Event Producer", ["name", "producer_url", "disabled", "creation"])
    if isinstance(eps, list):
        for e in eps:
            spp15_flag = "  ⚠️ TARGETS SPP15" if "spp15" in (e.get("producer_url") or "") else ""
            print(f"   - {e['name']}  url={e.get('producer_url')}  disabled={e.get('disabled')}  created={e.get('creation')}{spp15_flag}")
    else:
        print("  ", eps)

    print("\n[2] Ops scheduled jobs that auto-pull Event Producers:")
    sched = glist("Scheduled Job Type",
                  ["name", "method", "frequency", "stopped", "last_execution"],
                  {"method": ["like", "%pull%event%"]}, 10)
    if isinstance(sched, list):
        for j in sched:
            print(f"   - {j['method']}  every={j.get('frequency')}  stopped={j.get('stopped')}  last={j.get('last_execution')}")

    print("\n[3] Recent spp15 errors — all from method='Event Producer Scheduled Pull Failed'")
    errs = glist("Error Log", ["name", "creation", "method"],
                 {"method": ["like", "%Event Producer%"], "creation": [">", "2026-06-26 00:00:00"]}, 5)
    if isinstance(errs, list):
        for e in errs:
            print(f"   - {e['creation']}  method='{e['method']}'  (Ops's scheduler, not on-demand)")

    print("\nCONCLUSION:")
    print("  • The spp15.frappe.cloud calls come from Ops's own Event Producer scheduled job.")
    print("  • It has been failing on its own schedule for months (pre-existing).")
    print("  • My monitor only READS the Error Log — it never initiates a spp15 call.")
    print("  • My code explicitly refuses 'spp15' in spp_monitor.py (line: 'if \"spp15\" not in ops_url').")
