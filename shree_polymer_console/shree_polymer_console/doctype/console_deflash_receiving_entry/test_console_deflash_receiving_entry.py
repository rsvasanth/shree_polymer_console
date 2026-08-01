# Copyright (c) 2026, Shree Polymer and Contributors
# See license.txt

"""Unit coverage for Console Deflash Receiving Entry (CDRE).

Mirrors test_console_deflash_dispatch_entry. Variance-field plumbing is
covered by the saga tests — the bridge populates them; Console does not
compute (legacy does, this PR).
"""

import frappe
from frappe.tests.utils import FrappeTestCase


OPERATOR = "HR-EMP-CDRE-TEST"
LOT_NUMBER = "TEST-DEFLASH-RECV-LOT-001"


def _ensure_operator(operator_id):
    if not frappe.db.exists("Console Employee", operator_id):
        frappe.get_doc({
            "doctype": "Console Employee",
            "employee_id": operator_id,
            "employee_name": "CDRE Test Operator",
            "status": "Active",
        }).insert(ignore_permissions=True)


def _new_cdre(reference_id, **overrides):
    data = {
        "doctype": "Console Deflash Receiving Entry",
        "reference_id": reference_id,
        "entry_date": frappe.utils.nowdate(),
        "operator_id": OPERATOR,
        "operator_name": "CDRE Test Operator",
        "lot_number": LOT_NUMBER,
        "product_weight": 14.706,
        "scrap_weight": 1.862,
        "qty": 500,
        "vendor_warehouse_id": "DF400",
        "vendor_warehouse": "DF400: OPERATORS SPP",
        "target_warehouse": "U2-Store - SPP",
    }
    data.update(overrides)
    doc = frappe.get_doc(data)
    doc.flags.from_local_cache = True
    doc.insert(ignore_permissions=True)
    return doc


class TestConsoleDeflashReceivingEntry(FrappeTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        _ensure_operator(OPERATOR)
        frappe.db.commit()

    def setUp(self):
        self.reference_id = f"TEST-CDRE-{frappe.generate_hash(length=8)}"

    def tearDown(self):
        frappe.db.delete("Console Deflash Receiving Entry", {"reference_id": self.reference_id})
        frappe.db.delete("Console Transaction Log", {"reference_id": self.reference_id})
        frappe.db.commit()

    # ── validate() invariants ─────────────────────────────────────────────────

    def test_before_insert_sets_process_code(self):
        doc = _new_cdre(self.reference_id)
        self.assertEqual(doc.process_code, "DEFLASH_RECEIVING")

    def test_validate_throws_when_product_weight_zero(self):
        doc = _new_cdre(self.reference_id)
        doc.product_weight = 0
        doc.flags.from_local_cache = False
        with self.assertRaises(frappe.ValidationError):
            doc.run_method("validate")

    def test_validate_throws_when_scrap_weight_negative(self):
        doc = _new_cdre(self.reference_id)
        doc.scrap_weight = -1.0
        doc.flags.from_local_cache = False
        with self.assertRaises(frappe.ValidationError):
            doc.run_method("validate")

    def test_from_local_cache_bypasses_strict_validate(self):
        doc = _new_cdre(self.reference_id, product_weight=0, scrap_weight=-1)
        doc.flags.from_local_cache = True
        doc.run_method("validate")  # must not raise

    # ── apply_bridge_result aggregate state machine ───────────────────────────

    def _make_pending_doc(self):
        doc = _new_cdre(self.reference_id)
        self._doc_name = doc.name
        return doc

    def _bridge(self, target, status, **kw):
        doc = frappe.get_doc("Console Deflash Receiving Entry", self._doc_name)
        return doc.apply_bridge_result(target=target, status=status, **kw)

    def test_apply_bridge_result_both_success_marks_synced(self):
        self._make_pending_doc()

        self._bridge("Ops", "Success", remote_name="MAT-STE-2026-99201")
        self._bridge("Legacy", "Success", remote_name="DRE-99201")

        doc = frappe.get_doc("Console Deflash Receiving Entry", self._doc_name)
        self.assertEqual(doc.ops_sync_status, "Success")
        self.assertEqual(doc.legacy_sync_status, "Success")
        self.assertEqual(doc.sync_status, "Synced")
        self.assertEqual(doc.docstatus, 1)

    def test_apply_bridge_result_both_failed_marks_failed(self):
        self._make_pending_doc()

        self._bridge("Ops", "Failed", error="warehouse mapping missing")
        self._bridge("Legacy", "Failed", error="duplicate receipt")

        doc = frappe.get_doc("Console Deflash Receiving Entry", self._doc_name)
        self.assertEqual(doc.sync_status, "Failed")
        self.assertEqual(doc.docstatus, 0)
        self.assertIn("[Ops] warehouse mapping missing", doc.error_log_summary or "")
        self.assertIn("[Legacy] duplicate receipt", doc.error_log_summary or "")

    def test_apply_bridge_result_mixed_marks_partial(self):
        self._make_pending_doc()

        self._bridge("Ops", "Success", remote_name="MAT-STE-2026-99202")
        self._bridge("Legacy", "Failed", error="scrap warehouse missing")

        doc = frappe.get_doc("Console Deflash Receiving Entry", self._doc_name)
        self.assertEqual(doc.sync_status, "Partial")
        self.assertEqual(doc.docstatus, 0)
        self.assertIn("[Legacy] scrap warehouse missing", doc.error_log_summary or "")
