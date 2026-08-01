"""Real Console->Ops E2E for the U1 transit chain (run on the Console site).

    bench --site sppconsole-dev.local execute \
      shree_polymer_console.shree_polymer_console.tests.u1_transit_real_e2e.run

Dispatches a known FG batch from Unit-2 Store into the Unit-1 Transit Store
(add_to_transit), then receives it into the Unit-1 Store. Verify the Ops stock
moves with the bundle-aware balance query on 25spp.local.
"""

import json
import frappe
from frappe.utils import now_datetime


def _submit(payload):
    from shree_polymer_console.shree_polymer_console import api
    init = api.initialize_submission(payload)
    res = {"ref": payload["reference_id"], "init": init.get("status"), "msg": init.get("message")}
    if init.get("status") == "Success":
        for t in init.get("target_logs", []):
            api.execute_submission_step(log_name=t.get("log_name"), target_info=t)
    frappe.db.commit()
    res["logs"] = [dict(l) for l in frappe.get_all(
        "Console Transaction Log", filters={"reference_id": payload["reference_id"]},
        fields=["target_system", "status", "remote_reference_name", "error_message"])]
    return res


def run(item="P5071", batch="PDDE2E001-1", qty=10, vehicle="TN-01-AB-1234"):
    stamp = now_datetime().strftime("%Y%m%d%H%M%S")
    out = {}

    dispatch = {
        "reference_id": "U1D-E2E-" + stamp,
        "metadata": {"process_code": "U1_DISPATCH"},
        "config": {"company": "Shree Polymer Products"},
        "item_code": item, "batch_no": batch, "spp_batch_no": batch,
        "lot_no": batch, "qty_nos": qty, "vehicle_no": vehicle,
        "source_warehouse": "Unit-2 Store - SPP",
    }
    out["dispatch"] = _submit(dispatch)

    receive = {
        "reference_id": "U1R-E2E-" + stamp,
        "metadata": {"process_code": "U1_RECEIVE"},
        "config": {"company": "Shree Polymer Products"},
        "item_code": item, "batch_no": batch, "qty_nos": qty,
    }
    out["receive"] = _submit(receive)

    print(json.dumps(out, indent=1, default=str))
    return out


def pack(item="P5071", batch="PDDE2E001-1", packed_item="P5071", qty=10):
    """Pack received lots into a carton (Repack) in the Unit-1 Store."""
    stamp = now_datetime().strftime("%Y%m%d%H%M%S")
    barcode = "PK-" + stamp
    payload = {
        "reference_id": "PK-E2E-" + stamp,
        "metadata": {"process_code": "PACKING"},
        "config": {"company": "Shree Polymer Products"},
        "warehouse": "Unit-1 Store - SPP",
        "packed_item": packed_item,
        "barcode_text": barcode,
        "items": [{"item_code": item, "qty": qty, "batch_no": batch}],
    }
    out = _submit(payload)
    out["barcode"] = barcode
    print(json.dumps(out, indent=1, default=str))
    return out
