"""Phase 1 chain-order guard tests.

Verifies _assert_chain_order hard-blocks out-of-order moulding-chain
submissions against Console's own records (legacy_sync_status == "Success"):

  - Lot Inspection requires a Moulding Production Entry
  - Moulding Production Entry requires a Line Inspection
  - one inspection per (lot, inspection_type)  [duplicate guard]
  - a fresh first-step submission is allowed
"""

import frappe
from frappe.tests.utils import FrappeTestCase

from shree_polymer_console.shree_polymer_console.api import _assert_chain_order


class TestChainOrderGuards(FrappeTestCase):
    LOT = "TEST-CHAINGUARD-LOT"

    def setUp(self):
        for dt, key in (
            ("Console SPP QC Inspection", "lot_no"),
            ("Console Moulding Production Entry", "scan_lot_number"),
        ):
            frappe.db.delete(dt, {key: self.LOT})
        frappe.db.commit()

    def tearDown(self):
        for dt, key in (
            ("Console SPP QC Inspection", "lot_no"),
            ("Console Moulding Production Entry", "scan_lot_number"),
        ):
            frappe.db.delete(dt, {key: self.LOT})
        frappe.db.commit()

    # ── fixtures ───────────────────────────────────────────────────────────
    def _make_inspection(self, itype, ref, synced=True):
        doc = frappe.new_doc("Console SPP QC Inspection")
        doc.flags.from_local_cache = True
        doc.update({
            "inspection_type": itype,
            "lot_no": self.LOT,
            "reference_id": ref,
            "process_code": itype.upper().replace(" ", "_"),
            "product_ref_no": "TEST-CG-ITEM",
            "inspector_code": "TEST-CG-EMP",
            "legacy_sync_status": "Success" if synced else "Failed",
        })
        doc.insert(ignore_permissions=True, ignore_links=True)
        return doc

    def _make_mpe(self, ref, synced=True):
        doc = frappe.new_doc("Console Moulding Production Entry")
        doc.flags.from_local_cache = True
        doc.update({
            "scan_lot_number": self.LOT,
            "reference_id": ref,
            "process_code": "MOULDING_PRODUCTION_ENTRY",
            "weight": 1,
            "operator": "TEST-CG-EMP",
            "moulding_date": frappe.utils.nowdate(),
            "job_card": "TEST-CG-JC",
            "compound": "TEST-CG-CMP",
            "number_of_lifts": 1,
            "legacy_sync_status": "Success" if synced else "Failed",
        })
        doc.insert(ignore_permissions=True, ignore_links=True)
        return doc

    def _ctx(self):
        return {"lot_no": self.LOT, "scan_lot_number": self.LOT}

    # ── tests ──────────────────────────────────────────────────────────────
    def test_line_first_step_allowed(self):
        # No prior records — a fresh Line Inspection must pass.
        _assert_chain_order("LINE_INSPECTION", self._ctx())

    def test_lot_inspection_requires_mpe(self):
        with self.assertRaises(frappe.ValidationError):
            _assert_chain_order("LOT_INSPECTION", self._ctx())

    def test_mpe_requires_line_inspection(self):
        with self.assertRaises(frappe.ValidationError):
            _assert_chain_order("MOULDING_PRODUCTION_ENTRY", self._ctx())

    def test_mpe_allowed_after_synced_line(self):
        self._make_inspection("Line Inspection", "CG-LN-1")
        _assert_chain_order("MOULDING_PRODUCTION_ENTRY", self._ctx())

    def test_lot_allowed_after_synced_mpe(self):
        self._make_inspection("Line Inspection", "CG-LN-2")
        self._make_mpe("CG-MPE-1")
        _assert_chain_order("LOT_INSPECTION", self._ctx())

    def test_duplicate_inspection_blocked(self):
        self._make_inspection("Line Inspection", "CG-LN-3")
        with self.assertRaises(frappe.ValidationError):
            _assert_chain_order("LINE_INSPECTION", self._ctx())

    def test_failed_upstream_does_not_satisfy_guard(self):
        # A failed Line Inspection must NOT unblock MPE (only "Success" counts).
        self._make_inspection("Line Inspection", "CG-LN-4", synced=False)
        with self.assertRaises(frappe.ValidationError):
            _assert_chain_order("MOULDING_PRODUCTION_ENTRY", self._ctx())
