"""Inspection rejection Stock Entry — legacy-parity flow.

Line/Patrol inspections create a DRAFT rejection SE (no batch, moulding FG
warehouse -> rejection warehouse, counted in Kg). The Lot inspection backfills
batch T<lot> onto those drafts and submits them, plus moves its own rejection.
Mirrors legacy make_stock_entry + submit_inspection_stock_entry_immediately.
"""

import frappe
from frappe.tests.utils import FrappeTestCase

from shree_polymer_console.shree_polymer_console.api import (
    _normalise_line_inspection_payload,
    _normalise_patrol_inspection_payload,
    _normalise_lot_inspection_payload,
    MOULDING_OPS_FG_WAREHOUSE,
    REJECTION_OPS_TARGET_WAREHOUSE,
)


class TestInspectionRejectionSE(FrappeTestCase):
    def _p(self, **o):
        p = {
            "lot_no": "26F03Z01",
            "product_ref_no": "T4012",
            "total_rejected_qty": 7,
            "total_rejected_qty_kg": 0.045,
        }
        p.update(o)
        return p

    # ---- Line / Patrol: DRAFT rejection SE, no batch -----------------------
    def test_line_draft_shape(self):
        p = _normalise_line_inspection_payload(self._p())
        self.assertEqual(p["has_line_rejection"], 1)
        rows = p["line_rejection_se"]["items"]
        self.assertEqual(len(rows), 1)
        row = rows[0]
        self.assertEqual(row["item_code"], "T4012")
        # Decision B: source = the moulding FG warehouse (where the FG actually is)
        self.assertEqual(row["s_warehouse"], MOULDING_OPS_FG_WAREHOUSE)
        self.assertEqual(row["t_warehouse"], REJECTION_OPS_TARGET_WAREHOUSE)
        self.assertEqual(row["uom"], "Kg")
        self.assertEqual(float(row["qty"]), 0.045)
        # DRAFT carries NO batch — T<lot> doesn't exist until moulding
        self.assertNotIn("batch_no", row)

    def test_patrol_draft_shape(self):
        p = _normalise_patrol_inspection_payload(self._p(total_rejected_qty_kg=0.026))
        self.assertEqual(p["has_patrol_rejection"], 1)
        self.assertEqual(float(p["patrol_rejection_se"]["items"][0]["qty"]), 0.026)
        self.assertNotIn("batch_no", p["patrol_rejection_se"]["items"][0])

    def test_no_rejection_no_se(self):
        p = _normalise_line_inspection_payload(self._p(total_rejected_qty_kg=0))
        self.assertEqual(p["has_line_rejection"], 0)
        self.assertEqual(p["line_rejection_se"]["items"], [])

    # ---- Lot: own rejection batched to T<lot>, drafts decoupled ------------
    def test_lot_own_rejection_batched(self):
        p = _normalise_lot_inspection_payload(self._p(total_rejected_qty_kg=0.10))
        self.assertEqual(p["has_lot_rejection"], 1)
        row = p["lot_rejection_se"]["items"][0]
        self.assertEqual(row["s_warehouse"], MOULDING_OPS_FG_WAREHOUSE)
        self.assertEqual(row["t_warehouse"], REJECTION_OPS_TARGET_WAREHOUSE)
        # The Lot's own SE batches to T<lot> (the moulded FG batch, which exists now)
        self.assertEqual(row["batch_no"], "T26F03Z01")
        self.assertEqual(float(row["qty"]), 0.10)

    def test_lot_no_drafts_when_none_recorded(self):
        # No Line/Patrol Console SPP QC Inspection records in the test DB ->
        # nothing to submit (decoupled from the legacy leg, queries own records).
        p = _normalise_lot_inspection_payload(self._p())
        self.assertEqual(p["has_line_draft"], 0)
        self.assertEqual(p["has_patrol_draft"], 0)
        self.assertEqual(p["line_rejection_update"], {})

    def test_lot_source_is_not_legacy_unit2(self):
        # Regression: the old code sourced from "Unit-2 Store - SPP" so the SE
        # could never find T<lot> (which lives in F1-Moulded). Must be F1-Moulded.
        p = _normalise_lot_inspection_payload(self._p(total_rejected_qty_kg=0.10))
        self.assertNotEqual(
            p["lot_rejection_se"]["items"][0]["s_warehouse"], "Unit-2 Store - SPP")
