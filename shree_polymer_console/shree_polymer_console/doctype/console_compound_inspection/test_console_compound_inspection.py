# Copyright (c) 2026, Shree Polymer and Contributors
# See license.txt

import frappe
from frappe.tests.utils import FrappeTestCase
from shree_polymer_console.shree_polymer_console.api import create_local_compound_inspection

class TestConsoleCompoundInspection(FrappeTestCase):
    def setUp(self):
        self.reference_id = "TEST-QI-DOD-001"
        frappe.db.delete("Console Compound Inspection", {"reference_id": self.reference_id})
        frappe.db.delete("Console Transaction Log", {"reference_id": self.reference_id})
        frappe.db.commit()

    def tearDown(self):
        frappe.db.delete("Console Compound Inspection", {"reference_id": self.reference_id})
        frappe.db.delete("Console Transaction Log", {"reference_id": self.reference_id})
        frappe.db.commit()

    def test_create_and_submit_lifecycle(self):
        payload = {
            "context": {
                "item_code": "QI-ITEM-001",
                "batch_no": "B6",
                "transfer_qty": 25.5,
                "from_warehouse": "U3-Store",
                "status": "Accepted",
                "quality_inspection_data": {
                    "readings": [
                        {"specification": "Hardness", "min_value": 70, "max_value": 80, "reading_1": 75, "status": "Accepted"}
                    ]
                }
            }
        }
        
        doc_name = create_local_compound_inspection(payload, self.reference_id)
        self.assertTrue(doc_name)
        
        doc = frappe.get_doc("Console Compound Inspection", doc_name)
        self.assertEqual(doc.docstatus, 0)
        self.assertEqual(len(doc.readings), 1)
        
        self.assertTrue(frappe.db.exists("Console Transaction Log", {"reference_id": self.reference_id}))
        
    def test_validate_rejected_status(self):
        payload = {
            "context": {
                "item_code": "QI-ITEM-002",
                "batch_no": "B7",
                "transfer_qty": 10,
                "status": "Rejected",
                "quality_inspection_data": {
                    "readings": [
                        {"specification": "Hardness", "min_value": 70, "max_value": 80, "reading_1": 65, "status": "Rejected"}
                    ]
                }
            }
        }
        doc_name = create_local_compound_inspection(payload, "TEST-QI-DOD-002")
        doc = frappe.get_doc("Console Compound Inspection", doc_name)
        self.assertEqual(doc.status, "Rejected")
        frappe.db.delete("Console Compound Inspection", {"name": doc_name})
        frappe.db.delete("Console Transaction Log", {"reference_id": "TEST-QI-DOD-002"})
        frappe.db.commit()
