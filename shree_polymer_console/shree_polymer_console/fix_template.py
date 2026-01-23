
import frappe
import json

def execute():
    try:
        # Get the MIXING_PROCESS template
        template = frappe.get_doc("Console Process Template", "MIXING_PROCESS")
        
        # Find the create_stock_entry action
        action_found = False
        for action in template.actions:
            if action.action_id == "create_stock_entry":
                action_found = True
                payload = json.loads(action.payload_template)
                
                # Add/Update warehouse fields
                # For Manufacture: 
                # from_warehouse is usually source like WIP or Store (where RM is)
                # to_warehouse is target (where FG goes)
                payload["from_warehouse"] = "{{config.wip_warehouse}}"
                payload["to_warehouse"] = "{{config.target_warehouse}}"
                
                action.payload_template = json.dumps(payload, indent=2)
                print(f"Updated payload for {action.action_id}")
                break
        
        if action_found:
            template.save()
            frappe.db.commit()
            print("Successfully updated MIXING_PROCESS template.")
        else:
            print("Action 'create_stock_entry' not found in template.")
            
    except Exception as e:
        print(f"Error updating template: {e}")
        frappe.log_error(frappe.get_traceback())

if __name__ == "__main__":
    execute()
