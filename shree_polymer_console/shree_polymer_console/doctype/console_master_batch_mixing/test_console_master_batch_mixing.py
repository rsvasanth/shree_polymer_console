# Copyright (c) 2026, Shree Polymer and Contributors
# See license.txt

import frappe
from frappe.tests.utils import FrappeTestCase
from shree_polymer_console.shree_polymer_console.api import (
    create_local_master_batch_mixing,
    initialize_submission,
)


class TestConsoleMasterBatchMixing(FrappeTestCase):
    """Wave 1 + Wave 1.5 hardening tests for Console Master Batch Mixing.

    Two paths exercised:
        1. api._safe_local_create (audit-trail) — flags.from_local_cache bypass
        2. Desk UI direct insert — validate runs strictly
    """

    def setUp(self):
        self.reference_id = "TEST-MBM-DOD-001"
        self.submit_ref = "TEST-MBM-SUBMIT-001"
        self.partial_ref = "TEST-MBM-PARTIAL-001"
        # Idempotent cleanup
        for ref in (self.reference_id, self.submit_ref, self.partial_ref, "INVALID-REF"):
            frappe.db.delete("Console Master Batch Mixing", {"reference_id": ref})
            frappe.db.delete("Console Transaction Log", {"reference_id": ref})
        frappe.db.commit()

    def tearDown(self):
        for ref in (self.reference_id, self.submit_ref, self.partial_ref, "INVALID-REF"):
            frappe.db.delete("Console Master Batch Mixing", {"reference_id": ref})
            frappe.db.delete("Console Transaction Log", {"reference_id": ref})
        frappe.db.commit()

    def _payload(self, reference_id):
        return {
            "metadata": {
                "process_code": "MASTER_BATCH_MIXING",
                "produced_item": "MB-ITEM-001",
                "reference_id": reference_id,
            },
            "reference_id": reference_id,
            "mix_barcode": "MIX001",
            "work_order_data": {
                "item_to_manufacture": "MB-ITEM-001",
                "qty_to_manufacture": 100,
                "bom_no": "BOM-MB-001",
                "planned_start_date": "2026-05-24",
                "referenceid": reference_id,
                "operation": "Master Batch Mixing",
            },
            "job_card_data": {
                "employee_code": "HR-EMP-TEST",
                "completed_qty": 100,
                "start_time": "2026-05-24 09:00:00",
                "end_time": "2026-05-24 10:00:00",
            },
            "stock_entry_data": {
                "fg_item": "MB-ITEM-001",
                "fg_qty": 100,
                "posting_date": "2026-05-24",
                "posting_time": "10:00:00",
                "consumption_items": [
                    {"item_code": "RM-001", "qty": 50, "s_warehouse": "Mixing - SPP", "batch_no": "RAW-001"}
                ],
                "items": [
                    {"item_code": "RM-001", "qty": 50, "s_warehouse": "Mixing - SPP", "batch_no": "RAW-001"},
                    {"item_code": "MB-ITEM-001", "qty": 100, "t_warehouse": "Mixing - SPP", "is_finished_item": 1},
                ],
            },
        }

    def test_create_and_submit_lifecycle(self):
        """Direct local audit helper persists record and child rows only."""
        payload = {"context": self._payload(self.reference_id)}

        doc_name = create_local_master_batch_mixing(payload, self.reference_id)
        self.assertTrue(doc_name, "create_local_master_batch_mixing should return a doc name")

        doc = frappe.get_doc("Console Master Batch Mixing", doc_name)
        self.assertEqual(doc.process_code, "MASTER_BATCH_MIXING")
        self.assertEqual(doc.mix_barcode, "MIX001")
        # Child rows persisted from stock_entry_data.consumption_items
        self.assertEqual(len(doc.consumption_items), 1)
        self.assertEqual(doc.consumption_items[0].item_code, "RM-001")
        self.assertEqual(doc.consumption_items[0].qty, 50)
        self.assertFalse(frappe.db.exists("Console Transaction Log", {"reference_id": self.reference_id}))

    def test_initialize_submission_creates_target_logs(self):
        """Real submit layer creates local audit doc plus pending Ops and Legacy logs."""
        res = initialize_submission(self._payload(self.submit_ref))

        self.assertEqual(res.get("status"), "Success", res)
        self.assertEqual(res.get("reference_id"), self.submit_ref)
        self.assertTrue(
            frappe.db.exists("Console Master Batch Mixing", {"reference_id": self.submit_ref})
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
        self.assertIn("ops_stock_entry", ops_log.request_payload)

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
