# Copyright (c) 2026, Shree Polymer and Contributors
# See license.txt

import frappe
from frappe.tests.utils import FrappeTestCase
from shree_polymer_console.shree_polymer_console.api import create_local_sheeting_process


class TestConsoleSheetingProcess(FrappeTestCase):
    """Wave 1 + Wave 1.5 hardening tests for Console Sheeting Process."""

    def setUp(self):
        self.reference_id = "TEST-SHT-DOD-001"
        self.partial_ref = "TEST-SHT-PARTIAL-001"
        for ref in (self.reference_id, self.partial_ref):
            frappe.db.delete("Console Sheeting Process", {"reference_id": ref})
            frappe.db.delete("Console Transaction Log", {"reference_id": ref})
        frappe.db.commit()

    def tearDown(self):
        for ref in (self.reference_id, self.partial_ref):
            frappe.db.delete("Console Sheeting Process", {"reference_id": ref})
            frappe.db.delete("Console Transaction Log", {"reference_id": ref})
        frappe.db.commit()

    def test_create_and_persist_sheeting_items(self):
        """Items[] from Sheeting payload must persist as Console Sheeting Item child rows.
        Includes both regular sheets AND cut-bit-flagged rows."""
        payload = {
            "context": {
                "metadata": {"process_code": "SHEETING_PROCESS"},
                "stock_entry_data": {
                    "item_code": "SHT-COMPOUND-001",
                    "batch_no": "B-SHT-001",
                    "spp_batch_number": "C_26D10X3",
                    "qty": 30,
                    "from_warehouse": "Compound - SPP",
                    "to_warehouse": "Sheeting - SPP",
                },
                "mix_barcode": "C_26D10X3",
                "config": {
                    "ops_source_warehouse": "Compound - SPP",
                    "ops_target_warehouse": "Sheeting - SPP",
                },
                "items": [
                    {"item_code": "SHEET-001", "batch_no": "B-SHEET", "qty": 20,
                     "spp_batch_number": "C_26D10X3", "is_cut_bit_item": 0},
                    {"item_code": "CUTBIT-001", "batch_no": "B-CB", "qty": 10,
                     "spp_batch_number": "C_26D10X3", "is_cut_bit_item": 1},
                ],
            }
        }
        doc_name = create_local_sheeting_process(payload, self.reference_id)
        self.assertTrue(doc_name)

        doc = frappe.get_doc("Console Sheeting Process", doc_name)
        self.assertEqual(doc.process_code, "SHEETING_PROCESS")
        self.assertEqual(len(doc.items), 2)
        cut_bit_rows = [i for i in doc.items if i.is_cut_bit_item]
        self.assertEqual(len(cut_bit_rows), 1)
        self.assertEqual(cut_bit_rows[0].item_code, "CUTBIT-001")

    def test_partial_payload_still_lands_via_audit_path(self):
        """Partial payload bypasses validate via flags.from_local_cache."""
        payload = {"context": {"mix_barcode": "PARTIAL-SHT"}}
        doc_name = create_local_sheeting_process(payload, self.partial_ref)
        self.assertTrue(doc_name)
        doc = frappe.get_doc("Console Sheeting Process", doc_name)
        self.assertEqual(doc.mix_barcode, "PARTIAL-SHT")
        self.assertTrue(doc.payload_snapshot)

    def test_desk_path_validates_strictly(self):
        """Desk UI path runs validate strictly — needs item_code, qty, items."""
        with self.assertRaises(frappe.ValidationError):
            frappe.get_doc({
                "doctype": "Console Sheeting Process",
                "reference_id": "TEST-SHT-STRICT",
                "qty": 0,
                "items": [],
            }).insert(ignore_permissions=True)
        frappe.db.delete("Console Sheeting Process", {"reference_id": "TEST-SHT-STRICT"})
        frappe.db.commit()
