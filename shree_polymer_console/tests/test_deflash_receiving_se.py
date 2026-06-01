"""Deflash Receiving — Work-Order-style Manufacture SE on the vendor dimension.

Legacy Deflashing Receipt Entry consumes the dispatched moulded item back from
the vendor and produces the deflashed FG (P-item) + scrap. Ops consumes from the
single `Deflashing Vendors - SPP` warehouse filtered by the `deflashing_vendor`
(source) dimension. Grounded in real legacy receipt DRE-29051 (T5053 -> P5053,
product 1.1kg, scrap 0.1kg, 1000 Nos, vendor DF400).
"""

import frappe
from frappe.tests.utils import FrappeTestCase

from shree_polymer_console.shree_polymer_console.api import (
    build_transaction_payload,
    _normalise_deflash_receiving_payload,
)


class TestDeflashReceivingSE(FrappeTestCase):
    def _payload(self, **over):
        p = {
            "metadata": {"process_code": "DEFLASH_RECEIVING"},
            "reference_id": "DR-TEST",
            "config": {"company": "Shree Polymer Products"},
            "scan_deflashing_vendor": "DF400",
            "vendor_warehouse_id": "DF400",
            "lot_number": "26D06U03",
            "item": "T5053",
            "batch_no": "T26D06U03",
            "spp_batch_no": "26D06U03",
            "product_weight": 1.1,
            "scrap_weight": 0.1,
            "qty_received_nos": 1000,
        }
        p.update(over)
        return p

    def _rows(self, p):
        return {(r["item_code"], bool(r.get("is_finished_item")), bool(r.get("is_scrap_item"))): r
                for r in p["deflash_receipt_se"]["items"]}

    def test_builds_consume_produce_scrap(self):
        p = _normalise_deflash_receiving_payload(self._payload())
        items = p["deflash_receipt_se"]["items"]
        self.assertEqual(len(items), 3)

        consume = next(r for r in items if r["item_code"] == "T5053")
        self.assertEqual(consume["s_warehouse"], "Deflashing Vendors - SPP")
        self.assertEqual(consume["deflashing_vendor"], "DF400")   # source dimension
        self.assertEqual(consume["batch_no"], "T26D06U03")
        self.assertEqual(consume["is_finished_item"], 0)
        # gross consumed = product + scrap
        self.assertEqual(float(consume["qty"]), 1.2)

        produce = next(r for r in items if r["is_finished_item"])
        self.assertEqual(produce["item_code"], "P5053")          # T -> P
        self.assertEqual(produce["t_warehouse"], "Unit-2 Store - SPP")
        self.assertEqual(produce["batch_no"], "P26D06U03")       # P<lot>
        self.assertEqual(float(produce["qty"]), 1000.0)
        self.assertEqual(produce["uom"], "Nos")

        scrap = next(r for r in items if r.get("is_scrap_item"))
        self.assertEqual(scrap["item_code"], "SCRAP")
        self.assertEqual(scrap["t_warehouse"], "F1 - Scrap - SPP")
        self.assertEqual(float(scrap["qty"]), 0.1)

        self.assertEqual(p["produced_item"], "P5053")
        self.assertEqual(p["has_receipt_manufacture"], 1)

    def test_overloaded_qty_is_ignored_for_consume(self):
        # The receiving UI sends qty = received PIECES; the consume must stay
        # product+scrap kg, NOT the piece count (regression guard).
        p = _normalise_deflash_receiving_payload(self._payload(qty=1000))
        consume = next(r for r in p["deflash_receipt_se"]["items"] if r["item_code"] == "T5053")
        self.assertEqual(float(consume["qty"]), 1.2)

    def test_no_scrap_omits_scrap_row(self):
        p = _normalise_deflash_receiving_payload(self._payload(scrap_weight=0))
        self.assertFalse(any(r.get("is_scrap_item") for r in p["deflash_receipt_se"]["items"]))

    def test_full_build_resolves_manufacture_step(self):
        if not frappe.db.exists("Console Process Template", "DEFLASH_RECEIVING"):
            self.skipTest("DEFLASH_RECEIVING template not seeded on this site")
        tx = build_transaction_payload(self._payload(), target_system="Ops")
        step = next((s for s in tx.get("sequence", [])
                     if s.get("step_id") == "ops_stock_entry"), None)
        self.assertIsNotNone(step)
        self.assertEqual(step["params"]["stock_entry_type"], "Manufacture")
        items = step["params"]["items"]
        self.assertEqual(len(items), 3)
