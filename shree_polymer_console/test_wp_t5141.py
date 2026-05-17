import frappe
from shree_polymer_console.shree_polymer_console.api import save_local_work_planning, submit_work_planning

def execute():
    frappe.init(site="sppconsole-dev.local")
    frappe.connect()
    try:
        print("Starting E2E Work Planning Test for T5141...")
        frappe.set_user("Administrator")
        
        item = "T5141"
        mould = "MLD-5068-A"
        workstation = "P3 : TUNGYU - 100 Ton"
        bom = "BOM-T5141-001"
        
        # Check if shift exists
        shift = frappe.db.get_value("Console Shift Type", {"name": "8 Hours - 1"}, ["name", "shift_series", "start_time"], as_dict=True)
        if not shift:
            shift = frappe.db.get_value("Console Shift Type", {}, ["name", "shift_series", "start_time"], as_dict=True)
            
        supervisor = frappe.db.get_value("Console Employee", {"name": "HR-EMP-00053"}, ["name", "employee_name"], as_dict=True)
        if not supervisor:
            supervisor = frappe.db.get_value("Console Employee", {"role": ["in", ["Moulding Supervisor", "Shift Engineer", "Production Incharge"]]}, ["name", "employee_name"], as_dict=True)

        print(f"Test Data -> Item: {item}, WS: {workstation}, Mould: {mould}, BOM: {bom}, Shift: {shift.name if shift else None}, Supervisor: {supervisor.name if supervisor else None}")

        payload = {
            "inspection_type": "WORK_PLANNING",
            "date": "2026-05-17",
            "shift_type": shift.name,
            "shift_series": shift.shift_series,
            "shift_time": shift.start_time,
            "scan_supervisor": supervisor.employee_name if supervisor else "Supervisor",
            "supervisor_id": supervisor.name if supervisor else "HR-EMP-00053",
            "supervisor_name": supervisor.employee_name if supervisor else "Supervisor",
            "is_add_on": 0,
            "items": [
                {
                    "item": item,
                    "work_station": workstation,
                    "mould": mould,
                    "bom": bom,
                    "planned_qty": 180.0,
                    "target_qty": 180.0
                }
            ]
        }

        # 2. Save Draft
        print("\n--- Step 1: Save Draft ---")
        ref_id = f"TEST-WP-T5141-{frappe.generate_hash(length=8)}"

        save_res = save_local_work_planning(payload, ref_id)
        if save_res.get("status") == "Error":
            print(f"Save failed: {save_res}")
            return
        
        doc_name = save_res.get("name")
        print(f"✅ Draft Saved: {doc_name}")

        # 3. Submit Work Planning
        print("\n--- Step 2: Submit Work Planning (Create Work Orders) ---")
        submit_res = submit_work_planning(doc_name)
        if submit_res.get("status") == "Error":
            print(f"❌ Submit failed: {submit_res}")
            return
        
        print(f"✅ Submitted successfully!")
        
        # 4. Check Transaction Logs
        print("\n--- Step 3: Checking Transaction Logs ---")
        import time
        time.sleep(2) # Give background sync/processing a moment if needed
        logs = frappe.db.get_all("Console Transaction Log", 
            filters={"reference_id": ref_id},
            fields=["name", "target_system", "status", "error_message", "response_payload"]
        )
        
        for log in logs:
            print(f"Log: {log.name} | System: {log.target_system} | Status: {log.status}")
            if log.status == "Failed" or log.error_message:
                print(f"  Error: {log.error_message}")
                print(f"  Response Payload: {log.response_payload}")
                
        print("\nE2E Test Script Completed.")
    finally:
        frappe.destroy()

if __name__ == "__main__":
    execute()
