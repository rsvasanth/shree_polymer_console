# Copyright (c) 2026, Shree Polymer and Contributors
# See license.txt

"""Unit coverage for Console Deflash Dispatch Entry (CDDE).

Covers:
  - validate() invariants (lot_number, qty)
  - flags.from_local_cache bypasses strict validate (audit-trail path)
  - before_insert sets process_code = DEFLASH_DISPATCH
  - apply_bridge_result 5-step saga aggregate states

Mirrors test_console_blank_bin_inward_entry layout.
"""

import frappe
from frappe.tests.utils import FrappeTestCase


OPERATOR = "HR-EMP-CDDE-TEST"
LOT_NUMBER = "TEST-DEFLASH-LOT-001"


def _ensure_operator(operator_id):
    if not frappe.db.exists("Console Employee", operator_id):
        frappe.get_doc({
            "doctype": "Console Employee",
            "employee_id": operator_id,
            "employee_name": "CDDE Test Operator",
            "status": "Active",
        }).insert(ignore_permissions=True)


def _new_cdde(reference_id, **overrides):
    """Build a minimal CDDE draft with from_local_cache so we can poke fields
    without hitting strict validate at construction time."""
    data = {
        "doctype": "Console Deflash Dispatch Entry",
        "reference_id": reference_id,
        "entry_date": frappe.utils.nowdate(),
        "operator_id": OPERATOR,
        "operator_name": "CDDE Test Operator",
        "lot_number": LOT_NUMBER,
        "qty": 5713,
        "product_weight": 16.568,
        "vendor_warehouse_id": "DF039",
        "vendor_warehouse": "DF039:  SANTHANAKUMARI - SPP",
        "source_warehouse": "U2-Store - SPP",
    }
    data.update(overrides)
    doc = frappe.get_doc(data)
    doc.flags.from_local_cache = True
    doc.insert(ignore_permissions=True)
    return doc


class TestConsoleDeflashDispatchEntry(FrappeTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        _ensure_operator(OPERATOR)
        frappe.db.commit()

    def setUp(self):
        self.reference_id = f"TEST-CDDE-{frappe.generate_hash(length=8)}"

    def tearDown(self):
        frappe.db.delete("Console Deflash Dispatch Entry", {"reference_id": self.reference_id})
        frappe.db.delete("Console Transaction Log", {"reference_id": self.reference_id})
        frappe.db.commit()

    # ── validate() invariants ─────────────────────────────────────────────────

    def test_before_insert_sets_process_code(self):
        doc = _new_cdde(self.reference_id)
        self.assertEqual(doc.process_code, "DEFLASH_DISPATCH")

    def test_validate_throws_when_lot_number_blank(self):
        doc = _new_cdde(self.reference_id)
        doc.lot_number = ""
        doc.flags.from_local_cache = False
        with self.assertRaises(frappe.ValidationError):
            doc.run_method("validate")

    def test_validate_throws_when_qty_zero(self):
        doc = _new_cdde(self.reference_id)
        doc.qty = 0
        doc.flags.from_local_cache = False
        with self.assertRaises(frappe.ValidationError):
            doc.run_method("validate")

    def test_from_local_cache_bypasses_strict_validate(self):
        # qty=0 would fail the controller's strict validate, but from_local_cache
        # must early-return so the audit-trail write path can persist a partial
        # payload. Use a non-blank lot_number so Frappe's JSON-level reqd is
        # satisfied; we're only exercising the controller bypass.
        doc = _new_cdde(self.reference_id, qty=0)
        doc.flags.from_local_cache = True
        doc.run_method("validate")  # must not raise

    # ── apply_bridge_result aggregate state machine ───────────────────────────

    def _make_pending_doc(self):
        doc = _new_cdde(self.reference_id)
        self._doc_name = doc.name
        return doc

    def _bridge(self, target, status, **kw):
        doc = frappe.get_doc("Console Deflash Dispatch Entry", self._doc_name)
        return doc.apply_bridge_result(target=target, status=status, **kw)

    def test_apply_bridge_result_both_success_marks_synced(self):
        self._make_pending_doc()

        self._bridge("Ops", "Success", remote_name="MAT-STE-2026-99001")
        self._bridge("Legacy", "Success", remote_name="DDE-99001")

        doc = frappe.get_doc("Console Deflash Dispatch Entry", self._doc_name)
        self.assertEqual(doc.ops_sync_status, "Success")
        self.assertEqual(doc.legacy_sync_status, "Success")
        self.assertEqual(doc.sync_status, "Synced")
        self.assertEqual(doc.docstatus, 1)  # Step 5 auto-submit

    def test_apply_bridge_result_both_failed_marks_failed(self):
        self._make_pending_doc()

        self._bridge("Ops", "Failed", error="warehouse mapping missing")
        self._bridge("Legacy", "Failed", error="customer not found")

        doc = frappe.get_doc("Console Deflash Dispatch Entry", self._doc_name)
        self.assertEqual(doc.sync_status, "Failed")
        self.assertEqual(doc.docstatus, 0)
        self.assertIn("[Ops] warehouse mapping missing", doc.error_log_summary or "")
        self.assertIn("[Legacy] customer not found", doc.error_log_summary or "")

    def test_apply_bridge_result_mixed_marks_partial(self):
        self._make_pending_doc()

        self._bridge("Ops", "Success", remote_name="MAT-STE-2026-99002")
        self._bridge("Legacy", "Failed", error="legacy timeout")

        doc = frappe.get_doc("Console Deflash Dispatch Entry", self._doc_name)
        self.assertEqual(doc.sync_status, "Partial")
        self.assertEqual(doc.docstatus, 0)
        self.assertIn("[Legacy] legacy timeout", doc.error_log_summary or "")
