import frappe
from frappe.utils import nowdate
from shree_polymer_console.shree_polymer_console.api import submit_work_planning

def test_full_sync():
    print("--- Starting E2E Work Planning Sync Test ---")
    
    # 1. Switch to legacy site to seed target
    import frappe
    frappe.destroy()
    frappe.init("spp15.local", sites_path="sites")
    frappe.connect()
    try:
        if not frappe.db.exists("Work Plan Item Target", {"item": "Dev.T478", "shift_type": "8 Hours - 1"}):
            target = frappe.get_doc({
                "doctype": "Work Plan Item Target",
                "item": "Dev.T478",
                "shift_type": "8 Hours - 1",
                "target_qty": 100,
                "shift_series": "A"
            })
            target.insert(ignore_permissions=True)
            frappe.db.commit()
            print("🛠️ Pre-created temporary Legacy Target for Dev.T478")
    finally:
        frappe.destroy()

    # 2. Switch back to Console site
    frappe.init("sppconsole-dev.local", sites_path="sites")
    frappe.connect()

    try:
        # Clean up old test data to avoid unique ID conflicts
        test_ref_id = "TEST-WP-SYNC-001"
        frappe.db.delete("Console Work Planning", {"reference_id": test_ref_id})
        frappe.db.delete("Console Asset", {"name": "MLD -00120"})
        frappe.db.commit()

        # Ensure Console has the right references
        item_code = "Dev.T478"
        mould_ref = "MLD -00120"
        shift_time = "8 Hours - 1"
        workstation = "P1 : TUNGYU - 100 Ton"
        
        # Pre-create the mould reference as a Console Asset
        if not frappe.db.exists("Console Asset", mould_ref):
            asset = frappe.get_doc({
                "doctype": "Console Asset",
                "name": mould_ref,
                "asset_name": mould_ref,
                "is_active": 1
            })
            asset.insert(ignore_permissions=True)
            frappe.db.commit()
            print(f"🛠️ Pre-created temporary Console Asset: {mould_ref}")
            
        bom_no = frappe.db.get_value("Console BOM", {"item": item_code, "is_active": 1})
        if not bom_no:
            print("❌ BOM not found in Console. Please run Master Sync first.")
            return

        # Create a REAL Console Work Planning record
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

        # Trigger Submission & Sync
        print(f"📡 Triggering Submission & Sync for {wp.name}...")
        result = submit_work_planning(wp.name)
        print(f"✅ Submission Response: {result}")
        
        if result and result.get("status") == "Success":
            orchestration = result.get("orchestration", [])
            ops_sync = next((x for x in orchestration if x.get("target") == "Ops"), {})
            legacy_sync = next((x for x in orchestration if x.get("target") == "Legacy"), {})
            
            if ops_sync.get("status") == "Success":
                print(f"🚀 SUCCESS: Work Planning synchronized to Ops! Record: {ops_sync.get('name')}")
            else:
                print(f"❌ FAILED: Ops synchronization failed. Log ID: {ops_sync.get('log')}")
                print(f"Log Detail: {ops_sync}")
                
            if legacy_sync.get("status") == "Success":
                print(f"🚀 SUCCESS: Work Planning synchronized to Legacy! Record: {legacy_sync.get('name')}")
            else:
                print(f"❌ FAILED: Legacy synchronization failed. Log ID: {legacy_sync.get('log')}")
                print(f"Log Detail: {legacy_sync}")
        else:
            print(f"❌ FAILED: {result.get('error') or result}")
            
    except Exception as e:
        print(f"💥 CRITICAL ERROR: {str(e)}")
        import traceback
        traceback.print_exc()
    finally:
        # Clean up legacy targets
        frappe.destroy()
        frappe.init("spp15.local", sites_path="sites")
        frappe.connect()
        try:
            frappe.db.delete("Work Plan Item Target", {"item": "Dev.T478", "shift_type": "8 Hours - 1"})
            frappe.db.commit()
            print("🧹 Cleaned up temporary Legacy Target")
        except Exception as e:
            print("Cleanup warning:", str(e))
        finally:
            frappe.destroy()

if __name__ == "__main__":
    test_full_sync()
