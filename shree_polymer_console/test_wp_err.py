import frappe

def execute():
    frappe.init(site="sppconsole-dev.local")
    frappe.connect()
    try:
        log = frappe.db.get_value('Console Transaction Log', 'ktn722hfsu', ['name', 'request_payload', 'response_payload'], as_dict=True)
        if log:
            print("LOG NAME:", log.name)
            import json
            print("REQUEST PAYLOAD:")
            print(json.dumps(json.loads(log.request_payload), indent=2))
            print("RESPONSE PAYLOAD:")
            print(json.dumps(json.loads(log.response_payload), indent=2))
    finally:
        frappe.destroy()

if __name__ == "__main__":
    execute()
