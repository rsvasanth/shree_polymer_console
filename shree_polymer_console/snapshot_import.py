"""
Offline Snapshot Import — Shree Polymer Console
=================================================
Provides both:
  1. Web API endpoint — accepts uploaded .json.gz file via multipart POST
  2. Direct pull from Ops site URL — no file needed
  3. bench execute — for server-side file import

Web usage (file upload):
  POST /api/method/shree_polymer_console.snapshot_import.import_web_snapshot
  Body: multipart/form-data with field 'snapshot_file' = <.json.gz file>

Web usage (direct pull from Ops):
  POST /api/method/shree_polymer_console.snapshot_import.pull_from_ops
  Body: { "ops_url": "https://newspp.m.frappe.cloud", "api_key": "...", "api_secret": "..." }

bench usage:
  bench --site smartscreen.local execute shree_polymer_console.snapshot_import.run \\
      --kwargs '{"snapshot_path": "/tmp/console_snapshot_20260311_120000.json.gz"}'
"""

import frappe
import json
import gzip
import os
from frappe.utils import now

BATCH_SIZE = 500


# ─────────────────────────────────────────────────────────────────────────────
# 1. Web endpoint — file upload
# ─────────────────────────────────────────────────────────────────────────────

@frappe.whitelist()
def import_web_snapshot():
    """
    Accept a .json.gz snapshot file uploaded from the browser and import it.

    Usage (from Console UI or curl):
        POST /api/method/shree_polymer_console.snapshot_import.import_web_snapshot
        with multipart field: snapshot_file = <.json.gz file>
    """
    if "snapshot_file" not in frappe.request.files:
        frappe.throw("No file uploaded. Send the snapshot as multipart field 'snapshot_file'.")

    uploaded = frappe.request.files["snapshot_file"]
    raw = uploaded.read()

    try:
        # Try decompressing (gzip)
        decompressed = gzip.decompress(raw)
    except OSError:
        # Maybe it was uploaded uncompressed
        decompressed = raw

    snapshot = json.loads(decompressed.decode("utf-8"))
    result = _do_import(snapshot)

    return {
        "status": "success",
        "message": f"Snapshot imported: {result['inserted']} records inserted, {result['errors']} errors.",
        **result
    }


# ─────────────────────────────────────────────────────────────────────────────
# 2. Web endpoint — direct pull from Ops site (no file needed)
# ─────────────────────────────────────────────────────────────────────────────

@frappe.whitelist()
def pull_from_ops(ops_url=None, api_key=None, api_secret=None):
    """
    Pull snapshot directly from Ops site without needing a file.
    Falls back to Console Device Settings if credentials are not provided.

    Usage:
        POST /api/method/shree_polymer_console.snapshot_import.pull_from_ops
        Body: { "ops_url": "https://newspp.m.frappe.cloud" }
    
    Or with explicit credentials:
        Body: { "ops_url": "...", "api_key": "xxx", "api_secret": "yyy" }
    """
    # Fall back to saved settings if not provided
    settings = frappe.get_single("Console Device Settings")
    ops_url   = (ops_url or "").rstrip("/") or (settings.ops_site_url or "").rstrip("/")
    api_key   = api_key or settings.get_password("ops_api_key", raise_exception=False)
    api_secret = api_secret or settings.get_password("ops_api_secret", raise_exception=False)

    if not ops_url:
        frappe.throw("Ops site URL is required. Configure it in Console Device Settings or pass ops_url.")

    endpoint = f"{ops_url}/api/method/shree_polymer_ops.snapshot_export.generate_web_snapshot"

    headers = {}
    if api_key and api_secret:
        headers["Authorization"] = f"token {api_key}:{api_secret}"

    frappe.logger().info(f"[SnapshotImport] Pulling from: {endpoint}")

    try:
        import requests
        response = requests.get(endpoint, headers=headers, timeout=300, stream=True)
        response.raise_for_status()
    except Exception as e:
        frappe.throw(f"Failed to pull snapshot from Ops: {str(e)}")

    raw = response.content
    try:
        decompressed = gzip.decompress(raw)
    except OSError:
        decompressed = raw

    snapshot = json.loads(decompressed.decode("utf-8"))
    result = _do_import(snapshot)

    return {
        "status": "success",
        "message": f"Snapshot pulled from {ops_url} and imported: {result['inserted']} records.",
        "ops_url": ops_url,
        **result
    }


# ─────────────────────────────────────────────────────────────────────────────
# 3. bench execute entry point
# ─────────────────────────────────────────────────────────────────────────────

def run(snapshot_path=None):
    """
    bench --site smartscreen.local execute shree_polymer_console.snapshot_import.run \\
        --kwargs '{"snapshot_path": "/tmp/console_snapshot.json.gz"}'
    """
    snapshot_path = snapshot_path or "/tmp/console_snapshot_latest.json.gz"
    print(f"\n{'='*60}")
    print(f"Console Offline Snapshot Import (bench)")
    print(f"Site : {frappe.local.site}")
    print(f"File : {snapshot_path}")
    print(f"{'='*60}\n")

    if not os.path.exists(snapshot_path):
        raise FileNotFoundError(f"File not found: {snapshot_path}")

    with gzip.open(snapshot_path, "rb") as f:
        snapshot = json.loads(f.read().decode("utf-8"))

    result = _do_import(snapshot)
    print(f"\n✅ Done! Inserted={result['inserted']}, Skipped={result['skipped']}, Errors={result['errors']}")
    print(f"{'='*60}\n")


# ─────────────────────────────────────────────────────────────────────────────
# Core import logic (shared by all entry points)
# ─────────────────────────────────────────────────────────────────────────────

def _do_import(snapshot):
    meta = snapshot.get("meta", {})
    batch_records = snapshot.get("batch_records", [])

    frappe.logger().info(
        f"[SnapshotImport] Starting import: source={meta.get('site')}, "
        f"exported={meta.get('exported_at')}, records={len(batch_records)}"
    )

    # Clear existing cache
    frappe.db.sql("DELETE FROM `tabConsole Stock Cache`")
    frappe.db.commit()

    # Item name lookup
    item_name_map = {
        i.item_code: i.item_name
        for i in frappe.db.get_all("Console Item", fields=["item_code", "item_name"], limit=20000)
    }

    synced_at = now()
    inserted = 0
    skipped  = 0
    errors   = 0

    for chunk_start in range(0, len(batch_records), BATCH_SIZE):
        chunk = batch_records[chunk_start: chunk_start + BATCH_SIZE]
        for row in chunk:
            try:
                ic  = row.get("item_code")
                wh  = row.get("warehouse")
                bn  = row.get("batch_no")
                if not ic or not wh or not bn:
                    skipped += 1
                    continue

                cache_name  = f"{ic}-{wh}-{bn}"
                item_name   = row.get("item_name") or item_name_map.get(ic) or ic
                available   = float(row.get("available_qty") or 0)

                frappe.db.sql("""
                    INSERT INTO `tabConsole Stock Cache`
                        (name, item_code, item_name, item_group, stock_uom,
                         warehouse, batch_no, spp_batch_no, mix_barcode,
                         available_qty, actual_qty, valuation_rate, synced_at,
                         creation, modified, modified_by, owner, docstatus, idx)
                    VALUES (
                        %(name)s, %(item_code)s, %(item_name)s, %(item_group)s, %(stock_uom)s,
                        %(warehouse)s, %(batch_no)s, %(spp_batch_no)s, %(mix_barcode)s,
                        %(qty)s, %(qty)s, 0, %(synced_at)s,
                        NOW(), NOW(), 'Administrator', 'Administrator', 0, 0
                    )
                    ON DUPLICATE KEY UPDATE
                        available_qty = VALUES(available_qty),
                        actual_qty    = VALUES(actual_qty),
                        spp_batch_no  = VALUES(spp_batch_no),
                        mix_barcode   = VALUES(mix_barcode),
                        synced_at     = VALUES(synced_at),
                        modified      = NOW()
                """, {
                    "name":       cache_name,
                    "item_code":  ic,
                    "item_name":  item_name,
                    "item_group": row.get("item_group") or "",
                    "stock_uom":  row.get("stock_uom") or "Kg",
                    "warehouse":  wh,
                    "batch_no":   bn,
                    "spp_batch_no": row.get("spp_batch_no") or bn,
                    "mix_barcode":  row.get("mix_barcode") or row.get("spp_batch_no") or bn,
                    "qty":         available,
                    "synced_at":   synced_at,
                })
                inserted += 1

            except Exception as e:
                errors += 1
                frappe.logger().error(f"[SnapshotImport] Row error: {str(e)}")

        frappe.db.commit()

    # Reset delta cursor so next delta sync picks up everything after this snapshot
    frappe.db.sql("""
        INSERT INTO `tabSingles` (doctype, field, value)
        VALUES ('Console Device Settings', 'last_synced_event_id', '0')
        ON DUPLICATE KEY UPDATE value = '0'
    """)
    frappe.db.commit()

    frappe.logger().info(f"[SnapshotImport] Done: inserted={inserted}, skipped={skipped}, errors={errors}")

    return {
        "inserted":      inserted,
        "skipped":       skipped,
        "errors":        errors,
        "source_site":   meta.get("site"),
        "exported_at":   meta.get("exported_at"),
        "cursor_reset":  True,
    }
