"""
Debug script to check Console Device Settings credentials
Run: bench --site [site-name] execute apps/shree_polymer_console/debug_creds.py
"""
import frappe

def check_credentials():
    frappe.init(site=frappe.local.site)
    frappe.connect()
    
    settings = frappe.get_single("Console Device Settings")
    
    print("\n=== Console Device Settings Debug ===")
    print(f"Ops Site URL: {settings.ops_site_url}")
    print(f"ops_api_key (raw field): {settings.ops_api_key}")
    print(f"ops_api_secret (raw field): {settings.ops_api_secret}")
    
    # Try to get the password fields
    try:
        key = settings.get_password("ops_api_key", raise_exception=False)
        secret = settings.get_password("ops_api_secret", raise_exception=False)
        
        print(f"\nRetrieved via get_password():")
        print(f"API Key: {key if key else '(empty)'}")
        print(f"API Secret: {secret if secret else '(empty)'}")
        
        if key and secret:
            print(f"\n✅ Both credentials are stored correctly")
            print(f"Authorization header would be: token {key[:10]}...:{secret[:10]}...")
        else:
            print(f"\n❌ One or both credentials are missing!")
            if not key:
                print("  - API Key is missing")
            if not secret:
                print("  - API Secret is missing")
    except Exception as e:
        print(f"\n❌ Error retrieving credentials: {str(e)}")
    
    frappe.destroy()

if __name__ == "__main__":
    check_credentials()
