# Copyright (c) 2026, Shree Polymer and Contributors
# See license.txt

import frappe
from frappe.tests.utils import FrappeTestCase
from shree_polymer_console.shree_polymer_console.api import create_local_compound_deviation

class TestConsoleCompoundDeviation(FrappeTestCase):
    def setUp(self):
        self.reference_id = "TEST-CDV-DOD-001"
        frappe.db.delete("Console Compound Deviation", {"reference_id": self.reference_id})
        frappe.db.delete("Console Transaction Log", {"reference_id": self.reference_id})
        frappe.db.commit()

    def tearDown(self):
        frappe.db.delete("Console Compound Deviation", {"reference_id": self.reference_id})
        frappe.db.delete("Console Transaction Log", {"reference_id": self.reference_id})
        frappe.db.commit()

    def test_create_and_submit_lifecycle(self):
        payload = {
            "context": {
                "item_code": "CDV-ITEM-001",
                "batch_no": "B5",
                "mix_barcode": "MIX005",
                "qty": 15,
                "deviation_reason": "Formal test reason for DoD verification",
                "quality_approver": "QA-USER-001"
            }
        }
        
        doc_name = create_local_compound_deviation(payload, self.reference_id)
        self.assertTrue(doc_name)
        
        doc = frappe.get_doc("Console Compound Deviation", doc_name)
        self.assertEqual(doc.docstatus, 1)
        self.assertEqual(doc.deviation_reason, "Formal test reason for DoD verification")
        
        self.assertTrue(frappe.db.exists("Console Transaction Log", {"reference_id": self.reference_id}))
