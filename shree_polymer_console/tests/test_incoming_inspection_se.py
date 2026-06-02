"""Incoming Inspection rejection SE — the deflashed FG (P-item, batch P<lot>).

Incoming Inspection (Inspection Entry type, 28k+ legacy records) inspects the
deflashed product received back from the vendor. Rejected pieces move Unit-2
Store -> rejection, counted in Nos, batched to P<lot>. Grounded in legacy
INSP-128261 (P5053, batch P26D06U03, 10 Nos rejected -> RII-2026-03788).
"""

import frappe
from frappe.tests.utils import FrappeTestCase

from shree_polymer_console.shree_polymer_console.api import (
    build_transaction_payload,
    _normalise_incoming_inspection_payload,
)


def _se_step(tx):
    return next((s for s in tx.get("sequence", [])
                 if s.get("step_id") == "ops_rejection_stock_entry"), None)


class TestIncomingInspectionSE(FrappeTestCase):
    def _payload(self, **over):
        p = {
            "metadata": {"process_code": "INCOMING_INSPECTION"},
            "reference_id": "II-TEST",
            "config": {"company": "Shree Polymer Products"},
            "inspection_type": "Incoming Inspection",
            "lot_no": "26D06U03",
            "product_ref_no": "P5053",
            "total_rejected_qty": 10,
            "status": "Accepted",
        }
        p.update(over)
        return p

    def test_builds_rejection_se_on_p_batch_in_nos(self):
        p = _normalise_incoming_inspection_payload(self._payload())
        items = p["incoming_rejection_se"]["items"]
        self.assertEqual(len(items), 1)
        row = items[0]
        self.assertEqual(row["item_code"], "P5053")
        self.assertEqual(row["batch_no"], "P26D06U03")          # P<lot>, not T<lot>
        self.assertEqual(row["s_warehouse"], "Unit-2 Store - SPP")
        self.assertEqual(row["t_warehouse"], "F1 - Rejection - SPP")
        self.assertEqual(row["uom"], "Nos")                     # pieces, not kg
        self.assertEqual(float(row["qty"]), 10.0)
        self.assertEqual(p["has_incoming_rejection"], 1)

    def test_no_rejection_omits_se(self):
        p = _normalise_incoming_inspection_payload(self._payload(total_rejected_qty=0))
        self.assertEqual(len(p["incoming_rejection_se"]["items"]), 0)
        self.assertEqual(p["has_incoming_rejection"], 0)

    def test_full_build_resolves_rejection_step(self):
        if not frappe.db.exists("Console Process Template", "INCOMING_INSPECTION"):
            self.skipTest("INCOMING_INSPECTION template not seeded on this site")
        tx = build_transaction_payload(self._payload(), target_system="Ops")
        step = _se_step(tx)
        self.assertIsNotNone(step, "Incoming Inspection must emit the rejection SE")
        items = step["params"]["items"]
        self.assertEqual(items[0]["item_code"], "P5053")
        self.assertEqual(items[0]["batch_no"], "P26D06U03")
