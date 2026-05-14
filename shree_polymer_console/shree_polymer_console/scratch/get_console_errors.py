import frappe

def get_logs():
    logs = frappe.get_all("Error Log", 
                         fields=["name", "error", "creation"], 
                         order_by="creation desc", 
                         limit=5)
    for log in logs:
        print(f"ID: {log.name} | Created: {log.creation}")
        print("-" * 40)
        print(log.error)
        print("=" * 80)

if __name__ == "__main__":
    frappe.init(site="sppconsole-dev.local")
    frappe.connect()
    get_logs()
