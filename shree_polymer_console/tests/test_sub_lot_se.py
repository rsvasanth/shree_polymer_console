import frappe
from frappe.tests.utils import FrappeTestCase
from shree_polymer_console.shree_polymer_console.api import _normalise_sub_lot_payload


class TestSubLotSE(FrappeTestCase):
    def _p(self, **o):
        p = {"metadata": {"process_code": "SUB_LOT_PROCESS"},
             "item_code": "P3403", "batch_no": "P26B25Y12", "barcode": "P26B25Y12-1",
             "warehouse": "Unit-2 Store - SPP", "sublot_qty": 3074}
        p.update(o); return p

    def test_repack_split(self):
        p = _normalise_sub_lot_payload(self._p())
        items = p["sub_lot_se"]["items"]
        self.assertEqual(len(items), 2)
        consume, produce = items[0], items[1]
        self.assertEqual(consume["batch_no"], "P26B25Y12")
        self.assertEqual(consume["s_warehouse"], "Unit-2 Store - SPP")
        self.assertEqual(produce["batch_no"], "P26B25Y12-1")
        self.assertEqual(produce["t_warehouse"], "Unit-2 Store - SPP")
        self.assertEqual(produce["is_finished_item"], 1)
        self.assertEqual(float(consume["qty"]), 3074.0)
        self.assertEqual(p["has_sub_lot"], 1)

    def test_legacy_warehouse_mapped(self):
        p = _normalise_sub_lot_payload(self._p(warehouse="U2-Store - SPP INDIA"))
        self.assertEqual(p["sub_lot_se"]["items"][0]["s_warehouse"], "Unit-2 Store - SPP")

    def test_default_sub_batch(self):
        p = _normalise_sub_lot_payload(self._p(barcode=None))
        self.assertEqual(p["sub_lot_se"]["items"][1]["batch_no"], "P26B25Y12-1")
