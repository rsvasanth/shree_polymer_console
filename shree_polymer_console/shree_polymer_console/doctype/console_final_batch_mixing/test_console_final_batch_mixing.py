# Copyright (c) 2026, Shree Polymer and Contributors
# See license.txt

import frappe
from frappe.tests.utils import FrappeTestCase
from shree_polymer_console.shree_polymer_console.api import (
    create_local_final_batch_mixing,
    generate_compound_mix_barcode,
)


class TestConsoleFinalBatchMixing(FrappeTestCase):
    """Wave 1 + Wave 1.5 hardening tests for Console Final Batch Mixing."""

    def setUp(self):
        self.reference_id = "TEST-FBM-DOD-001"
        self.partial_ref = "TEST-FBM-PARTIAL-001"
        for ref in (self.reference_id, self.partial_ref):
            frappe.db.delete("Console Final Batch Mixing", {"reference_id": ref})
            frappe.db.delete("Console Transaction Log", {"reference_id": ref})
        frappe.db.commit()

    def tearDown(self):
        for ref in (self.reference_id, self.partial_ref):
            frappe.db.delete("Console Final Batch Mixing", {"reference_id": ref})
            frappe.db.delete("Console Transaction Log", {"reference_id": ref})
        frappe.db.commit()

    def test_create_and_submit_lifecycle(self):
        """Full payload through api → record persists with child rows + transaction log."""
        payload = {
            "context": {
                "metadata": {"produced_item": "FB-ITEM-001", "process_code": "FINAL_BATCH_MIXING"},
                "mix_barcode": "MIX002",
                "config": {"ops_target_warehouse": "U3-Store"},
                "stock_entry_data": {
                    "fg_item": "FB-ITEM-001",
                    "fg_qty": 50.5,
                    "consumption_items": [
                        {"item_code": "MB-001", "qty": 45, "s_warehouse": "U3-Store",
                         "batch_no": "MB-001-B1"}
                    ],
                },
            }
        }
        doc_name = create_local_final_batch_mixing(payload, self.reference_id)
        self.assertTrue(doc_name)
        doc = frappe.get_doc("Console Final Batch Mixing", doc_name)
        self.assertEqual(doc.process_code, "FINAL_BATCH_MIXING")
        self.assertEqual(len(doc.consumption_items), 1)
        self.assertEqual(doc.consumption_items[0].item_code, "MB-001")
        self.assertTrue(frappe.db.exists("Console Transaction Log",
                                         {"reference_id": self.reference_id}))

    def test_partial_payload_still_lands_via_audit_path(self):
        """Partial payload bypasses validate via flags.from_local_cache."""
        payload = {"context": {"mix_barcode": "PARTIAL-FBM"}}
        doc_name = create_local_final_batch_mixing(payload, self.partial_ref)
        self.assertTrue(doc_name)
        doc = frappe.get_doc("Console Final Batch Mixing", doc_name)
        self.assertEqual(doc.mix_barcode, "PARTIAL-FBM")
        self.assertTrue(doc.payload_snapshot)

    def test_desk_path_validates_strictly(self):
        """Desk UI path runs validate strictly."""
        with self.assertRaises(frappe.ValidationError):
            frappe.get_doc({
                "doctype": "Console Final Batch Mixing",
                "reference_id": "TEST-FBM-STRICT",
                "qty": 0,
                "consumption_items": [],
            }).insert(ignore_permissions=True)
        frappe.db.delete("Console Final Batch Mixing", {"reference_id": "TEST-FBM-STRICT"})
        frappe.db.commit()

    def test_generate_mix_barcode_uses_selected_posting_date(self):
        """Admin-selected backdate drives the C_YYMDDXn barcode date part."""
        posting_date = "2024-04-05"
        self._cleanup_barcode_date(posting_date, ["C_24D05X1"])

        result = generate_compound_mix_barcode(posting_date=posting_date)

        self.assertEqual(result["status"], "Success")
        self.assertEqual(result["mix_barcode"], "C_24D05X1")
        self.assertTrue(frappe.db.exists(
            "Console Batch Serial",
            {"posted_date": posting_date, "shift_series": "MIX", "serial_no": 1},
        ))

    def test_generate_mix_barcode_skips_existing_backdated_identity(self):
        """Backdating to an old day must choose the next unused barcode for that date."""
        posting_date = "2024-04-05"
        self._cleanup_barcode_date(posting_date, ["C_24D05X1", "C_24D05X2"])
        doc = frappe.get_doc({
            "doctype": "Console Final Batch Mixing",
            "reference_id": "TEST-FBM-BARCODE-DUP",
            "item_code": "FB-ITEM-001",
            "qty": 1,
            "mix_barcode": "C_24D05X1",
        })
        doc.flags.from_local_cache = True
        doc.insert(ignore_permissions=True)

        result = generate_compound_mix_barcode(posting_date=posting_date)

        self.assertEqual(result["status"], "Success")
        self.assertEqual(result["mix_barcode"], "C_24D05X2")
        self.assertTrue(frappe.db.exists(
            "Console Batch Serial",
            {"posted_date": posting_date, "shift_series": "MIX", "serial_no": 2},
        ))

    def _cleanup_barcode_date(self, posting_date, barcodes):
        frappe.db.delete("Console Batch Serial", {"posted_date": posting_date})
        frappe.db.delete("Console Final Batch Mixing", {"mix_barcode": ["in", barcodes]})
        frappe.db.delete("Console Transaction Log", {"mix_barcode": ["in", barcodes]})
        frappe.db.delete("Console Mixing Label", {"mix_barcode": ["in", barcodes]})
        frappe.db.delete("Console Stock Cache", {"mix_barcode": ["in", barcodes]})
        frappe.db.commit()
