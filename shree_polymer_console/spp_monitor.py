"""Live cloud-staging monitor — Console + Ops (via Console-stored creds) + Legacy.
Per-tick: counts and recent items by status, plus any Ops/Legacy errors since the
last tick. Designed to be invoked from a `bench --site sppconsole-staging.local execute`
loop. NEVER touches spp15.frappe.cloud (prod legacy).
"""
import frappe
import json
import datetime
import urllib.request
import urllib.parse

STATE_PATH = "/tmp/spp_monitor_state.json"


def _http_get(url, headers, timeout=30):
    req = urllib.request.Request(url, headers=headers)
    return json.load(urllib.request.urlopen(req, timeout=timeout))


def _settings():
    s = frappe.get_single("Console Device Settings")
    return s


def _ops_headers(s):
    key = s.get_password("ops_api_key")
    secret = s.get_password("ops_api_secret")
    return {"Authorization": f"token {key}:{secret}"}


def _legacy_headers(s):
    key = s.get_password("legacy_bridge_api_key")
    secret = s.get_password("legacy_bridge_api_secret")
    return {"Authorization": f"token {key}:{secret}"}


def _load_state():
    try:
        return json.load(open(STATE_PATH))
    except Exception:
        return {}


def _save_state(state):
    json.dump(state, open(STATE_PATH, "w"))


def _remote_list(base, headers, doctype, fields, filters=None, limit=10, order_by="creation desc"):
    q = {"fields": json.dumps(fields), "limit_page_length": str(limit), "order_by": order_by}
    if filters:
        q["filters"] = json.dumps(filters)
    url = f"{base.rstrip('/')}/api/resource/{urllib.parse.quote(doctype)}?{urllib.parse.urlencode(q)}"
    try:
        return _http_get(url, headers).get("data", [])
    except Exception as e:
        return f"ERR {doctype}: {e}"


def run():
    state = _load_state()
    last_seen = state.get("last_seen", {})  # per-key "creation" we've already reported
    now = datetime.datetime.utcnow().isoformat()
    print(f"\n========== TICK {now}Z ==========")

    s = _settings()
    ops_url = s.ops_site_url
    legacy_url = s.legacy_bridge_url

    # Prod-boundary guard — never touch spp15
    for u in (ops_url, legacy_url):
        if u and "spp15.frappe.cloud" in u:
            print(f"⛔ PROD BOUNDARY HIT in config ({u}); refusing all calls this tick.")
            return

    # -------- CONSOLE (local view, via direct API) --------
    # We use the Console-staging API token bundled in ~/.spp-cloud-creds.json
    import os
    creds = json.load(open(f"{os.path.expanduser('~')}/.spp-cloud-creds.json"))["console_m"]
    cons_url = creds["url"]
    cons_hdr = {"Authorization": f"token {creds['api_key']}:{creds['api_secret']}"}

    cons_logs = _remote_list(
        cons_url, cons_hdr, "Console Transaction Log",
        ["name", "creation", "process_code", "target_system", "status", "reference_id", "remote_log_name"],
        filters={"creation": [">", last_seen.get("console_log", "2026-06-26 00:00:00")]},
        limit=40, order_by="creation asc",
    )
    print("\n-- Console Transaction Log (new since last tick) --")
    if isinstance(cons_logs, str):
        print(" ", cons_logs)
    elif not cons_logs:
        print("  (none)")
    else:
        for r in cons_logs:
            mark = "✅" if r["status"] == "Success" else ("❌" if r["status"] == "Failed" else "·")
            print(f"  {mark} {r['creation']}  {r['target_system']:6} {r['process_code']:24} {r['status']:8} ref={r.get('reference_id')}")
        last_seen["console_log"] = cons_logs[-1]["creation"]

    # Quick rolling counts by target+status
    counts = {}
    rolling = _remote_list(
        cons_url, cons_hdr, "Console Transaction Log",
        ["target_system", "status"],
        limit=400,
    )
    if not isinstance(rolling, str):
        for r in rolling:
            k = (r["target_system"], r["status"])
            counts[k] = counts.get(k, 0) + 1
        print("\n-- Console Transaction Log rolling status (last 400) --")
        for k in sorted(counts):
            print(f"   {k[0]:8} {k[1]:8} {counts[k]}")

    # Device-settings sync heartbeat
    cons_settings = _remote_list(
        cons_url, cons_hdr, "Console Device Settings",
        ["last_sync_time", "background_sync_status", "connection_status", "last_health_check"],
        limit=1,
    )
    if not isinstance(cons_settings, str) and cons_settings:
        cs = cons_settings[0]
        print("\n-- Console sync heartbeat --")
        print(f"   connection={cs.get('connection_status')}  last_health={cs.get('last_health_check')}")
        print(f"   last_sync={cs.get('last_sync_time')}")
        print(f"   bg_status={(cs.get('background_sync_status') or '')[:200]}")

    # -------- OPS (via creds stored on this Console site) --------
    if ops_url and "spp15" not in ops_url:
        try:
            oh = _ops_headers(s)
            # Discover the actual MES Transaction Log fields once per tick
            sample = _remote_list(ops_url, oh, "MES Transaction Log", ["name"], limit=1)
            ops_fields = ["name", "creation", "status"]
            if isinstance(sample, list) and sample:
                doc_url = f"{ops_url.rstrip('/')}/api/resource/MES%20Transaction%20Log/{urllib.parse.quote(sample[0]['name'])}"
                try:
                    doc = _http_get(doc_url, oh).get("data", {})
                    for f in ("process_code", "process_type", "idempotency_key",
                              "error_message", "error", "reference_id"):
                        if f in doc and f not in ops_fields:
                            ops_fields.append(f)
                except Exception:
                    pass
            ops_logs = _remote_list(
                ops_url, oh, "MES Transaction Log", ops_fields,
                filters={"creation": [">", last_seen.get("ops_log", "2026-06-26 00:00:00")]},
                limit=40, order_by="creation asc",
            )
            print(f"\n-- Ops MES Transaction Log (new since last tick) @ {ops_url} --")
            if isinstance(ops_logs, str):
                print(" ", ops_logs)
            elif not ops_logs:
                print("  (none)")
            else:
                for r in ops_logs:
                    mark = "✅" if r["status"] == "Success" else ("❌" if r["status"] == "Failed" else "·")
                    pc = r.get("process_code") or r.get("process_type") or "?"
                    key = r.get("idempotency_key") or r.get("reference_id") or ""
                    err = (r.get("error_message") or r.get("error") or "")[:120].replace("\n", " ")
                    print(f"  {mark} {r['creation']}  {pc:24} {r['status']:8} key={key} {err}")
                last_seen["ops_log"] = ops_logs[-1]["creation"]

            ops_errs = _remote_list(
                ops_url, oh, "Error Log",
                ["name", "creation", "method", "error"],
                filters={"creation": [">", last_seen.get("ops_err", "2026-06-26 00:00:00")]},
                limit=10, order_by="creation asc",
            )
            print("\n-- Ops Error Log (new) --")
            if isinstance(ops_errs, str):
                print(" ", ops_errs)
            elif not ops_errs:
                print("  (none)")
            else:
                for r in ops_errs:
                    e = (r.get("error") or "")[:200].replace("\n", " ")
                    print(f"  ❌ {r['creation']}  {r.get('method') or '?'}  {e}")
                last_seen["ops_err"] = ops_errs[-1]["creation"]
        except Exception as e:
            print(f"\n-- Ops: connection error: {e}")

    # -------- LEGACY (sppmaster) --------
    if legacy_url and "spp15" not in legacy_url:
        try:
            lh = _legacy_headers(s)
            leg_errs = _remote_list(
                legacy_url, lh, "Error Log",
                ["name", "creation", "method", "error"],
                filters={"creation": [">", last_seen.get("legacy_err", "2026-06-26 00:00:00")]},
                limit=10, order_by="creation asc",
            )
            print(f"\n-- Legacy Error Log (new) @ {legacy_url} --")
            if isinstance(leg_errs, str):
                print(" ", leg_errs)
            elif not leg_errs:
                print("  (none)")
            else:
                for r in leg_errs:
                    e = (r.get("error") or "")[:200].replace("\n", " ")
                    print(f"  ❌ {r['creation']}  {r.get('method') or '?'}  {e}")
                last_seen["legacy_err"] = leg_errs[-1]["creation"]
        except Exception as e:
            print(f"\n-- Legacy: connection error: {e}")

    state["last_seen"] = last_seen
    _save_state(state)
