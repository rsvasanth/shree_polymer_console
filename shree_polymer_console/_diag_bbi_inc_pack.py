"""Pull live failures for BBI #8, Incoming #19, Packing #28 from cloud Console."""
import frappe, json, os, urllib.request, urllib.parse


def run():
    c = json.load(open(f"{os.path.expanduser('~')}/.spp-cloud-creds.json"))["console_m"]
    url = c["url"].rstrip("/")
    hdr = {"Authorization": f"token {c['api_key']}:{c['api_secret']}"}

    def glist(dt, filters=None, fields=None, limit=10):
        p = {"fields": json.dumps(fields or ["name", "creation"]),
             "limit_page_length": str(limit), "order_by": "creation desc"}
        if filters: p["filters"] = json.dumps(filters)
        u = f"{url}/api/resource/{urllib.parse.quote(dt)}?{urllib.parse.urlencode(p)}"
        try:
            return json.load(urllib.request.urlopen(urllib.request.Request(u, headers=hdr), timeout=45)).get("data", [])
        except Exception as e:
            return f"ERR: {e}"

    def short(s, n=400):
        s = str(s or "")
        return s[:n] + ("..." if len(s) > n else "")

    print("=" * 78)
    print("[#8] Console Blank Bin Inward Entry — recent records + last failed payload")
    print("=" * 78)
    bbi = glist("Console Blank Bin Inward Entry",
                None,
                ["name", "creation", "lot_number", "bin_code", "batch_no",
                 "ops_sync_status", "legacy_sync_status"], 8)
    if isinstance(bbi, list):
        for r in bbi:
            mark = "❌" if r.get("ops_sync_status") == "Failed" else ("✅" if r.get("ops_sync_status") == "Synced" else "·")
            print(f"  {mark} {r['creation']}  lot={r.get('lot_number')} bin={r.get('bin_code')} batch={r.get('batch_no')} ops={r.get('ops_sync_status')}")
        # If any failed, pull its full error
        failed = [r for r in bbi if r.get("ops_sync_status") == "Failed"]
        if failed:
            nm = failed[0]["name"]
            u = f"{url}/api/resource/Console%20Blank%20Bin%20Inward%20Entry/{urllib.parse.quote(nm)}"
            d = json.load(urllib.request.urlopen(urllib.request.Request(u, headers=hdr), timeout=45)).get("data", {})
            print(f"\n  most-recent failed BBI: {nm}")
            print("  ops_error_message:", short(d.get("ops_error_message"), 500))
            print("  legacy_error_message:", short(d.get("legacy_error_message"), 200))
            print("  payload_snapshot head:", short(d.get("payload_snapshot"), 800))

    print("\n" + "=" * 78)
    print("[#19] Incoming Inspection — check for duplicate Ops SEs per ref")
    print("=" * 78)
    inc_logs = glist("Console Transaction Log",
                     {"process_code": "INCOMING_INSPECTION", "target_system": "Ops",
                      "creation": [">", "2026-06-24 00:00:00"]},
                     ["name", "creation", "reference_id", "status", "remote_log_name"], 50)
    if isinstance(inc_logs, list):
        from collections import Counter
        ref_count = Counter(r.get("reference_id") for r in inc_logs if r.get("reference_id"))
        dups = {k: v for k, v in ref_count.items() if v > 1}
        print(f"  total recent: {len(inc_logs)}   unique refs: {len(ref_count)}   duplicated refs: {len(dups)}")
        for k, v in list(dups.items())[:10]:
            print(f"    DUP  ref={k}  count={v}")
            for r in inc_logs:
                if r.get("reference_id") == k:
                    print(f"      [{r['creation']}] status={r['status']} log={r.get('remote_log_name')}")

    # Also check the Console Inspection / mirror for multiple Stock Entries created
    print("\n  check the Ops side: SEs created per Incoming Inspection reference (sample)")
    if isinstance(inc_logs, list) and inc_logs:
        # Pick a recent successful one and check ops_reference count
        for r in inc_logs[:5]:
            print(f"    ref={r.get('reference_id'):24}  ops_log={r.get('remote_log_name')}  status={r['status']}")

    print("\n" + "=" * 78)
    print("[#28] Packing — recent records + last failure")
    print("=" * 78)
    pk = glist("Console Packing Entry",
               None,
               ["name", "creation", "lot_no", "ops_sync_status", "legacy_sync_status"], 8)
    if isinstance(pk, list):
        for r in pk:
            mark = "❌" if r.get("ops_sync_status") == "Failed" else ("✅" if r.get("ops_sync_status") == "Synced" else "·")
            print(f"  {mark} {r['creation']}  lot={r.get('lot_no')}  ops={r.get('ops_sync_status')}")
        failed = [r for r in pk if r.get("ops_sync_status") == "Failed"]
        if failed:
            nm = failed[0]["name"]
            u = f"{url}/api/resource/Console%20Packing%20Entry/{urllib.parse.quote(nm)}"
            d = json.load(urllib.request.urlopen(urllib.request.Request(u, headers=hdr), timeout=45)).get("data", {})
            print(f"\n  most-recent failed Packing: {nm}")
            print("  ops_error_message:", short(d.get("ops_error_message"), 500))
            print("  payload_snapshot head:", short(d.get("payload_snapshot"), 600))
