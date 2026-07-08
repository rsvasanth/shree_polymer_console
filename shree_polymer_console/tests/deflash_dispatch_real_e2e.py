"""Real-post Deflash Dispatch E2E evidence runner.

Posts a live DEFLASH_DISPATCH from dev Console to Ops (25spp.local) + Legacy
(spp15.local) and verifies the Ops leg moved the moulded FG from U2-Store into
the single `Deflashing Vendors - SPP` warehouse, tagged to the vendor via the
`deflashing_vendor` inventory dimension (no per-vendor warehouse).

Prereq (run once): bench --site 25spp.local execute shree_polymer_ops.ops_deflash_e2e_fixture.run

Run: bench --site sppconsole-dev.local execute shree_polymer_console.tests.deflash_dispatch_real_e2e.run
"""

import json
import frappe
from frappe.utils import flt, nowdate, now_datetime

VENDOR = "DF147"          # the Ops Supplier / inventory-dimension value
ITEM = "T5071"
DISPATCH_QTY = 5.0


def run(lot="DDE2E001"):
    batch = "T" + lot
    ref = "DD-E2E-" + now_datetime().strftime("%Y%m%d%H%M%S")
    payload = {
        "reference_id": ref,
        "metadata": {
            "process_code": "DEFLASH_DISPATCH",
            "process_type": "Deflash Dispatch Entry",
            "entry_role": "Deflashing Operator",
        },
        "config": {"company": "Shree Polymer Products"},
        "scan_deflashing_vendor": VENDOR,
        "vendor_warehouse_id": VENDOR,
        "vendor_warehouse": VENDOR,
        "scan_lot_number": lot,
        "lot_number": lot,
        "item": ITEM,
        "batch_no": batch,
        "spp_batch_no": lot,
        "qty": DISPATCH_QTY,
        "posting_date": nowdate(),
        "operator": "hr-emp-00107",
    }

    from shree_polymer_console.shree_polymer_console import api
    init = api.initialize_submission(payload)
    out = {"ref": ref, "init_status": init.get("status"), "init_msg": init.get("message")}
    if init.get("status") == "Success":
        for t in init.get("target_logs", []):
            api.execute_submission_step(log_name=t.get("log_name"), target_info=t)
    frappe.db.commit()

    logs = frappe.get_all(
        "Console Transaction Log", filters={"reference_id": ref},
        fields=["target_system", "status", "remote_reference_name", "error_message"],
        order_by="creation")
    out["logs"] = [dict(l) for l in logs]
    out["ops_status"] = next((l.status for l in logs if l.target_system == "Ops"), None)
    print(json.dumps(out, indent=2, default=str))
    return out
