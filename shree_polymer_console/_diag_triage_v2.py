"""Audit each NOT OK item from the 2026-06-26 triage v2 against live cloud
Console data. Read-only. NEVER touches spp15."""
import frappe, json, os, urllib.request, urllib.parse


def run():
    c = json.load(open(f"{os.path.expanduser('~')}/.spp-cloud-creds.json"))["console_m"]
    url = c["url"].rstrip("/")
    hdr = {"Authorization": f"token {c['api_key']}:{c['api_secret']}"}

    def glist(dt, filters=None, fields=None, limit=10, order_by="creation desc"):
        p = {"fields": json.dumps(fields or ["name", "creation"]),
             "limit_page_length": str(limit), "order_by": order_by}
        if filters: p["filters"] = json.dumps(filters)
        u = f"{url}/api/resource/{urllib.parse.quote(dt)}?{urllib.parse.urlencode(p)}"
        try:
            return json.load(urllib.request.urlopen(urllib.request.Request(u, headers=hdr), timeout=45)).get("data", [])
        except Exception as e:
            return f"ERR {dt}: {e}"

    def short(s, n=300):
        s = str(s or "")
        return s[:n].replace("\n", " ") + ("..." if len(s) > n else "")

    today = "2026-06-26 00:00:00"

    # === Console version check — are our fixes deployed? ===
    print("=" * 78)
    print("[deploy check] Latest Console Transaction Log activity today")
    print("=" * 78)
    cs = glist("Console Device Settings",
               fields=["last_sync_time", "background_sync_status"], limit=1)
    if isinstance(cs, list) and cs:
        print(f"  last_sync={cs[0].get('last_sync_time')}")
        print(f"  bg_status={short(cs[0].get('background_sync_status'), 150)}")

    targets = [
        ("[#9] Clip Release",           "Console Bulk Clip Release",            "lot_no",      None),
        ("[#15] MPE draft on Legacy",   "Console Moulding Production Entry",   "scan_lot_number","check legacy"),
        ("[#19] Incoming Inspection",   "Console SPP QC Inspection",            "lot_no",      "Incoming Inspection"),
        ("[#20] U1 Dispatch",            "Console U1 Dispatch Entry",            "lot_no",      None),
        ("[#21] U1 Receive",             "Console U1 Receive Entry",             None,          None),
        ("[#25] PDIR",                   "Console PDIR Entry",                    "lot_number",  None),
        ("[#28] Packing",                "Console Packing Entry",                 "lot_no",      None),
        ("[#26] Customer Inspection",    "Console Customer Inspection Entry",    "lot_number",  None),
        ("[#27] Material Processing",    "Console Finishing Process Entry",      "lot_number",  None),
    ]

    for label, dt, lot_field, extra in targets:
        print("\n" + "=" * 78)
        print(label)
        print("=" * 78)
        # Recent records, today only
        filters = {"creation": [">", today]}
        if extra and dt == "Console SPP QC Inspection":
            filters["inspection_type"] = extra
        rows = glist(dt, filters,
                     ["name","creation","ops_sync_status","legacy_sync_status"] +
                     ([lot_field] if lot_field else []) + ["ops_error_message","legacy_error_message"],
                     limit=6)
        if isinstance(rows, str):
            print(" ", rows); continue
        if not rows:
            print("  (no records today)"); continue
        for r in rows:
            mark = "❌" if r.get("ops_sync_status") == "Failed" else ("✅" if r.get("ops_sync_status") == "Synced" else "·")
            lot = r.get(lot_field) if lot_field else ""
            print(f"  {mark} {r.get('creation')[:19]}  {r.get('name'):28} lot={lot}  ops={r.get('ops_sync_status')}  legacy={r.get('legacy_sync_status')}")
            if r.get("ops_error_message"):
                print(f"     OPS ERR: {short(r.get('ops_error_message'))}")
            if r.get("legacy_error_message"):
                print(f"     LEG ERR: {short(r.get('legacy_error_message'), 200)}")

    # Transaction logs for failed Ops calls today
    print("\n" + "=" * 78)
    print("[summary] Today's Ops failures by process_code")
    print("=" * 78)
    fails = glist("Console Transaction Log",
                  {"target_system":"Ops", "status":"Failed", "creation":[">",today]},
                  ["process_code","reference_id","creation","response_payload"], 30)
    if isinstance(fails, list):
        from collections import Counter
        cnt = Counter(r.get("process_code") for r in fails)
        for k, v in sorted(cnt.items(), key=lambda x: -x[1]):
            print(f"  {v:3} {k}")
        # Show one error per process_code
        seen = set()
        print("\n  Sample error per process_code:")
        for r in fails:
            pc = r.get("process_code")
            if pc in seen: continue
            seen.add(pc)
            print(f"    {pc}: {short(r.get('response_payload'), 250)}")
