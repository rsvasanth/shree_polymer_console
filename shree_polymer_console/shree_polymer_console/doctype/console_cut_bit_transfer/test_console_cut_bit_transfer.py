# Copyright (c) 2026, Shree Polymer and Contributors
# See license.txt

import frappe
from frappe.tests.utils import FrappeTestCase
from shree_polymer_console.shree_polymer_console.api import create_local_cut_bit_transfer

class TestConsoleCutBitTransfer(FrappeTestCase):
    def setUp(self):
        self.reference_id = "TEST-CBT-DOD-001"
        frappe.db.delete("Console Cut Bit Transfer", {"reference_id": self.reference_id})
        frappe.db.delete("Console Transaction Log", {"reference_id": self.reference_id})
        frappe.db.commit()

    def tearDown(self):
        frappe.db.delete("Console Cut Bit Transfer", {"reference_id": self.reference_id})
        frappe.db.delete("Console Transaction Log", {"reference_id": self.reference_id})
        frappe.db.commit()

    def test_create_and_submit_lifecycle(self):
        payload = {
            "context": {
                "item_code": "CBT-ITEM-001",
                "batch_no": "B4",
                "qty": 50,
                "from_warehouse": "U3-Store",
                "to_warehouse": "U3-Store",
                "items": [
                    {"item_code": "BIT-001", "qty": 25, "barcode": "BIT001"},
                    {"item_code": "BIT-002", "qty": 25, "barcode": "BIT002"}
                ]
            }
        }
        
        doc_name = create_local_cut_bit_transfer(payload, self.reference_id)
        self.assertTrue(doc_name)
        
        doc = frappe.get_doc("Console Cut Bit Transfer", doc_name)
        self.assertEqual(doc.docstatus, 1)
        # Note: api logic might pick item_code from first item
        self.assertEqual(len(doc.items), 2)
        
        self.assertTrue(frappe.db.exists("Console Transaction Log", {"reference_id": self.reference_id}))
