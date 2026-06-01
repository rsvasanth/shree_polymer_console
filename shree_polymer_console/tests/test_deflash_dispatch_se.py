"""Deflash Dispatch — Ops Material Transfer tagged with the vendor dimension.

Legacy moved the moulded FG from U2-Store to a per-vendor warehouse (320 of
them). Ops keeps ONE warehouse (`Deflashing Vendors - SPP`) and tags the row
with the `to_deflashing_vendor` inventory dimension (the Supplier). Grounded in
real legacy despatch DDE-19599 (lot 26E15U03, item T5003, vendor DF039).
"""

import frappe
from frappe.tests.utils import FrappeTestCase

from shree_polymer_console.shree_polymer_console.api import (
    build_transaction_payload,
    _normalise_deflash_dispatch_payload,
)


def _se_step(tx):
    return next((s for s in tx.get("sequence", [])
                 if s.get("step_id") == "ops_stock_entry"), None)


class TestDeflashDispatchSE(FrappeTestCase):
    def _payload(self, **over):
        p = {
            "metadata": {"process_code": "DEFLASH_DISPATCH"},
            "reference_id": "DD-TEST",
            "config": {"company": "Shree Polymer Products"},
            "scan_deflashing_vendor": "DF039: SANTHANAKUMARI - SPP INDIA",
            "vendor_warehouse_id": "DF039: SANTHANAKUMARI - SPP INDIA",
            "lot_number": "26E15U03",
            "item": "T5003",
            "batch_no": "T26E15U03",
            "spp_batch_no": "26E15U03",
            "qty": 16.568,
        }
        p.update(over)
        return p

    def test_builds_single_transfer_row_tagged_to_vendor(self):
        p = _normalise_deflash_dispatch_payload(self._payload())
        se = p["deflash_dispatch_se"]
        self.assertEqual(len(se["items"]), 1)
        row = se["items"][0]
        self.assertEqual(row["item_code"], "T5003")
        self.assertEqual(row["s_warehouse"], "Unit-2 Store - SPP")
        self.assertEqual(row["t_warehouse"], "Deflashing Vendors - SPP")
        # the vendor is a dimension tag, NOT a per-vendor warehouse
        self.assertEqual(row["to_deflashing_vendor"], "DF039")
        self.assertEqual(row["batch_no"], "T26E15U03")
        self.assertEqual(float(row["qty"]), 16.568)
        self.assertEqual(p["has_dispatch_items"], 1)
        self.assertEqual(p["deflashing_vendor"], "DF039")

    def test_supplier_resolved_from_plain_code(self):
        p = _normalise_deflash_dispatch_payload(
            self._payload(scan_deflashing_vendor="DF422", vendor_warehouse_id="DF422"))
        self.assertEqual(p["deflash_dispatch_se"]["items"][0]["to_deflashing_vendor"], "DF422")

    def test_zero_qty_emits_no_row(self):
        p = _normalise_deflash_dispatch_payload(self._payload(qty=0))
        self.assertEqual(len(p["deflash_dispatch_se"]["items"]), 0)
        self.assertEqual(p["has_dispatch_items"], 0)

    def test_full_build_resolves_dimension_into_se_step(self):
        if not frappe.db.exists("Console Process Template", "DEFLASH_DISPATCH"):
            self.skipTest("DEFLASH_DISPATCH template not seeded on this site")
        tx = build_transaction_payload(self._payload(), target_system="Ops")
        step = _se_step(tx)
        self.assertIsNotNone(step, "Ops leg must emit the dispatch Stock Entry")
        items = step["params"]["items"]
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["t_warehouse"], "Deflashing Vendors - SPP")
        self.assertEqual(items[0]["to_deflashing_vendor"], "DF039")
