
import frappe
import requests

def debug_sync():
    settings = frappe.get_single("Console Device Settings")
    url = f"{settings.ops_site_url}/api/method/shree_polymer_ops.sync_api.get_console_bootstrap_data"
    
    print(f"Fetching from {url}...")
    
    headers = {
        "Authorization": f"token {settings.ops_api_key}:{settings.get_password('ops_api_secret')}"
    }
    
    try:
        response = requests.get(url, headers=headers)
        if response.status_code != 200:
            print(f"Error: {response.status_code} - {response.text}")
            return
            
        data = response.json()
        if "message" in data:
            data = data["message"]
            
        employees = data.get("employees", [])
        print(f"Total Employees in Payload: {len(employees)}")
        
        found = False
        for emp in employees:
            if emp.get("name") == "HR-EMP-00611":
                print(f"FOUND Employee: {emp}")
                found = True
                break
        
        if not found:
            print("Employee HR-EMP-00611 NOT FOUND in payload.")
            
    except Exception as e:
        print(f"Exception: {str(e)}")

if __name__ == "__main__":
    debug_sync()
