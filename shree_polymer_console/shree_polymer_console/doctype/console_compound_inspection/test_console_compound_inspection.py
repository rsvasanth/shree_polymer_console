# Copyright (c) 2026, Shree Polymer and Contributors
# See license.txt

import frappe
from frappe.tests.utils import FrappeTestCase
from shree_polymer_console.shree_polymer_console.api import (
    create_local_compound_inspection,
    initialize_submission,
)

class TestConsoleCompoundInspection(FrappeTestCase):
    def setUp(self):
        self.reference_id = "TEST-QI-DOD-001"
        self.submit_ref = "TEST-QI-SUBMIT-001"
        self.rejected_ref = "TEST-QI-REJECTED-001"
        for ref in (self.reference_id, self.submit_ref, self.rejected_ref, "TEST-QI-DOD-002"):
            frappe.db.delete("Console Compound Inspection", {"reference_id": ref})
            frappe.db.delete("Console Transaction Log", {"reference_id": ref})
        frappe.db.commit()

    def tearDown(self):
        for ref in (self.reference_id, self.submit_ref, self.rejected_ref, "TEST-QI-DOD-002"):
            frappe.db.delete("Console Compound Inspection", {"reference_id": ref})
            frappe.db.delete("Console Transaction Log", {"reference_id": ref})
        frappe.db.commit()

    def _payload(self, reference_id, status="Accepted"):
        reading_status = "Accepted" if status == "Accepted" else "Rejected"
        reading_1 = 75 if status == "Accepted" else 65
        return {
            "metadata": {
                "process_code": "COMPOUND_INSPECTION",
                "produced_item": "QI-ITEM-001",
                "reference_id": reference_id,
            },
            "reference_id": reference_id,
            "item_code": "QI-ITEM-001",
            "compound_ref": "QI-ITEM-001",
            "batch_no": "B6",
            "spp_batch_no": "MIX-B6",
            "mix_barcode": "MIX-B6",
            "transfer_qty": 25.5,
            "from_warehouse": "Compound Inspection - SPP",
            "warehouse": "Compound Inspection - SPP",
            "status": status,
            "sample_weight": 5,
            "inspected_by": "test@example.com",
            "compound_inspection_data": {
                "spp_batch_no": "MIX-B6",
                "mix_barcode": "MIX-B6",
                "scan_compound": "MIX-B6",
                "operator_name": "Test Inspector",
            },
            "quality_inspection_data": {
                "stock_entry_ref": "STE-TEST-001",
                "__attachments": [],
                "readings": [
                    {
                        "specification": "Hardness",
                        "min_value": 70,
                        "max_value": 80,
                        "reading_1": reading_1,
                        "status": reading_status,
                    }
                ],
            },
        }

    def test_create_and_submit_lifecycle(self):
        payload = {"context": self._payload(self.reference_id)}
        
        doc_name = create_local_compound_inspection(payload, self.reference_id)
        self.assertTrue(doc_name)
        
        doc = frappe.get_doc("Console Compound Inspection", doc_name)
        self.assertEqual(doc.docstatus, 0)
        self.assertEqual(len(doc.readings), 1)
        self.assertFalse(frappe.db.exists("Console Transaction Log", {"reference_id": self.reference_id}))

    def test_initialize_submission_creates_target_logs_for_accepted(self):
        res = initialize_submission(self._payload(self.submit_ref, status="Accepted"))

        self.assertEqual(res.get("status"), "Success", res)
        self.assertTrue(
            frappe.db.exists("Console Compound Inspection", {"reference_id": self.submit_ref})
        )

        logs = frappe.get_all(
            "Console Transaction Log",
            filters={"reference_id": self.submit_ref},
            fields=["target_system", "status", "request_payload"],
            order_by="target_system",
        )
        self.assertEqual({log.target_system for log in logs}, {"Legacy", "Ops"})
        self.assertTrue(all(log.status == "Pending" for log in logs))

        ops_log = next(log for log in logs if log.target_system == "Ops")
        self.assertIn("ops_transfer_to_store", ops_log.request_payload)

    def test_initialize_submission_skips_legacy_for_rejected(self):
        res = initialize_submission(self._payload(self.rejected_ref, status="Rejected"))

        self.assertEqual(res.get("status"), "Success", res)
        logs = frappe.get_all(
            "Console Transaction Log",
            filters={"reference_id": self.rejected_ref},
            fields=["target_system", "status", "request_payload"],
        )
        self.assertEqual([log.target_system for log in logs], ["Ops"])
        self.assertTrue(all(log.status == "Pending" for log in logs))
        self.assertNotIn("ops_transfer_to_store", logs[0].request_payload)
        
    def test_validate_rejected_status(self):
        payload = {"context": self._payload("TEST-QI-DOD-002", status="Rejected")}
        doc_name = create_local_compound_inspection(payload, "TEST-QI-DOD-002")
        doc = frappe.get_doc("Console Compound Inspection", doc_name)
        self.assertEqual(doc.status, "Rejected")
