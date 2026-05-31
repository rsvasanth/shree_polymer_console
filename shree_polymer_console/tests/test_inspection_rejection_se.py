"""Phase 2 — structural test for the Ops rejection Stock Entry.

The generic Ops engine builds documents from the template's action sequence,
so we verify build_transaction_payload emits a correct create_doc → Stock
Entry step for a Line Inspection with rejection, and omits it when there is
no rejection. (Whether Ops *posts* it depends on live stock, which is an
environment concern, not a code one.)
"""

import frappe
from frappe.tests.utils import FrappeTestCase

from shree_polymer_console.shree_polymer_console.api import build_transaction_payload


def _line_payload(rejected_kg, rejected_nos):
    return {
        "metadata": {"process_code": "LINE_INSPECTION"},
        "reference_id": "P2-TEST",
        "inspection_type": "Line Inspection",
        "lot_no": "P2-TEST-LOT",
        "production_item": "P2-TEST-ITEM",
        "item_code": "P2-TEST-ITEM",
        "total_inspected_qty_nos": 250,
        "one_no_qty_equal_kgs": 0.0065,
        "total_rejected_qty": rejected_nos,
        "total_rejected_qty_kg": rejected_kg,
        "status": "Accepted",
        "items": [{"defect_type": "FLOW-(FL)", "rejected_nos": str(rejected_nos),
                   "rejected_kg": str(rejected_kg)}] if rejected_nos else [],
    }


class TestInspectionRejectionSE(FrappeTestCase):
    def setUp(self):
        if not frappe.db.exists("Console Process Template", "LINE_INSPECTION"):
            self.skipTest("LINE_INSPECTION template not seeded on this site")

    def _se_step(self, tx):
        return next((s for s in tx.get("sequence", [])
                     if s.get("step_id") == "ops_rejection_stock_entry"), None)

    def test_rejection_builds_stock_entry(self):
        tx = build_transaction_payload(_line_payload(0.065, 10), target_system="Ops")
        step = self._se_step(tx)
        self.assertIsNotNone(step, "rejection SE step missing from Ops sequence")
        p = step["params"]
        self.assertEqual(p.get("doctype"), "Stock Entry")
        self.assertEqual(p.get("stock_entry_type"), "Material Transfer")
        self.assertEqual(p.get("from_warehouse"), "Unit-2 Store - SPP")
        self.assertEqual(p.get("to_warehouse"), "F1 - Rejection - SPP")
        item = p["items"][0]
        self.assertEqual(item.get("item_code"), "P2-TEST-ITEM")
        self.assertEqual(item.get("uom"), "Kg")
        self.assertEqual(float(item.get("qty")), 0.065)
        self.assertTrue(p.get("__submit"))

    def test_no_rejection_omits_stock_entry(self):
        tx = build_transaction_payload(_line_payload(0, 0), target_system="Ops")
        self.assertIsNone(self._se_step(tx), "SE must not be built when rejection is zero")
