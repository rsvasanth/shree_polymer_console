"""Packing — Repack combining finished lots into one packed carton FG with a
carton barcode label. Legacy Packing.make_repack_entry.
"""

import frappe
from frappe.tests.utils import FrappeTestCase

from shree_polymer_console.shree_polymer_console.api import (
    build_transaction_payload,
    _normalise_packing_payload,
)


class TestPackingSE(FrappeTestCase):
    def _p(self, **o):
        p = {"metadata": {"process_code": "PACKING"},
             "reference_id": "PK-TEST",
             "config": {"company": "Shree Polymer Products"},
             "warehouse": "Unit-1 Store - SPP",
             "packed_item": "CUST-OIL-SEAL-01",
             "barcode_text": "260602-0001",
             "items": [
                 {"item_code": "P5053", "qty": 60, "batch_no": "P26D06U03"},
                 {"item_code": "P5053", "qty": 40, "batch_no": "P26D06U04"},
             ]}
        p.update(o)
        return p

    def test_repack_consumes_components_produces_packed_fg(self):
        p = _normalise_packing_payload(self._p())
        items = p["packing_se"]["items"]
        # two consume rows + one produced packed FG
        self.assertEqual(len(items), 3)
        consume = items[:2]
        produced = items[2]
        for c in consume:
            self.assertEqual(c["item_code"], "P5053")
            self.assertEqual(c["s_warehouse"], "Unit-1 Store - SPP")
            self.assertIsNone(c["t_warehouse"])
            self.assertEqual(c["is_finished_item"], 0)
            self.assertEqual(c["uom"], "Nos")
        self.assertEqual(produced["item_code"], "CUST-OIL-SEAL-01")
        self.assertEqual(produced["t_warehouse"], "Unit-1 Store - SPP")
        self.assertEqual(produced["is_finished_item"], 1)
        self.assertEqual(float(produced["qty"]), 100.0)
        self.assertEqual(produced["batch_no"], "260602-0001")
        self.assertEqual(produced["mix_barcode"], "260602-0001")
        self.assertEqual(p["packed_batch"], "260602-0001")
        self.assertEqual(p["has_packing"], 1)

    def test_no_components_no_packing(self):
        p = _normalise_packing_payload(self._p(items=[]))
        self.assertEqual(len(p["packing_se"]["items"]), 0)
        self.assertEqual(p["has_packing"], 0)

    def test_total_qty_override(self):
        p = _normalise_packing_payload(self._p(total_qty_nos=95))
        produced = p["packing_se"]["items"][2]
        self.assertEqual(float(produced["qty"]), 95.0)

    def test_full_build_resolves_repack_step(self):
        if not frappe.db.exists("Console Process Template", "PACKING"):
            self.skipTest("PACKING template not seeded on this site")
        tx = build_transaction_payload(self._p(), target_system="Ops")
        step = next((s for s in tx.get("sequence", [])
                     if s.get("step_id") == "box_repack"), None)
        self.assertIsNotNone(step, "Packing must emit the Repack SE")
        self.assertEqual(step["params"]["stock_entry_type"], "Repack")
        self.assertEqual(step["params"]["items"][-1]["item_code"], "CUST-OIL-SEAL-01")
