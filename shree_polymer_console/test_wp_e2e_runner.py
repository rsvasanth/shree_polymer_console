import frappe
from shree_polymer_console.shree_polymer_console.api import save_local_work_planning, submit_work_planning

def execute():
    frappe.init(site="sppconsole-dev.local")
    frappe.connect()
    try:
        print("Starting E2E Work Planning Test...")
        frappe.set_user("Administrator")
        
        # 1. Gather Test Data
        print("Gathering test data...")
        mould_doc = frappe.db.get_value("Console Mould Specification", {}, ["compound_code", "mould_ref"], as_dict=True)
        if not mould_doc:
            print("No Console Mould Specification found.")
            return
            
        item = mould_doc.compound_code
        mould = mould_doc.mould_ref
        workstation = frappe.db.get_value("Console Workstation", {}, "name")
        bom = frappe.db.get_value("Console BOM", {"item": item, "is_active_bom": 1}, "name")
        shift = frappe.db.get_value("Console Shift Type", {}, ["name", "shift_series", "start_time"], as_dict=True)
        supervisor = frappe.db.get_value("Console Employee", {"role": ["in", ["Moulding Supervisor", "Shift Engineer", "Production Incharge"]]}, ["name", "employee_name"], as_dict=True)

        if not all([item, workstation, mould, shift, supervisor]):
            print("Missing master data. Falling back to dummy creation if needed.")
            if not item: print("Missing Item")
            if not workstation: print("Missing Workstation")
            if not mould: print("Missing Mould")
            if not shift: print("Missing Shift")
            if not supervisor: print("Missing Supervisor")
            return

        print(f"Test Data -> Item: {item}, WS: {workstation}, Mould: {mould}, BOM: {bom}, Shift: {shift.name}, Supervisor: {supervisor.name}")

        payload = {
            "inspection_type": "WORK_PLANNING",
            "date": "2026-05-15",
            "shift_type": shift.name,
            "shift_series": shift.shift_series,
            "shift_time": shift.start_time,
            "scan_supervisor": supervisor.name,
            "supervisor_id": supervisor.name,
            "supervisor_name": supervisor.employee_name,
            "is_add_on": 0,
            "items": [
                {
                    "item": item,
                    "work_station": workstation,
                    "mould": mould,
                    "bom": bom
                }
            ]
        }

        # 2. Save Draft
        print("\n--- Step 1: Save Draft ---")
        ref_id = "TEST-WP-E2E"
        # Ensure cleanup of old test
        frappe.db.sql("DELETE FROM `tabConsole Work Planning` WHERE reference_id=%s", ref_id)
        frappe.db.commit()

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
        logs = frappe.db.get_all("Console Transaction Log", 
            filters={"reference_document": doc_name},
            fields=["name", "target_system", "sync_status", "error_message"]
        )
        
        for log in logs:
            print(f"Log: {log.name} | System: {log.target_system} | Status: {log.sync_status} | Error: {log.error_message}")
            if log.sync_status == "Failed":
                print(f"⚠️ Warning: Sync to {log.target_system} failed. Check error above.")
                
        print("\nE2E Test Script Completed.")
    finally:
        frappe.destroy()

if __name__ == "__main__":
    execute()
