import json, frappe
from frappe.utils import now_datetime

def run(lot="DDE2E001"):
    parent = "P" + lot
    ref = "SL-E2E-" + now_datetime().strftime("%Y%m%d%H%M%S")
    payload = {"reference_id": ref,
        "metadata": {"process_code": "SUB_LOT_PROCESS"},
        "config": {"company": "Shree Polymer Products"},
        "item_code": "P5071", "batch_no": parent, "barcode": parent + "-1",
        "warehouse": "Unit-2 Store - SPP", "sublot_qty": 20, "operator": "hr-emp-00107"}
    from shree_polymer_console.shree_polymer_console import api
    init = api.initialize_submission(payload)
    out = {"ref": ref, "init": init.get("status"), "msg": init.get("message")}
    if init.get("status") == "Success":
        for t in init.get("target_logs", []):
            api.execute_submission_step(log_name=t.get("log_name"), target_info=t)
    frappe.db.commit()
    out["logs"] = [dict(l) for l in frappe.get_all("Console Transaction Log",
        filters={"reference_id": ref}, fields=["target_system","status","remote_reference_name","error_message"])]
    print(json.dumps(out, indent=1, default=str)); return out
