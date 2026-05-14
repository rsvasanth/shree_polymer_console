import frappe
from frappe.utils import nowdate
from shree_polymer_console.shree_polymer_console.api import submit_work_planning

def test_full_sync():
    print("--- Starting E2E Work Planning Sync Test ---")
    
    # 1. Clean up old test data to avoid unique ID conflicts
    test_ref_id = "TEST-WP-SYNC-001"
    frappe.db.delete("Console Work Planning", {"reference_id": test_ref_id})
    # Also cleanup by naming convention if needed

    # 2. Ensure Console has the right references
    item_code = "T5141"
    mould_ref = "MLD-5068-A"
    shift_time = "8 Hours - 1"
    workstation = "STATION-01"
    
    bom_no = frappe.db.get_value("Console BOM", {"item": item_code, "is_active": 1})
    if not bom_no:
        print("❌ BOM not found in Console. Please run Master Sync first.")
        return

    # 3. Create a REAL Console Work Planning record
    wp = frappe.get_doc({
        "doctype": "Console Work Planning",
        "reference_id": test_ref_id,
        "date": nowdate(),
        "inspection_type": "WORK_PLANNING",
        "shift_type": shift_time,
        "shift_series": "A",
        "scan_supervisor": "TEST_SUPERVISOR",
        "supervisor_id": "HR-EMP-00631",
        "items": [
            {
                "item": item_code,
                "work_station": workstation,
                "bom": bom_no,
                "mould": mould_ref,
                "planned_qty": 100,
                "target_qty": 100
            }
        ]
    })
    wp.insert(ignore_permissions=True)
    print(f"📄 Created Draft Work Planning: {wp.name}")

    # 4. Trigger Submission & Sync
    print(f"📡 Triggering Submission & Sync for {wp.name}...")
    try:
        result = submit_work_planning(wp.name)
        print(f"✅ Submission Response: {result}")
        
        if result and result.get("status") == "Success":
            # orchestration is a list of dicts: [{'target': 'Ops', 'status': 'Success', ...}, ...]
            orchestration = result.get("orchestration", [])
            ops_sync = next((x for x in orchestration if x.get("target") == "Ops"), {})
            
            if ops_sync.get("status") == "Success":
                print(f"🚀 SUCCESS: Work Planning synchronized to Ops!")
                ops_name = ops_sync.get("name")
                print(f"📋 Ops Record created: {ops_name}")
            else:
                print(f"❌ FAILED: Ops synchronization failed. Log ID: {ops_sync.get('log')}")
                print(f"Log Detail: {ops_sync}")
        else:
            print(f"❌ FAILED: {result.get('error') or result}")
            
    except Exception as e:
        print(f"💥 CRITICAL ERROR: {str(e)}")
        import traceback
        traceback.print_exc()

if __name__ == "__main__":
    test_full_sync()
