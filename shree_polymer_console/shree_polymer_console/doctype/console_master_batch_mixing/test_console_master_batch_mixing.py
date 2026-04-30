# Copyright (c) 2026, Shree Polymer and Contributors
# See license.txt

import frappe
from frappe.tests.utils import FrappeTestCase
from shree_polymer_console.shree_polymer_console.api import create_local_master_batch_mixing

class TestConsoleMasterBatchMixing(FrappeTestCase):
    def setUp(self):
        self.reference_id = "TEST-MBM-DOD-001"
        # Cleanup any previous failed runs
        frappe.db.delete("Console Master Batch Mixing", {"reference_id": self.reference_id})
        frappe.db.delete("Console Transaction Log", {"reference_id": self.reference_id})
        frappe.db.commit()

    def tearDown(self):
        frappe.db.delete("Console Master Batch Mixing", {"reference_id": self.reference_id})
        frappe.db.delete("Console Transaction Log", {"reference_id": self.reference_id})
        frappe.db.commit()

    def test_create_and_submit_lifecycle(self):
        """
        DOD: Verify creation, submission, child table persistence, and transaction log emission.
        """
        payload = {
            "context": {
                "item_code": "MB-ITEM-001",
                "batch_no": "B1",
                "mix_barcode": "MIX001",
                "qty": 100,
                "target_warehouse": "U3-Store",
                "stock_entry_data": {
                    "consumption_items": [
                        {"item_code": "RM-001", "qty": 50, "s_warehouse": "U3-Store"}
                    ]
                }
            }
        }
        
        doc_name = create_local_master_batch_mixing(payload, self.reference_id)
        self.assertTrue(doc_name)
        
        doc = frappe.get_doc("Console Master Batch Mixing", doc_name)
        self.assertEqual(doc.docstatus, 1) # Submitted
        self.assertEqual(len(doc.consumption_items), 1)
        self.assertEqual(doc.consumption_items[0].item_code, "RM-001")
        
        # Verify Log
        self.assertTrue(frappe.db.exists("Console Transaction Log", {"reference_id": self.reference_id}))

    def test_validate_mandatory_fields(self):
        """
        DOD: Ensure validation hooks prevent invalid data and API returns None.
        """
        payload = {
            "context": {
                "item_code": "", # Invalid
                "qty": 0,        # Invalid
            }
        }
        
        doc_name = create_local_master_batch_mixing(payload, "INVALID-REF")
        self.assertIsNone(doc_name)
        # Verify an error was logged
        frappe.db.commit()
        self.assertTrue(frappe.db.exists("Error Log", {"method": "create_local_master_batch_mixing error"}))
