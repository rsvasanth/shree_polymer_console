import frappe
from frappe.tests.utils import FrappeTestCase
from shree_polymer_console.shree_polymer_console.api import get_rejected_compound_inspections

class TestDeviationAPI(FrappeTestCase):

    def setUp(self):
        self.batch_name = "TEST_DEV_BATCH_1"
        self.item_code = "TEST_CMP_DEV"
        self.warehouse = "Compound Inspection - SPP"
        
        # Clean up old test data properly via delete_doc to clear children
        frappe.delete_doc("Console Quality Inspection", "OPS-QI-999", ignore_missing=True, force=True)
        frappe.delete_doc("Console Quality Inspection", "TEST-QI-001", ignore_missing=True, force=True)
        
        # SQL purge of child tables to ensure no orphaned entries collide
        frappe.db.sql("DELETE FROM `tabConsole Quality Inspection Reading` WHERE parent IN ('OPS-QI-999', 'TEST-QI-001')")
        frappe.db.sql("DELETE FROM `tabConsole Compound Inspection Reading` WHERE parent=%s", (self.batch_name,))
        frappe.db.sql("DELETE FROM `tabConsole Stock Cache` WHERE batch_no=%s", (self.batch_name,))
        frappe.db.sql("DELETE FROM `tabConsole Compound Inspection` WHERE batch_no=%s", (self.batch_name,))
        frappe.db.sql("DELETE FROM `tabConsole Compound Deviation` WHERE batch_no=%s", (self.batch_name,))
        frappe.db.commit()

        # Insert shadow cache instead of standard Bin/Item/Batch
        cache_doc = frappe.get_doc({
            "doctype": "Console Stock Cache",
            "item_code": self.item_code,
            "item_name": "Test Compound Dev",
            "warehouse": self.warehouse,
            "batch_no": self.batch_name,
            "mix_barcode": "MIX-B-001",
            "actual_qty": 100,
            "available_qty": 100,
        })
        cache_doc.insert(ignore_permissions=True)
        frappe.db.commit()

    def test_get_rejected_compound_inspections(self):
        # 1. Create a Rejected Console Compound Inspection
        qi = frappe.get_doc({
            "doctype": "Console Compound Inspection",
            "item_code": self.item_code,
            "batch_no": self.batch_name,
            "spp_batch_no": "MIX-B-001",
            "mix_barcode": "MIX-B-001",
            "qty": 10,
            "status": "Rejected",
            "remarks": "Failed Hardness",
            "readings": [
                {
                    "specification": "Hardness",
                    "min_value": "50",
                    "max_value": "60",
                    "reading_1": "45",
                    "status": "Rejected"
                }
            ]
        })
        # docstatus=0 to verify that draft rejected inspections are correctly fetched
        qi.insert(ignore_permissions=True)
        frappe.db.commit()

        res = get_rejected_compound_inspections()
        self.assertEqual(res.get("status"), "Success")
        data = res.get("data")
        self.assertTrue(len(data) > 0)
        
        match = [d for d in data if d["batch_no"] == self.batch_name]
        self.assertEqual(len(match), 1)
        self.assertEqual(match[0]["mix_barcode"], "MIX-B-001")
        self.assertEqual(match[0]["readings"][0]["specification"], "Hardness")
        self.assertEqual(match[0]["readings"][0]["reading_1"], "45")

        # 2. Test decoration and exclusion:
        # Create a pending/failed Console Compound Deviation for this batch
        dev = frappe.get_doc({
            "doctype": "Console Compound Deviation",
            "item_code": self.item_code,
            "batch_no": self.batch_name,
            "spp_batch_no": "MIX-B-001",
            "mix_barcode": "MIX-B-001",
            "qty": 10,
            "status": "Pending",
            "deviation_reason": "Hardness issue justified",
            "sync_status": "Failed",
            "legacy_error_message": "Legacy rejected entry",
        })
        dev.insert(ignore_permissions=True)
        dev.submit()
        frappe.db.commit()

        # The inspection should STILL show up (since sync_status is "Failed"), but decorated with errors!
        res2 = get_rejected_compound_inspections()
        data2 = res2.get("data")
        match2 = [d for d in data2 if d["batch_no"] == self.batch_name]
        self.assertEqual(len(match2), 1)
        self.assertEqual(match2[0]["deviation_sync_status"], "Failed")
        self.assertEqual(match2[0]["deviation_legacy_error"], "Legacy rejected entry")

        # Now update deviation sync_status to "Success"
        frappe.db.set_value("Console Compound Deviation", dev.name, "sync_status", "Success")
        frappe.db.commit()

        # The inspection should now be completely EXCLUDED!
        res3 = get_rejected_compound_inspections()
        data3 = res3.get("data")
        match3 = [d for d in data3 if d["batch_no"] == self.batch_name]
        self.assertEqual(len(match3), 0)

    def test_apply_qi_updates(self):
        """Test the real-time sync function apply_qi_updates."""
        from shree_polymer_console.shree_polymer_console.api import apply_qi_updates
        
        qi_payload = [
            {
                "name": "OPS-QI-999",
                "item_code": "TEST_CMP_DEV",
                "batch_no": "BATCH-999",
                "mix_barcode": "MIX-999",
                "sample_size": 5,
                "status": "Rejected",
                "deviation_reason": "Indentation Test",
                "creation": "2026-04-18 12:00:00",
                "readings": [
                    {
                        "specification": "Specific Gravity",
                        "min_value": "1.1",
                        "max_value": "1.2",
                        "reading_1": "1.3",
                        "status": "Rejected"
                    }
                ]
            }
        ]
        
        apply_qi_updates(qi_payload)
        
        # Verify cache
        self.assertTrue(frappe.db.exists("Console Quality Inspection", "OPS-QI-999"))
        doc = frappe.get_doc("Console Quality Inspection", "OPS-QI-999")
        self.assertEqual(doc.mix_barcode, "MIX-999")
        self.assertEqual(len(doc.readings), 1)
        self.assertEqual(doc.readings[0].specification, "Specific Gravity")

    def tearDown(self):
        frappe.db.rollback()
