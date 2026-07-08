import frappe
from shree_polymer_console.shree_polymer_console.api import execute_submission_step
import json

def execute():
    frappe.init(site="sppconsole-staging.local")
    frappe.connect()
    
    # Get the logs we just created in the previous test
    logs = frappe.get_all("Console Transaction Log", filters={"process_code": "BULK_CLIP_RELEASE"}, order_by="creation desc", limit=2)
    for log in logs:
        try:
            print(f"Executing log: {log.name}")
            res = execute_submission_step(log.name)
            print(json.dumps(res, indent=2, default=str))
        except Exception as e:
            import traceback
            traceback.print_exc()

    frappe.db.rollback()
    frappe.destroy()

if __name__ == "__main__":
    execute()
