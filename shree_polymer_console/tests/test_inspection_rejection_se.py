"""Inspection rejection Stock Entry — consolidated at Lot Inspection.

The rejected moulded FG belongs to the MPE FG batch (T<lot>), which only exists
after moulding. So Line/Patrol do NOT emit a rejection SE; instead Lot
Inspection (which requires MPE) builds ONE consolidated rejection SE for the
lot's total rejected FG across Line + Patrol + Lot, batched to T<lot>.
"""

from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase

from shree_polymer_console.shree_polymer_console import api
from shree_polymer_console.shree_polymer_console.api import build_transaction_payload


def _se_step(tx):
    return next((s for s in tx.get("sequence", [])
                 if s.get("step_id") == "ops_rejection_stock_entry"), None)


class TestInspectionRejectionSE(FrappeTestCase):
    LOT = "P2-REJ-LOT"

    def setUp(self):
        if not frappe.db.exists("Console Process Template", "LOT_INSPECTION"):
            self.skipTest("LOT_INSPECTION template not seeded on this site")
        frappe.db.delete("Console SPP QC Inspection", {"lot_no": self.LOT})

    def tearDown(self):
        frappe.db.delete("Console SPP QC Inspection", {"lot_no": self.LOT})

    def _make_inspection(self, itype, ref, rejected_kg):
        d = frappe.new_doc("Console SPP QC Inspection")
        d.flags.from_local_cache = True
        d.update({"inspection_type": itype, "lot_no": self.LOT, "reference_id": ref,
                  "legacy_sync_status": "Success",
                  "process_code": itype.upper().replace(" ", "_"),
                  "product_ref_no": "P2-REJ-ITEM", "inspector_code": "X",
                  "total_rejected_qty_kg": rejected_kg})
        d.insert(ignore_permissions=True, ignore_links=True)

    def _lot_payload(self, own_rejected_kg):
        return {
            "metadata": {"process_code": "LOT_INSPECTION"},
            "reference_id": "P2-REJ-LOT-INS",
            "inspection_type": "Lot Inspection",
            "lot_no": self.LOT,
            "product_ref_no": "P2-REJ-ITEM",
            "total_rejected_qty_kg": own_rejected_kg,
            "status": "Accepted",
        }

    def test_line_inspection_has_no_rejection_se(self):
        raw = {"metadata": {"process_code": "LINE_INSPECTION"}, "reference_id": "P2-LN",
               "inspection_type": "Line Inspection", "lot_no": self.LOT,
               "production_item": "P2-REJ-ITEM", "total_rejected_qty_kg": 0.065}
        tx = build_transaction_payload(raw, target_system="Ops")
        self.assertIsNone(_se_step(tx), "Line must not emit a rejection SE (batch not yet exists)")

    def test_lot_consolidates_rejection_across_inspections(self):
        self._make_inspection("Line Inspection", "RJ-L", 0.065)
        self._make_inspection("Patrol Inspection", "RJ-P", 0.040)
        tx = build_transaction_payload(self._lot_payload(0.020), target_system="Ops")

        lr = tx["context"]["lot_rejection_se"]
        # one item per inspection-with-rejection: Line + Patrol + current Lot
        self.assertEqual(len(lr["items"]), 3)
        self.assertEqual(lr["batch_no"], "TP2-REJ-LOT")
        for it in lr["items"]:
            self.assertEqual(it["batch_no"], "TP2-REJ-LOT")
            self.assertEqual(it["s_warehouse"], "Unit-2 Store - SPP")
            self.assertEqual(it["t_warehouse"], "F1 - Rejection - SPP")
        self.assertEqual(sorted(float(i["qty"]) for i in lr["items"]), [0.02, 0.04, 0.065])

        step = _se_step(tx)
        self.assertIsNotNone(step, "Lot must emit the consolidated rejection SE")
        self.assertTrue(step["params"]["__submit"])

    def test_lot_no_rejection_omits_se(self):
        tx = build_transaction_payload(self._lot_payload(0), target_system="Ops")
        self.assertIsNone(_se_step(tx), "no rejection anywhere -> no SE")

    # --- Nos -> Kg conversion for Lot inspection (the morning bug) -------------
    # The Dash sends rejected pieces (Nos) with kg=0 when the mould blank weight
    # isn't populated client-side. The Lot rejection moves in Kg, so the server
    # must convert Nos -> Kg via the piece weight, else no rejection SE is built.

    def _lot_nos_payload(self, **extra):
        p = {"metadata": {"process_code": "LOT_INSPECTION"},
             "reference_id": "P2-REJ-LOT-NOS", "inspection_type": "Lot Inspection",
             "lot_no": self.LOT, "product_ref_no": "P2-REJ-ITEM",
             "mould": "MLD-FAKE-A", "total_rejected_qty_kg": 0}
        p.update(extra)
        return p

    def test_lot_rejection_converts_nos_to_kg_when_kg_zero(self):
        with patch.object(api, "_resolve_inspection_piece_kg", return_value=0.002):
            out = api._normalise_lot_inspection_payload(
                self._lot_nos_payload(total_rejected_qty=3))
        self.assertAlmostEqual(out["total_rejected_qty_kg"], 0.006, places=6)
        items = out["lot_rejection_se"]["items"]
        self.assertEqual(len(items), 1)
        self.assertAlmostEqual(float(items[0]["qty"]), 0.006, places=3)

    def test_lot_rejection_kg_from_defect_rows_without_total(self):
        with patch.object(api, "_resolve_inspection_piece_kg", return_value=0.002):
            out = api._normalise_lot_inspection_payload(self._lot_nos_payload(
                items=[{"defect_type": "UNDER_CURE", "rejected_kg": "", "rejected_nos": "3"}]))
        self.assertEqual(len(out["lot_rejection_se"]["items"]), 1)
        self.assertAlmostEqual(out["total_rejected_qty_kg"], 0.006, places=6)

    def test_lot_rejection_explicit_kg_is_not_recomputed(self):
        with patch.object(api, "_resolve_inspection_piece_kg", return_value=0.002) as m:
            out = api._normalise_lot_inspection_payload(
                self._lot_nos_payload(total_rejected_qty=3, total_rejected_qty_kg=0.5))
        self.assertEqual(out["total_rejected_qty_kg"], 0.5)
        m.assert_not_called()

    def test_lot_rejection_no_piece_weight_omits_se(self):
        # Unresolvable piece weight -> no fabricated kg, no rejection SE.
        with patch.object(api, "_resolve_inspection_piece_kg", return_value=None):
            out = api._normalise_lot_inspection_payload(
                self._lot_nos_payload(total_rejected_qty=3))
        self.assertEqual(out["total_rejected_qty_kg"], 0)
        self.assertFalse(out["lot_rejection_se"]["items"])
