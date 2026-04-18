import frappe
from frappe.tests.utils import FrappeTestCase
from shree_polymer_console.shree_polymer_console.api import get_rejected_compound_inspections

class TestDeviationAPI(FrappeTestCase):

    def setUp(self):
        # Create test item and bin
        if not frappe.db.exists("Item", "TEST_CMP_DEV"):
            item = frappe.get_doc({
                "doctype": "Item",
                "item_code": "TEST_CMP_DEV",
                "item_name": "Test Compound Dev",
                "item_group": "Compound",
                "is_stock_item": 1
            })
            item.insert()

        self.batch_name = "TEST_DEV_BATCH_1"
        if not frappe.db.exists("Batch", self.batch_name):
            batch = frappe.get_doc({
                "doctype": "Batch",
                "batch_id": self.batch_name,
                "item": "TEST_CMP_DEV"
            })
            batch.insert()

        frappe.db.sql("DELETE FROM `tabBin` WHERE item_code='TEST_CMP_DEV' AND warehouse='Compound Inspection - SPP'")
        
        # Insert a native bin
        bin_doc = frappe.get_doc({
            "doctype": "Bin",
            "item_code": "TEST_CMP_DEV",
            "warehouse": "Compound Inspection - SPP",
            "actual_qty": 100,
            "batch_no": self.batch_name
        })
        bin_doc.insert(ignore_permissions=True)

        # Clear existing QI
        frappe.db.sql("DELETE FROM `tabQuality Inspection` WHERE batch_no='TEST_DEV_BATCH_1'")
        frappe.db.sql("DELETE FROM `tabQuality Inspection Reading`")
        frappe.db.commit()

    def test_get_rejected_compound_inspections(self):
        # 1. Create a Rejected Console QI
        qi_name = "TEST-QI-001"
        qi = frappe.get_doc({
            "doctype": "Console Quality Inspection",
            "qi_name": qi_name,
            "item_code": "TEST_CMP_DEV",
            "batch_no": self.batch_name,
            "mix_barcode": "MIX-B-001",
            "qty": 10,
            "status": "Rejected",
            "deviation_reason": "Failed Hardness",
            "ops_name": qi_name,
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
        qi.insert(ignore_permissions=True)

        res = get_rejected_compound_inspections()
        self.assertEqual(res.get("status"), "Success")
        data = res.get("data")
        self.assertTrue(len(data) > 0)
        
        match = [d for d in data if d["batch_no"] == self.batch_name]
        self.assertEqual(len(match), 1)
        self.assertEqual(match[0]["mix_barcode"], "MIX-B-001")
        self.assertEqual(match[0]["readings"][0]["specification"], "Hardness")
        self.assertEqual(match[0]["readings"][0]["reading_1"], "45")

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
