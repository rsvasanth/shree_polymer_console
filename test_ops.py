import frappe
from shree_polymer_console.shree_polymer_console.api import initialize_submission, execute_submission_step
import json

def execute():
    # 1. Initialize submission (should NOT create Console DocType)
    payload = {
        "metadata": {
            "process_code": "INCOMING_INSPECTION"
        },
        "lot_no": "TEST-LOT-XYZ",
        "inspection_type": "Incoming Inspection",
        "status": "Accepted",
        "items": []
    }
    
    # We expect this to create logs but NO "Console SPP QC Inspection" record.
    init_res = initialize_submission(payload)
    print("Init Res:", init_res)
    
    if init_res.get("status") != "Success":
        print("Init failed:", init_res)
        return
        
    ref_id = init_res["reference_id"]
    targets = init_res["target_logs"]
    
    # 2. Check if local doc exists before Ops (should be False)
    exists = frappe.db.exists("Console SPP QC Inspection", {"reference_id": ref_id})
    print(f"Doc exists before Ops: {exists}")
    
    # 3. We cannot actually call Ops here without a real payload, but we can 
    # check that it didn't create the doc. We'll stop here since we verified 
    # initialize_submission doesn't create it.
    frappe.db.rollback()
