"""Real-post Incoming Inspection E2E — rejection SE on the deflashed P-item.

Rejects pieces of the deflashed FG (P-item, batch P<lot>) produced by the
receipt, moving them Unit-2 Store -> F1 Rejection. Run after the receipt E2E.
    bench --site sppconsole-dev.local execute shree_polymer_console.tests.incoming_inspection_real_e2e.run
"""

import json
import frappe
from frappe.utils import now_datetime

PRODUCED_ITEM = "P5071"
REJECT_NOS = 5


def run(lot="DDE2E001"):
    ref = "II-E2E-" + now_datetime().strftime("%Y%m%d%H%M%S")
    payload = {
        "reference_id": ref,
        "metadata": {"process_code": "INCOMING_INSPECTION",
                     "process_type": "Incoming Inspection",
                     "entry_role": "Quality Inspector"},
        "config": {"company": "Shree Polymer Products"},
        "inspection_type": "Incoming Inspection",
        "lot_no": lot, "scan_lot_number": lot,
        "product_ref_no": PRODUCED_ITEM,
        "total_rejected_qty": REJECT_NOS,
        "status": "Accepted",
        "operator": "hr-emp-00107", "inspector_code": "E2E",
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
