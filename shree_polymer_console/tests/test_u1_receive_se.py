"""U1 Receive — completes the transit (Unit-1 Transit Store -> Unit-1 Store)."""

import frappe
from frappe.tests.utils import FrappeTestCase

from shree_polymer_console.shree_polymer_console.api import (
    build_transaction_payload,
    _normalise_u1_receive_payload,
)


class TestU1ReceiveSE(FrappeTestCase):
    def _p(self, **o):
        p = {"metadata": {"process_code": "U1_RECEIVE"},
             "reference_id": "U1R-TEST",
             "config": {"company": "Shree Polymer Products"},
             "item_code": "P5053", "batch_no": "P26D06U03", "qty_nos": 100}
        p.update(o)
        return p

    def test_completion_transfer_transit_to_unit1(self):
        p = _normalise_u1_receive_payload(self._p())
        se = p["u1_receive_se"]
        self.assertEqual(se["transit_warehouse"], "Unit-1 Transit Store - SPP")
        self.assertEqual(se["destination_warehouse"], "Unit-1 Store - SPP")
        row = se["items"][0]
        self.assertEqual(row["s_warehouse"], "Unit-1 Transit Store - SPP")
        self.assertEqual(row["t_warehouse"], "Unit-1 Store - SPP")
        self.assertEqual(row["uom"], "Nos")
        self.assertEqual(row["batch_no"], "P26D06U03")
        self.assertEqual(float(row["qty"]), 100.0)
        self.assertEqual(p["has_u1_receive"], 1)

    def test_outgoing_stock_entry_linked_when_known(self):
        p = _normalise_u1_receive_payload(self._p(outgoing_stock_entry="MAT-STE-2026-00001"))
        self.assertEqual(p["u1_receive_se"]["outgoing_stock_entry"], "MAT-STE-2026-00001")

    def test_location_aware_destination(self):
        p = _normalise_u1_receive_payload(self._p(destination_warehouse="Unit-2 Store - SPP"))
        self.assertEqual(p["u1_receive_se"]["destination_warehouse"], "Unit-2 Store - SPP")

    def test_full_build_resolves_ops_step(self):
        if not frappe.db.exists("Console Process Template", "U1_RECEIVE"):
            self.skipTest("U1_RECEIVE template not seeded on this site")
        tx = build_transaction_payload(self._p(), target_system="Ops")
        step = next((s for s in tx.get("sequence", [])
                     if s.get("step_id") == "ops_stock_entry"), None)
        self.assertIsNotNone(step, "U1 Receive must emit the completion SE")
        self.assertEqual(step["params"]["from_warehouse"], "Unit-1 Transit Store - SPP")
        self.assertEqual(step["params"]["to_warehouse"], "Unit-1 Store - SPP")
