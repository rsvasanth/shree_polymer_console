# Copyright (c) 2026, Shree Polymer and Contributors
# See license.txt

import frappe
from frappe.tests.utils import FrappeTestCase

from shree_polymer_console.shree_polymer_console.api import (
    build_transaction_payload,
    create_local_blank_bin_issue,
    initialize_submission,
    validate_blank_issue_barcode,
)


class TestConsoleBlankBinIssue(FrappeTestCase):
    def setUp(self):
        self.reference_id = "TEST-BBI-DOD-001"
        self.submit_ref = "TEST-BBI-SUBMIT-001"
        self.bin_barcode = "TEST-BBI-BIN-001"
        self.compound = "TEST-BBI-COMPOUND"
        self.mat = "TEST-BBI-MAT"

        for ref in (self.reference_id, self.submit_ref):
            frappe.db.delete("Console Blank Bin Issue", {"reference_id": ref})
            frappe.db.delete("Console Transaction Log", {"reference_id": ref})

        frappe.db.delete("Console Item Bin Mapping", {"blanking__bin": self.bin_barcode})
        frappe.db.delete("Console Blanking Bin", {"barcode_text": self.bin_barcode})
        frappe.db.delete("Console BOM", {"ops_name": "TEST-BBI-BOM"})

        for item_code, item_group in ((self.compound, "Compound"), (self.mat, "Mat")):
            if not frappe.db.exists("Console Item", item_code):
                frappe.get_doc({
                    "doctype": "Console Item",
                    "item_code": item_code,
                    "item_name": item_code,
                    "item_group": item_group,
                }).insert(ignore_permissions=True)

        frappe.get_doc({
            "doctype": "Console Blanking Bin",
            "barcode_text": self.bin_barcode,
            "bin_weight": 1.4,
            "is_active": 1,
        }).insert(ignore_permissions=True)

        frappe.get_doc({
            "doctype": "Console Item Bin Mapping",
            "compound": self.compound,
            "mat": self.mat,
            "blanking__bin": self.bin_barcode,
            "is_retired": 0,
            "spp_batch_number": "TEST-BBI-BATCH",
            "qty": 4.1,
            "reference_id": "TEST-BDC-REF",
        }).insert(ignore_permissions=True)

        frappe.get_doc({
            "doctype": "Console BOM",
            "ops_name": "TEST-BBI-BOM",
            "item": self.mat,
            "is_active": 1,
            "is_active_bom": 1,
        }).insert(ignore_permissions=True)
        frappe.get_doc({
            "doctype": "Console BOM Item",
            "parent": "TEST-BBI-BOM",
            "parenttype": "Console BOM",
            "parentfield": "bom_items",
            "item_code": self.compound,
            "item_name": self.compound,
            "qty": 1,
            "uom": "Kg",
        }).insert(ignore_permissions=True)

        frappe.db.commit()

    def tearDown(self):
        for ref in (self.reference_id, self.submit_ref):
            frappe.db.delete("Console Blank Bin Issue", {"reference_id": ref})
            frappe.db.delete("Console Transaction Log", {"reference_id": ref})
        frappe.db.delete("Console Item Bin Mapping", {"blanking__bin": self.bin_barcode})
        frappe.db.delete("Console Blanking Bin", {"barcode_text": self.bin_barcode})
        frappe.db.delete("Console BOM", {"ops_name": "TEST-BBI-BOM"})
        frappe.db.commit()

    def _payload(self, reference_id):
        return {
            "metadata": {
                "process_code": "BLANK_BIN_ISSUE",
                "reference_id": reference_id,
                "run_as": "QA Tester",
            },
            "reference_id": reference_id,
            "operator_id": "HR-EMP-TEST",
            "scan_production_lot": "TEST-LOT-001",
            "scan_bin": self.bin_barcode,
            "job_card": "TEST-JOB-CARD",
            "production_item": self.mat,
            "qty_to_manufacture": 290,
            "press": "TEST-PRESS",
            "mould": "TEST-MOULD",
            "bin": self.bin_barcode,
            "asset_name": self.bin_barcode,
            "bin_weight": 1.4,
            "compound": self.compound,
            "spp_batch_number": "TEST-BBI-BATCH",
            "qty": 4.1,
            "items": [
                {
                    "job_card": "TEST-JOB-CARD",
                    "production_item": self.mat,
                    "qty_to_manufacture": 290,
                    "press": "TEST-PRESS",
                    "mould": "TEST-MOULD",
                    "bin": self.bin_barcode,
                    "asset_name": self.bin_barcode,
                    "bin_weight": 1.4,
                    "compound": self.compound,
                    "spp_batch_number": "TEST-BBI-BATCH",
                    "qty": 4.1,
                    "is_completed": 0,
                }
            ],
        }

    def test_scan_bin_uses_console_item_bin_mapping_with_item_to_produce(self):
        result = validate_blank_issue_barcode(
            self.bin_barcode,
            "scan_bin",
            production_item=self.mat,
        )

        self.assertTrue(result.get("ok"), result)
        self.assertEqual(result["message"]["barcode_text"], self.bin_barcode)
        self.assertEqual(result["message"]["mat"], self.mat)
        self.assertEqual(result["message"]["compound"], self.compound)

    def test_create_local_persists_legacy_parent_fields(self):
        doc_name = create_local_blank_bin_issue({"context": self._payload(self.reference_id)}, self.reference_id)
        self.assertTrue(doc_name)

        doc = frappe.get_doc("Console Blank Bin Issue", doc_name)
        self.assertEqual(doc.scan_production_lot, "TEST-LOT-001")
        self.assertEqual(doc.scan_bin, self.bin_barcode)
        self.assertEqual(doc.production_item, self.mat)
        self.assertEqual(doc.qty_to_manufacture, 290)
        self.assertEqual(doc.bin_weight, 1.4)
        self.assertEqual(doc.spp_batch_number, "TEST-BBI-BATCH")
        self.assertEqual(doc.qty, 4.1)
        self.assertEqual(len(doc.items), 1)
        self.assertEqual(doc.items[0].production_item, self.mat)

    def test_ops_payload_is_audit_only_no_console_doctype_create(self):
        payload = build_transaction_payload(self._payload(self.reference_id), target_system="Ops")

        self.assertEqual(payload["sequence"], [])

    def test_initialize_submission_creates_legacy_and_ops_logs_without_ops_bbi_doc(self):
        result = initialize_submission(self._payload(self.submit_ref))

        self.assertEqual(result.get("status"), "Success", result)
        logs = frappe.get_all(
            "Console Transaction Log",
            filters={"reference_id": self.submit_ref},
            fields=["target_system", "status", "request_payload"],
            order_by="target_system",
        )
        self.assertEqual({log.target_system for log in logs}, {"Legacy", "Ops"})
        self.assertTrue(all(log.status == "Pending" for log in logs))

        ops_log = next(log for log in logs if log.target_system == "Ops")
        self.assertNotIn("Console Blank Bin Issue", ops_log.request_payload or "")
        self.assertIn('"sequence": []', ops_log.request_payload or "")
