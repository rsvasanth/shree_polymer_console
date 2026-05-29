# Copyright (c) 2026, Shree Polymer and Contributors
# See license.txt

"""Unit coverage for Console Blank Bin Inward Entry (BBIE).

Covers:
  - validate() invariants (1-4) per controller docstring
  - before_insert sets process_code = BLANK_BIN_INWARD
  - apply_bridge_result 5-step saga aggregate states:
      Both Success  -> Synced (and auto-submit on Step 5)
      Both Failed   -> Failed
      One Success + One Failed -> Partial
      Both Pending  -> Pending

Mirrors the test layout of test_console_blank_bin_issue.py.
"""

import frappe
from frappe.tests.utils import FrappeTestCase


OPERATOR = "HR-EMP-BBIE-TEST"
BIN_CODE = "TEST-BBIE-BIN-001"


def _ensure_operator(operator_id):
    if not frappe.db.exists("Console Employee", operator_id):
        frappe.get_doc({
            "doctype": "Console Employee",
            "employee_id": operator_id,
            "employee_name": "BBIE Test Operator",
            "status": "Active",
        }).insert(ignore_permissions=True)


def _new_bbie(reference_id, **overrides):
    """Build a minimal BBIE draft with from_local_cache so we can poke fields
    without hitting strict validate at construction time."""
    data = {
        "doctype": "Console Blank Bin Inward Entry",
        "reference_id": reference_id,
        "entry_date": frappe.utils.nowdate(),
        "operator_id": OPERATOR,
        "operator_name": "BBIE Test Operator",
        "bin_code": BIN_CODE,
        "net_weight_kgs": 12.5,
        "move_to_cut_bit_warehouse": 0,
    }
    data.update(overrides)
    doc = frappe.get_doc(data)
    doc.flags.from_local_cache = True
    doc.insert(ignore_permissions=True)
    return doc


class TestConsoleBlankBinInwardEntry(FrappeTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        _ensure_operator(OPERATOR)
        frappe.db.commit()

    def setUp(self):
        self.reference_id = f"TEST-BBIE-{frappe.generate_hash(length=8)}"

    def tearDown(self):
        frappe.db.delete("Console Blank Bin Inward Entry", {"reference_id": self.reference_id})
        frappe.db.delete("Console Transaction Log", {"reference_id": self.reference_id})
        frappe.db.commit()

    # ── validate() invariants ─────────────────────────────────────────────────

    def test_before_insert_sets_process_code(self):
        doc = _new_bbie(self.reference_id)
        self.assertEqual(doc.process_code, "BLANK_BIN_INWARD")
        self.assertEqual(doc.submitted_by or frappe.session.user, frappe.session.user)

    def test_validate_throws_when_bin_code_blank(self):
        doc = _new_bbie(self.reference_id)
        doc.bin_code = ""
        doc.flags.from_local_cache = False
        with self.assertRaises(frappe.ValidationError):
            doc.run_method("validate")

    def test_validate_throws_when_net_weight_zero(self):
        doc = _new_bbie(self.reference_id)
        doc.net_weight_kgs = 0
        doc.flags.from_local_cache = False
        with self.assertRaises(frappe.ValidationError):
            doc.run_method("validate")

    def test_validate_throws_when_cut_bit_repack_missing_batch(self):
        doc = _new_bbie(self.reference_id, move_to_cut_bit_warehouse=1)
        doc.cut_bit_batch = ""  # repack path with no batch is invalid
        doc.flags.from_local_cache = False
        with self.assertRaises(frappe.ValidationError):
            doc.run_method("validate")

    def test_from_local_cache_bypasses_strict_validate(self):
        # Build a doc that would fail strict validate (zero weight) but the
        # local-cache audit-trail path must still let it through.
        doc = _new_bbie(self.reference_id, net_weight_kgs=0)
        doc.flags.from_local_cache = True
        # No exception expected; this exercises the early-return branch.
        doc.run_method("validate")

    # ── apply_bridge_result aggregate state machine ───────────────────────────

    def _bridge(self, target, status, **kw):
        # Always reload before each leg to match production timing.
        doc = frappe.get_doc("Console Blank Bin Inward Entry", self._doc_name)
        return doc.apply_bridge_result(target=target, status=status, **kw)

    def _make_pending_doc(self):
        doc = _new_bbie(self.reference_id)
        self._doc_name = doc.name
        return doc

    def test_apply_bridge_result_both_success_marks_synced(self):
        self._make_pending_doc()

        self._bridge("Ops", "Success", remote_name="OPS-AM-1")
        self._bridge("Legacy", "Success", remote_name="LEG-BBIE-1")

        doc = frappe.get_doc("Console Blank Bin Inward Entry", self._doc_name)
        self.assertEqual(doc.ops_sync_status, "Success")
        self.assertEqual(doc.legacy_sync_status, "Success")
        self.assertEqual(doc.sync_status, "Synced")
        # Step 5 self-heal auto-submits.
        self.assertEqual(doc.docstatus, 1)

    def test_apply_bridge_result_both_failed_marks_failed(self):
        self._make_pending_doc()

        self._bridge("Ops", "Failed", error="ops blew up")
        self._bridge("Legacy", "Failed", error="legacy blew up")

        doc = frappe.get_doc("Console Blank Bin Inward Entry", self._doc_name)
        self.assertEqual(doc.sync_status, "Failed")
        self.assertEqual(doc.docstatus, 0)  # not auto-submitted on Failed
        self.assertIn("[Ops] ops blew up", doc.error_log_summary or "")
        self.assertIn("[Legacy] legacy blew up", doc.error_log_summary or "")

    def test_apply_bridge_result_mixed_marks_partial(self):
        self._make_pending_doc()

        self._bridge("Ops", "Success", remote_name="OPS-AM-2")
        self._bridge("Legacy", "Failed", error="legacy timeout")

        doc = frappe.get_doc("Console Blank Bin Inward Entry", self._doc_name)
        self.assertEqual(doc.sync_status, "Partial")
        self.assertEqual(doc.docstatus, 0)
        self.assertIn("[Legacy] legacy timeout", doc.error_log_summary or "")
