
import frappe
import json
import os
import requests
from shree_polymer_console.shree_polymer_console.api import submit_process

def run():
    print("Starting generation...")
    # CWD might be 'sites' directory when running bench execute
    cwd = os.getcwd()
    candidates = [
        os.path.join(cwd, "mixing_payload_actual.json"),
        os.path.join(cwd, "../mixing_payload_actual.json"),
        os.path.abspath(os.path.join(frappe.utils.get_bench_path(), "mixing_payload_actual.json"))
    ]
    
    input_file = None
    for path in candidates:
        if os.path.exists(path):
            input_file = path
            break
            
    if not input_file:
        print(f"File not found in any of: {candidates}")
        return

    output_file = os.path.join(os.path.dirname(input_file), "final_transaction_payload.json")
    
    print(f"Reading from: {input_file}")
    print(f"Writing to: {output_file}")

    # --- FIX TEMPLATE STEP ---
    # --- FIX TEMPLATE ACTIONS ---
    try:
        print("Applying fixes to MIXING_PROCESS template actions...")
        
        # 1. Fix create_stock_entry
        row_se = frappe.db.get_value("Console Payload Action", 
            {"parent": "MIXING_PROCESS", "action_id": "create_stock_entry"}, "name")
        
        if row_se:
            current_payload = frappe.db.get_value("Console Payload Action", row_se, "payload_template")
            payload = json.loads(current_payload or "{}")
            
            # Update Stock Entry fields
            payload["from_warehouse"] = "{{config.wip_warehouse}}"
            payload["to_warehouse"] = "{{config.target_warehouse}}"
            payload["purpose"] = "Manufacture"
            payload["__submit"] = 1
            
            frappe.db.set_value("Console Payload Action", row_se, "payload_template", json.dumps(payload, indent=2))
            print(f"✅ Updated create_stock_entry (row {row_se})")
        else:
            print("⚠️ create_stock_entry action not found")

        # 2. Fix create_work_order
        row_wo = frappe.db.get_value("Console Payload Action", 
            {"parent": "MIXING_PROCESS", "action_id": "create_work_order"}, "name")
            
        if row_wo:
            current_payload = frappe.db.get_value("Console Payload Action", row_wo, "payload_template")
            payload = json.loads(current_payload or "{}")
            
            # Update Work Order fields
            payload["transfer_material_against"] = "Work Order"
            payload["__submit"] = 1
            payload["__run_methods"] = ["get_items_and_operations_from_bom"]
            
            frappe.db.set_value("Console Payload Action", row_wo, "payload_template", json.dumps(payload, indent=2))
            print(f"✅ Updated create_work_order (row {row_wo})")
        else:
            print("⚠️ create_work_order action not found")
            
        frappe.db.commit()

    except Exception as e:
        print(f"❌ Error updating template: {e}")
    # -------------------------
    # -------------------------

    with open(input_file, "r") as f:
        input_payload = json.load(f)
    
    # Capture the output
    captured_payload = {}
    
    def mock_post(url, *args, **kwargs):
        print(f"Intercepting POST to {url}")
        # The API sends json={'payload': json_string}
        data = kwargs.get('json', {}).get('payload')
        if data:
            captured_payload['data'] = json.loads(data)
        
        class MockResponse:
            def raise_for_status(self): pass
            def json(self): return {"status": "Success", "message": {"status": "Success"}}
        return MockResponse()

    # Patch requests.post
    requests.post = mock_post
    
    try:
        submit_process(input_payload)
    except Exception as e:
        print(f"Error executing submit_process: {e}")
        frappe.log_error(frappe.get_traceback())
        raise e
    
    if captured_payload.get('data'):
        with open(output_file, "w") as f:
            json.dump(captured_payload['data'], f, indent=2)
        print(f"✅ Successfully generated {output_file}")
    else:
        print("❌ Failed to capture payload.")
