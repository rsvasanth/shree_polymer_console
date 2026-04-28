
import frappe
import json
from shree_polymer_console.shree_polymer_console.api import initialize_submission, execute_submission_step

def run_test():
    frappe.set_user("Administrator")
    
    with open("/Users/alphaworkz/frappe-bench/payload.json", "r") as f:
        payload = json.load(f)
        
    print("🚀 Initializing submission...")
    res = initialize_submission(payload)
    print("Initialize Result:", json.dumps(res, indent=2, default=str))
    
    if res.get("status") == "Success":
        for target in res.get("target_logs", []):
            if target["target"] == "Ops":
                print(f"📦 Executing Ops step: {target['log_name']}")
                step_res = execute_submission_step(target["log_name"], target)
                print("Step Result:", json.dumps(step_res, indent=2, default=str))
                
                # Verify attachments in the created document
                if step_res.get("status") == "Success":
                    doc_name = step_res["result"].get("name")
                    if doc_name:
                        attachments = frappe.get_all("File", filters={"attached_to_name": doc_name}, fields=["file_url"])
                        print(f"📎 Found {len(attachments)} attachments for {doc_name}:")
                        for a in attachments:
                            print(f"   - {a.file_url}")
    

if __name__ == "__main__":
    run_test()
