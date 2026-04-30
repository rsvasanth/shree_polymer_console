# Copyright (c) 2026, Shree Polymer and Contributors
# See license.txt

import frappe
from frappe.tests.utils import FrappeTestCase
from shree_polymer_console.shree_polymer_console.api import create_local_sheeting_process

class TestConsoleSheetingProcess(FrappeTestCase):
    def setUp(self):
        self.reference_id = "TEST-SHT-DOD-001"
        frappe.db.delete("Console Sheeting Process", {"reference_id": self.reference_id})
        frappe.db.delete("Console Transaction Log", {"reference_id": self.reference_id})
        frappe.db.commit()

    def tearDown(self):
        frappe.db.delete("Console Sheeting Process", {"reference_id": self.reference_id})
        frappe.db.delete("Console Transaction Log", {"reference_id": self.reference_id})
        frappe.db.commit()

    def test_create_and_submit_lifecycle(self):
        payload = {
            "context": {
                "item_code": "SHT-ITEM-001",
                "batch_no": "B3",
                "mix_barcode": "MIX003",
                "qty": 200,
                "from_warehouse": "U3-Store",
                "to_warehouse": "U3-Store",
                "items": [
                    {"item_code": "CLIP-001", "qty": 100, "barcode": "CLIP001"},
                    {"item_code": "CLIP-002", "qty": 100, "barcode": "CLIP002"}
                ]
            }
        }
        
        doc_name = create_local_sheeting_process(payload, self.reference_id)
        self.assertTrue(doc_name)
        
        doc = frappe.get_doc("Console Sheeting Process", doc_name)
        self.assertEqual(doc.docstatus, 1)
        self.assertEqual(len(doc.items), 2)
        
        self.assertTrue(frappe.db.exists("Console Transaction Log", {"reference_id": self.reference_id}))
