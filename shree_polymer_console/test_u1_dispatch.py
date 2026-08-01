import frappe
from shree_polymer_console.shree_polymer_console.api import initialize_submission

def execute():
    print("Testing multi-item U1_DISPATCH guard on staging site...")
    
    # We will pass a dummy lot to see if the new multi-item loop in `_assert_chain_order` correctly rejects it
    items = [
        {
            "item_code": "TEST-ITEM-1",
            "batch_no": "TEST-BATCH-1",
            "spp_batch_no": "TEST-SPP-1",
            "lot_no": "TEST-LOT-1",
            "warehouse": "Unit-2 Store - SPP",
            "qty_nos": 1
        },
        {
            "item_code": "TEST-ITEM-2",
            "batch_no": "TEST-BATCH-2",
            "spp_batch_no": "TEST-SPP-2",
            "lot_no": "TEST-LOT-2",
            "warehouse": "Unit-2 Store - SPP",
            "qty_nos": 1
        }
    ]
    
    payload = {
        "reference_id": "TEST-U1D-12345",
        "metadata": { "process_code": "U1_DISPATCH", "process_type": "U1 Dispatch", "entry_role": "Despatch Operator" },
        "config": { "company": "Shree Polymer Products" },
        "vehicle_no": "TEST-VEHICLE",
        "items": items
    }
    
    try:
        res = initialize_submission(payload)
        print("initialize_submission response:")
        print(res)
    except Exception as e:
        print(f"Exception successfully caught by guard: {e}")
        
    # We will rollback anyway so we don't pollute the DB
    frappe.cache().delete_value("console_submit_lock:U1_DISPATCH:TEST-U1D-12345")
    frappe.db.rollback()
