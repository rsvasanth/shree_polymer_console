"""Real-post Deflash Receiving E2E evidence runner.

Consumes the dispatched moulded stock back from the vendor (from
`Deflashing Vendors - SPP` filtered by the `deflashing_vendor` dimension) and
produces the deflashed FG (P-item, batch P<lot>) into Unit-2 Store + scrap.

Prereq: run the dispatch E2E first so the vendor holds T<lot> stock tagged to
the vendor. Run:
    bench --site sppconsole-dev.local execute shree_polymer_console.tests.deflash_receiving_real_e2e.run
"""

import json
import frappe
from frappe.utils import nowdate, now_datetime
from erpnext.stock.doctype.batch.batch import get_batch_qty

VENDOR = "DF147"
RECEIVED_ITEM = "T5071"
PRODUCED_ITEM = "P5071"
PRODUCT_WEIGHT = 3.0
SCRAP_WEIGHT = 0.4
QTY_NOS = 100


def run(lot="DDE2E001"):
    t_batch, p_batch = "T" + lot, "P" + lot
    ref = "DR-E2E-" + now_datetime().strftime("%Y%m%d%H%M%S")
    payload = {
        "reference_id": ref,
        "metadata": {"process_code": "DEFLASH_RECEIVING",
                     "process_type": "Deflash Receipt Entry",
                     "entry_role": "Deflashing Operator"},
        "config": {"company": "Shree Polymer Products"},
        "scan_deflashing_vendor": VENDOR, "vendor_warehouse_id": VENDOR,
        "scan_lot_number": lot, "lot_number": lot,
        "item": RECEIVED_ITEM, "production_item": PRODUCED_ITEM,
        "batch_no": t_batch, "spp_batch_no": lot,
        "product_weight": PRODUCT_WEIGHT, "scrap_weight": SCRAP_WEIGHT,
        "qty_received_nos": QTY_NOS, "posting_date": nowdate(),
        "operator": "hr-emp-00107",
    }
    from shree_polymer_console.shree_polymer_console import api
    init = api.initialize_submission(payload)
    out = {"ref": ref, "init_status": init.get("status"), "init_msg": init.get("message")}
    if init.get("status") == "Success":
        for t in init.get("target_logs", []):
            api.execute_submission_step(log_name=t.get("log_name"), target_info=t)
    frappe.db.commit()
    logs = frappe.get_all("Console Transaction Log", filters={"reference_id": ref},
        fields=["target_system", "status", "remote_reference_name", "error_message"], order_by="creation")
    out["logs"] = [dict(l) for l in logs]
    out["ops_status"] = next((l.status for l in logs if l.target_system == "Ops"), None)
    print(json.dumps(out, indent=2, default=str))
    return out
