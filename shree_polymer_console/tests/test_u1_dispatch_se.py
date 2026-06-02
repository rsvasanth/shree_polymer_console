"""U1 Dispatch — native in-transit Material Transfer (Unit-2 Store -> Unit-1
Transit Store, add_to_transit=1). Legacy Despatch To U1 Entry.create_stock_entry.
"""

import frappe
from frappe.tests.utils import FrappeTestCase

from shree_polymer_console.shree_polymer_console.api import (
    build_transaction_payload,
    _normalise_u1_dispatch_payload,
)


class TestU1DispatchSE(FrappeTestCase):
    def _p(self, **o):
        p = {"metadata": {"process_code": "U1_DISPATCH"},
             "reference_id": "U1D-TEST",
             "config": {"company": "Shree Polymer Products"},
             "item_code": "P5053", "batch_no": "P26D06U03", "spp_batch_no": "26D06U03",
             "lot_no": "26D06U03", "qty_nos": 100, "vehicle_no": "TN-01-AB-1234"}
        p.update(o)
        return p

    def test_in_transit_transfer_to_unit1_transit(self):
        p = _normalise_u1_dispatch_payload(self._p())
        se = p["u1_dispatch_se"]
        self.assertEqual(se["add_to_transit"], 1)
        self.assertEqual(se["source_warehouse"], "Unit-2 Store - SPP")
        self.assertEqual(se["transit_warehouse"], "Unit-1 Transit Store - SPP")
        self.assertEqual(se["vehicle_no"], "TN-01-AB-1234")
        self.assertEqual(len(se["items"]), 1)
        row = se["items"][0]
        self.assertEqual(row["item_code"], "P5053")
        self.assertEqual(row["s_warehouse"], "Unit-2 Store - SPP")
        self.assertEqual(row["t_warehouse"], "Unit-1 Transit Store - SPP")
        self.assertEqual(row["uom"], "Nos")
        self.assertEqual(row["batch_no"], "P26D06U03")
        self.assertEqual(float(row["qty"]), 100.0)
        self.assertEqual(p["has_u1_dispatch"], 1)

    def test_location_aware_source(self):
        # A real Ops warehouse on the payload overrides the default source.
        p = _normalise_u1_dispatch_payload(self._p(source_warehouse="Unit-1 Store - SPP"))
        self.assertEqual(p["u1_dispatch_se"]["items"][0]["s_warehouse"], "Unit-1 Store - SPP")

    def test_legacy_warehouse_ignored(self):
        # Legacy '... INDIA' names fall back to the Ops default.
        p = _normalise_u1_dispatch_payload(self._p(source_warehouse="U2-Store - SPP INDIA"))
        self.assertEqual(p["u1_dispatch_se"]["items"][0]["s_warehouse"], "Unit-2 Store - SPP")

    def test_manifest_list(self):
        p = _normalise_u1_dispatch_payload(self._p(items=[
            {"item_code": "P5053", "qty": 50, "batch_no": "P26D06U03"},
            {"item_code": "P5054", "qty": 30, "batch_no": "P26D06U04"},
        ]))
        self.assertEqual(len(p["u1_dispatch_se"]["items"]), 2)

    def test_warehouse_is_template_driven(self):
        # Prove the source/transit come from the template warehouses[], not a
        # hardcoded constant: repoint the template rows and the normaliser follows.
        if not frappe.db.exists("Console Process Template", "U1_DISPATCH"):
            self.skipTest("U1_DISPATCH template not seeded on this site")
        tmpl = frappe.get_doc("Console Process Template", "U1_DISPATCH")
        src = next((w for w in tmpl.warehouses if w.purpose == "Source"), None)
        tgt = next((w for w in tmpl.warehouses if w.purpose == "Target"), None)
        self.assertIsNotNone(src)
        self.assertIsNotNone(tgt)
        src.db_set("ops_warehouse", "Unit-1 Store - SPP")
        tgt.db_set("ops_warehouse", "F2 - Transit - SPP")
        # no payload source -> must fall to the template values
        p = _normalise_u1_dispatch_payload(self._p())
        self.assertEqual(p["u1_dispatch_se"]["source_warehouse"], "Unit-1 Store - SPP")
        self.assertEqual(p["u1_dispatch_se"]["transit_warehouse"], "F2 - Transit - SPP")

    def test_full_build_resolves_ops_step(self):
        if not frappe.db.exists("Console Process Template", "U1_DISPATCH"):
            self.skipTest("U1_DISPATCH template not seeded on this site")
        tx = build_transaction_payload(self._p(), target_system="Ops")
        step = next((s for s in tx.get("sequence", [])
                     if s.get("step_id") == "ops_stock_entry"), None)
        self.assertIsNotNone(step, "U1 Dispatch must emit the in-transit SE")
        self.assertEqual(step["params"].get("add_to_transit"), 1)
        self.assertEqual(step["params"]["to_warehouse"], "Unit-1 Transit Store - SPP")
        self.assertEqual(step["params"]["items"][0]["item_code"], "P5053")
