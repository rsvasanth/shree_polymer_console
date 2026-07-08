import frappe
import unittest
import json
from shree_polymer_console.shree_polymer_console.api import submit_work_planning

class TestWorkPlanningSync(unittest.TestCase):
    def setUp(self):
        # Ensure we have a clean slate or at least know our IDs
        self.item_code = "T5046"
        self.shift_type = "Shift A"
        self.supervisor_id = "HR-EMP-00156" # Assuming this exists or using a dummy
        
        # Create a supervisor if not exists
        if not frappe.db.exists("Console Employee", self.supervisor_id):
            frappe.get_doc({
                "doctype": "Console Employee",
                "employee_id": self.supervisor_id,
                "employee_name": "Test Supervisor",
                "status": "Active"
            }).insert(ignore_permissions=True)

        # Seed Console Work Plan Item Target for (T5046, Shift A) so the
        # Phase A validate rule (target qty must be configured) passes.
        wpit_name = f"WPIT-TEST-{self.item_code}-{self.shift_type}".replace(" ", "-")
        if not frappe.db.exists("Console Work Plan Item Target", wpit_name):
            frappe.get_doc({
                "doctype": "Console Work Plan Item Target",
                "ops_name": wpit_name,
                "item": self.item_code,
                "shift_type": self.shift_type,
                "shift_series": "A",
                "target_qty": 145,
                "is_active": 1,
            }).insert(ignore_permissions=True)

    def test_end_to_end_sync(self):
        """
        Test the full flow: submission -> local save -> payload generation -> remote push.
        """
        print(f"\n🚀 Testing End-to-End Sync for Work Planning...")
        
        # 1. Define Test Payload
        test_payload = {
            "inspection_type": "WORK_PLANNING",
            "date": frappe.utils.nowdate(),
            "shift_type": self.shift_type,
            "shift_series": "A",
            "shift_time": "06:00:00",
            "scan_supervisor": "SUPERVISOR123",
            "supervisor_id": self.supervisor_id,
            "supervisor_name": "Test Supervisor",
            "items": [
                {
                    "item": self.item_code,
                    "bom": "BOM-T5046-003",
                    "work_station": "P11 : TUNGYU - 150 Ton",
                    "mould": "MLD-5068-A",
                    "planned_qty": 100,
                    "target_qty": 145
                }
            ]
        }

        from shree_polymer_console.shree_polymer_console.api import save_local_work_planning as create_local_work_planning
        
        # 2. Create Local Plan (Draft)
        print(f"  ~ Creating Local Work Planning (Draft)...")
        reference_id = f"WP-TEST-{int(frappe.utils.now_datetime().timestamp())}"
        create_res = create_local_work_planning(test_payload, reference_id)
        
        if create_res.get("status") == "Error":
            print(f"    ❌ Creation failed: {create_res}")
        self.assertEqual(create_res.get("status"), "Saved")
        doc_name = create_res.get("name")
        print(f"  ✅ Draft created: {doc_name}")

        # 3. Call Submit API
        print(f"  ~ Submitting Work Planning...")
        result = submit_work_planning(doc_name)
        
        # 4. Verify Result
        if result.get("status") != "Success":
            print(f"    ❌ Submission failed: {result}")
        self.assertEqual(result.get("status"), "Success")
        ref_id = result.get("reference_id")
        self.assertEqual(ref_id, reference_id)
        print(f"  ✅ Local record submitted: {ref_id}")

        # 5. Verify Transaction Logs
        print(f"  ~ Verifying Transaction Logs...")
        logs = frappe.get_all("Console Transaction Log", filters={"reference_id": ref_id}, fields=["target_system", "status", "name", "response_payload"])
        
        targets_found = [log.target_system for log in logs]
        self.assertIn("Ops", targets_found)
        self.assertIn("Legacy", targets_found)
        
        for log in logs:
            print(f"  ~ Target: {log.target_system} | Status: {log.status} | Log: {log.name}")
            # If any failed, show why
            if log.status != "Success":
                print(f"    ❌ Failure in {log.target_system}: {log.response_payload}")
            
            self.assertEqual(log.status, "Success", f"Sync failed for {log.target_system}")

        print(f"✅ End-to-End Sync Test Passed for {ref_id}!\n")

def run_test():
    suite = unittest.TestLoader().loadTestsFromTestCase(TestWorkPlanningSync)
    runner = unittest.TextTestRunner(verbosity=2)
    runner.run(suite)
