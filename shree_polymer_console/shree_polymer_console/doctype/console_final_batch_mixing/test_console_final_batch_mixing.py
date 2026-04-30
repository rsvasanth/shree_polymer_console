# Copyright (c) 2026, Shree Polymer and Contributors
# See license.txt

import frappe
from frappe.tests.utils import FrappeTestCase
from shree_polymer_console.shree_polymer_console.api import create_local_final_batch_mixing

class TestConsoleFinalBatchMixing(FrappeTestCase):
    def setUp(self):
        self.reference_id = "TEST-FBM-DOD-001"
        frappe.db.delete("Console Final Batch Mixing", {"reference_id": self.reference_id})
        frappe.db.delete("Console Transaction Log", {"reference_id": self.reference_id})
        frappe.db.commit()

    def tearDown(self):
        frappe.db.delete("Console Final Batch Mixing", {"reference_id": self.reference_id})
        frappe.db.delete("Console Transaction Log", {"reference_id": self.reference_id})
        frappe.db.commit()

    def test_create_and_submit_lifecycle(self):
        payload = {
            "context": {
                "item_code": "FB-ITEM-001",
                "batch_no": "B2",
                "mix_barcode": "MIX002",
                "qty": 50.5,
                "target_warehouse": "U3-Store",
                "stock_entry_data": {
                    "consumption_items": [
                        {"item_code": "MB-001", "qty": 45, "s_warehouse": "U3-Store"}
                    ]
                }
            }
        }
        
        doc_name = create_local_final_batch_mixing(payload, self.reference_id)
        self.assertTrue(doc_name)
        
        doc = frappe.get_doc("Console Final Batch Mixing", doc_name)
        self.assertEqual(doc.docstatus, 1)
        self.assertEqual(len(doc.consumption_items), 1)
        
        self.assertTrue(frappe.db.exists("Console Transaction Log", {"reference_id": self.reference_id}))
