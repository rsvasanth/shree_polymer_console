# Copyright (c) 2026, Shree Polymer and Contributors
# See license.txt

import frappe
from frappe.tests.utils import FrappeTestCase
from shree_polymer_console.shree_polymer_console.api import create_local_cut_bit_transfer


class TestConsoleCutBitTransfer(FrappeTestCase):
    """Wave 1 + Wave 1.5 hardening tests for Console Cut Bit Transfer.

    CutBit payload is unique — no top-level item_code; identity comes from the
    first asset in items[]. _safe_local_create aggregates qty across items[].
    """

    def setUp(self):
        self.reference_id = "TEST-CBT-DOD-001"
        self.partial_ref = "TEST-CBT-PARTIAL-001"
        for ref in (self.reference_id, self.partial_ref):
            frappe.db.delete("Console Cut Bit Transfer", {"reference_id": ref})
            frappe.db.delete("Console Transaction Log", {"reference_id": ref})
        frappe.db.commit()

    def tearDown(self):
        for ref in (self.reference_id, self.partial_ref):
            frappe.db.delete("Console Cut Bit Transfer", {"reference_id": ref})
            frappe.db.delete("Console Transaction Log", {"reference_id": ref})
        frappe.db.commit()

    def test_aggregate_qty_from_items(self):
        """CutBit identity comes from items[0]; total qty is sum of items[].qty."""
        payload = {
            "context": {
                "metadata": {"process_code": "CUT_BIT_TRANSFER", "run_as": "QA Tester"},
                "items": [
                    {"item_code": "BIT-001", "batch_no": "B-CB-1", "native_batch_no": "NB-1",
                     "spp_batch_number": "C_26D10X3", "qty": 25, "asset_id": "CLIP-1",
                     "asset_type": "Clip", "clip_name": "CLIP-1",
                     "source_warehouse": "Sheeting - SPP"},
                    {"item_code": "BIT-002", "batch_no": "B-CB-2", "native_batch_no": "NB-2",
                     "spp_batch_number": "C_26D10X3", "qty": 25, "asset_id": "CLIP-2",
                     "asset_type": "Clip", "clip_name": "CLIP-2",
                     "source_warehouse": "Sheeting - SPP"},
                ],
                "config": {
                    "ops_source_warehouse": "Sheeting - SPP",
                    "ops_target_warehouse": "Cut Bit - SPP",
                },
            }
        }
        doc_name = create_local_cut_bit_transfer(payload, self.reference_id)
        self.assertTrue(doc_name)

        doc = frappe.get_doc("Console Cut Bit Transfer", doc_name)
        self.assertEqual(doc.process_code, "CUT_BIT_TRANSFER")
        # Aggregate qty = 25 + 25 = 50
        self.assertEqual(doc.qty, 50)
        # Identity from first item
        self.assertEqual(doc.item_code, "BIT-001")
        # Both items persisted
        self.assertEqual(len(doc.items), 2)

    def test_partial_payload_still_lands_via_audit_path(self):
        """Partial payload bypasses validate — even with no items[]."""
        payload = {"context": {"metadata": {"run_as": "QA Tester"}}}
        doc_name = create_local_cut_bit_transfer(payload, self.partial_ref)
        self.assertTrue(doc_name)
        doc = frappe.get_doc("Console Cut Bit Transfer", doc_name)
        self.assertEqual(doc.process_code, "CUT_BIT_TRANSFER")
        self.assertTrue(doc.payload_snapshot)

    def test_desk_path_validates_strictly(self):
        """Desk UI path runs validate strictly — needs item_code, qty, items."""
        with self.assertRaises(frappe.ValidationError):
            frappe.get_doc({
                "doctype": "Console Cut Bit Transfer",
                "reference_id": "TEST-CBT-STRICT",
                "qty": 0,
                "items": [],
            }).insert(ignore_permissions=True)
        frappe.db.delete("Console Cut Bit Transfer", {"reference_id": "TEST-CBT-STRICT"})
        frappe.db.commit()
