# Copyright (c) 2026, Shree Polymer and Contributors
# See license.txt

import frappe
from frappe.tests.utils import FrappeTestCase
from shree_polymer_console.shree_polymer_console.api import create_local_master_batch_mixing


class TestConsoleMasterBatchMixing(FrappeTestCase):
    """Wave 1 + Wave 1.5 hardening tests for Console Master Batch Mixing.

    Two paths exercised:
        1. api._safe_local_create (audit-trail) — flags.from_local_cache bypass
        2. Desk UI direct insert — validate runs strictly
    """

    def setUp(self):
        self.reference_id = "TEST-MBM-DOD-001"
        self.partial_ref = "TEST-MBM-PARTIAL-001"
        # Idempotent cleanup
        for ref in (self.reference_id, self.partial_ref, "INVALID-REF"):
            frappe.db.delete("Console Master Batch Mixing", {"reference_id": ref})
            frappe.db.delete("Console Transaction Log", {"reference_id": ref})
        frappe.db.commit()

    def tearDown(self):
        for ref in (self.reference_id, self.partial_ref, "INVALID-REF"):
            frappe.db.delete("Console Master Batch Mixing", {"reference_id": ref})
            frappe.db.delete("Console Transaction Log", {"reference_id": ref})
        frappe.db.commit()

    def test_create_and_submit_lifecycle(self):
        """Full payload through api → record persists with child rows + transaction log."""
        payload = {
            "context": {
                "metadata": {"produced_item": "MB-ITEM-001", "process_code": "MASTER_BATCH_MIXING"},
                "mix_barcode": "MIX001",
                "config": {"ops_target_warehouse": "U3-Store"},
                "stock_entry_data": {
                    "fg_item": "MB-ITEM-001",
                    "fg_qty": 100,
                    "consumption_items": [
                        {"item_code": "RM-001", "qty": 50, "s_warehouse": "U3-Store",
                         "batch_no": "RAW-001"}
                    ],
                },
            }
        }

        doc_name = create_local_master_batch_mixing(payload, self.reference_id)
        self.assertTrue(doc_name, "create_local_master_batch_mixing should return a doc name")

        doc = frappe.get_doc("Console Master Batch Mixing", doc_name)
        self.assertEqual(doc.process_code, "MASTER_BATCH_MIXING")
        self.assertEqual(doc.mix_barcode, "MIX001")
        # Child rows persisted from stock_entry_data.consumption_items
        self.assertEqual(len(doc.consumption_items), 1)
        self.assertEqual(doc.consumption_items[0].item_code, "RM-001")
        self.assertEqual(doc.consumption_items[0].qty, 50)
        # Transaction Log emitted
        self.assertTrue(frappe.db.exists("Console Transaction Log",
                                         {"reference_id": self.reference_id}))

    def test_partial_payload_still_lands_via_audit_path(self):
        """The api path uses flags.from_local_cache to bypass validate.
        Partial payloads (no item_code, no items) MUST still leave a diagnostic record.
        """
        payload = {
            "context": {
                "mix_barcode": "PARTIAL-MIX",
                # no produced_item, no consumption_items, no qty
            }
        }
        doc_name = create_local_master_batch_mixing(payload, self.partial_ref)
        self.assertTrue(doc_name, "Partial payload must still land for diagnostics")

        doc = frappe.get_doc("Console Master Batch Mixing", doc_name)
        self.assertEqual(doc.mix_barcode, "PARTIAL-MIX")
        self.assertEqual(doc.process_code, "MASTER_BATCH_MIXING")
        # No item_code, no children — but record exists with payload_snapshot
        self.assertTrue(doc.payload_snapshot, "payload_snapshot should be persisted for replay")

    def test_desk_path_validates_strictly(self):
        """Direct insert (Desk UI path) without from_local_cache flag → validate throws."""
        with self.assertRaises(frappe.ValidationError):
            doc = frappe.get_doc({
                "doctype": "Console Master Batch Mixing",
                "reference_id": "TEST-MBM-STRICT",
                "qty": 0,  # invalid
                "consumption_items": [],  # empty
            })
            doc.insert(ignore_permissions=True)
        # Cleanup any partial insert
        frappe.db.delete("Console Master Batch Mixing", {"reference_id": "TEST-MBM-STRICT"})
        frappe.db.commit()
