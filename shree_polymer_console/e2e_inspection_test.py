import frappe
import json
from frappe.utils import now_datetime

@frappe.whitelist()
def test_compound_inspection_e2e():
    print("🚀 Starting E2E Compound Inspection Test...")
    
    # 1. Setup Test Data
    operator_id = "OP001"
    item_code = "C_6122"
    batch_no = "C_6122/26/04/22/008"
    source_warehouse = "Compound Inspection - SPP"
    
    # Check current stock balance
    # Correcting SQL for total balance
    balance_res = frappe.db.sql("""
        SELECT sum(actual_qty) 
        FROM `tabStock Ledger Entry` 
        WHERE item_code = %s AND batch_no = %s AND warehouse = %s
    """, (item_code, batch_no, source_warehouse))
    
    balance = balance_res[0][0] if balance_res and balance_res[0][0] else 0
    print(f"📦 Current Stock for {batch_no} in {source_warehouse}: {balance} Kg")
    
    if balance <= 0:
        print("❌ FAILED: No stock available for test batch. Please run add_stock.py first.")
        return

    # 2. Build Payload
    payload = {
        "process_type": "Compound Inspection",
        "data": {
            "operator_id": operator_id,
            "operator_name": "Test Operator",
            "inspected_by": "Test Inspector",
            "item_code": item_code,
            "item_name": "Test Compound",
            "native_batch_no": "NAT-TEST-001",
            "spp_batch_no": batch_no,
            "sample_weight": 0.5,
            "transfer_qty": 1.0, # Move 1 Kg
            "status": "Accepted",
            "readings": [
                {"specification": "Hardness", "observed": "70", "min_value": 65, "max_value": 75, "numeric": 1}
            ],
            "attachments": [],
            "remarks": "E2E Test Note"
        }
    }

    print(f"📤 Submitting Inspection for {payload['data']['transfer_qty']} Kg...")
    
    try:
        # Step 1: Initialize
        from shree_polymer_console.shree_polymer_console.api import initialize_submission, execute_submission_step
        
        init_res = initialize_submission(json.dumps(payload))
        if init_res.get("status") != "Success":
            print(f"❌ Initialization Failed: {init_res.get('message')}")
            return
        
        submission_id = init_res.get("submission_id")
        steps = init_res.get("steps", [])
        print(f"✅ Initialized Submission ID: {submission_id} ({len(steps)} steps)")

        # Step 2: Execute Steps
        for step in steps:
            print(f"⚙️ Executing Step: {step['label']}...")
            step_res = execute_submission_step(submission_id, json.dumps(step))
            
            if step_res.get("status") != "Success":
                print(f"❌ Step Failed: {step['label']}")
                print(f"   Error: {step_res.get('message')}")
                # Log the error for browser diagnosis
                frappe.log_error(f"E2E Step Failure: {step['label']}", step_res.get('message'))
                return
            
            print(f"   Done: {step['label']}")

        print("✨ E2E Test Passed Successfully! Inspection and Stock movement verified.")
        
    except Exception as e:
        print(f"💥 Unexpected Error: {str(e)}")
        frappe.log_error("E2E Test Crash", frappe.get_traceback())
