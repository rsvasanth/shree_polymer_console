import frappe

def execute():
    frappe.init(site="sppconsole-dev.local")
    frappe.connect()
    try:
        log = frappe.db.get_all('Console Transaction Log', filters={'name': 'sk6h4c58uc'}, fields=['*'])
        if log:
            for k, v in log[0].items():
                print(f"{k}: {v}")
    finally:
        frappe.destroy()

if __name__ == "__main__":
    execute()
