# Copyright (c) 2026, Shree Polymer and Contributors
# See license.txt

import frappe
from frappe.tests.utils import FrappeTestCase
from shree_polymer_console.shree_polymer_console.api import create_local_compound_deviation


class TestConsoleCompoundDeviation(FrappeTestCase):
    """Wave 1 + Wave 1.5 hardening tests for Console Compound Deviation."""

    def setUp(self):
        self.reference_id = "TEST-CDV-DOD-001"
        self.partial_ref = "TEST-CDV-PARTIAL-001"
        for ref in (self.reference_id, self.partial_ref):
            frappe.db.delete("Console Compound Deviation", {"reference_id": ref})
            frappe.db.delete("Console Transaction Log", {"reference_id": ref})
        frappe.db.commit()

    def tearDown(self):
        for ref in (self.reference_id, self.partial_ref):
            frappe.db.delete("Console Compound Deviation", {"reference_id": ref})
            frappe.db.delete("Console Transaction Log", {"reference_id": ref})
        frappe.db.commit()

    def test_create_with_refactored_payload_shape(self):
        """Today's refactor — identity from compound_inspection_data, extras from compound_deviation_data."""
        payload = {
            "context": {
                "metadata": {"process_code": "COMPOUND_DEVIATION"},
                "compound_inspection_data": {
                    "item_code": "CDV-ITEM-001",
                    "batch_no": "C_55EC01/26/04/10/003",
                    "spp_batch_no": "C_26D10X3",
                    "mix_barcode": "C_26D10X3",
                    "scan_compound": "C_26D10X3",
                    "transfer_qty": 15,
                    "operator_name": "QA Inspector",
                    "quality_approver_name": "Sundararajan Vijayaraghavan",
                },
                "compound_deviation_data": {
                    "deviation_reason": "Formal test reason for DoD verification",
                    "status": "Accepted",
                    "approver_id": "hr-emp-00114",
                    "approver_name": "Sundararajan Vijayaraghavan",
                },
            }
        }
        doc_name = create_local_compound_deviation(payload, self.reference_id)
        self.assertTrue(doc_name)

        doc = frappe.get_doc("Console Compound Deviation", doc_name)
        self.assertEqual(doc.process_code, "COMPOUND_DEVIATION")
        self.assertEqual(doc.item_code, "CDV-ITEM-001")
        self.assertEqual(doc.spp_batch_no, "C_26D10X3")
        self.assertEqual(doc.mix_barcode, "C_26D10X3")
        self.assertEqual(doc.deviation_reason, "Formal test reason for DoD verification")
        self.assertTrue(frappe.db.exists("Console Transaction Log",
                                         {"reference_id": self.reference_id}))

    def test_partial_payload_still_lands_via_audit_path(self):
        """Partial payload bypasses validate via flags.from_local_cache."""
        payload = {"context": {"compound_inspection_data": {"mix_barcode": "PARTIAL-CDV"}}}
        doc_name = create_local_compound_deviation(payload, self.partial_ref)
        self.assertTrue(doc_name)
        doc = frappe.get_doc("Console Compound Deviation", doc_name)
        self.assertEqual(doc.mix_barcode, "PARTIAL-CDV")
        self.assertTrue(doc.payload_snapshot)

    def test_desk_path_blocks_short_deviation_reason(self):
        """Desk UI path runs validate strictly — deviation reason must be ≥5 chars."""
        with self.assertRaises(frappe.ValidationError):
            frappe.get_doc({
                "doctype": "Console Compound Deviation",
                "reference_id": "TEST-CDV-STRICT",
                "item_code": "X",
                "qty": 10,
                "deviation_reason": "no",  # too short
            }).insert(ignore_permissions=True)
        frappe.db.delete("Console Compound Deviation", {"reference_id": "TEST-CDV-STRICT"})
        frappe.db.commit()
