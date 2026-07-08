import frappe
from shree_polymer_console.shree_polymer_console.api import initialize_submission

def execute():
    frappe.init(site="sppconsole-staging.local")
    frappe.connect()
    print("Testing BULK_CLIP_RELEASE...")
    
    payload = {
        "metadata": {
            "process_code": "BULK_CLIP_RELEASE",
            "reference_id": "BCR-TEST123",
            "run_as": "Administrator"
        },
        "release_data": {
            "clips": ["C-1234", "C-5678"]
        }
    }
    
    try:
        res = initialize_submission(payload)
        import json
        print(json.dumps(res, indent=2, default=str))
    except Exception as e:
        import traceback
        traceback.print_exc()
        
    frappe.db.rollback()
    frappe.destroy()

if __name__ == "__main__":
    execute()
