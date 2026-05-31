"""Phase 2b — structural test for the Ops Moulding Manufacture Stock Entry.

Verifies build_transaction_payload assembles a real bin-by-bin Manufacture
Stock Entry from batch_details (one compound consume row per batch from the
single source warehouse + the moulded FG produce row), stages the balance-bin
carry-forward, and omits the SE at zero produced qty. (Actual Ops posting is
tuned with live stock.)
"""

import json

import frappe
from frappe.tests.utils import FrappeTestCase

from shree_polymer_console.shree_polymer_console.api import build_transaction_payload

_BATCH_DETAILS = [
    {"bin": "BLB -00092", "compound": "C_4910", "spp_batch_number": "26C18X23-1",
     "batch_no__": "C_4910/26/05/16/001", "qty": 4.335, "consumed__qty": 4.172,
     "balance__qty": 0.163, "is__consumed": 1},
    {"bin": "BLB -00003", "compound": "C_4910", "spp_batch_number": "26C18X23-1",
     "batch_no__": "C_4910/26/05/16/001", "qty": 4.79, "consumed__qty": 3.803,
     "balance__qty": 0.84, "is__consumed": 1, "is_balance_bin": 1},
]


def _mpe_payload(weight, with_bins=True):
    return {
        "metadata": {"process_code": "MOULDING_PRODUCTION_ENTRY"},
        "reference_id": "MPE-TEST",
        "scan_lot_number": "MPE-TEST-LOT",
        "production_item": "T5071",
        "compound": "C_4910",
        "weight": weight,
        "batch_details": json.dumps(_BATCH_DETAILS) if with_bins else "[]",
    }


class TestMouldingManufactureSE(FrappeTestCase):
    def setUp(self):
        if not frappe.db.exists("Console Process Template", "MOULDING_PRODUCTION_ENTRY"):
            self.skipTest("MOULDING_PRODUCTION_ENTRY template not seeded on this site")

    def _se_step(self, tx):
        return next((s for s in tx.get("sequence", [])
                     if s.get("step_id") == "ops_moulding_stock_entry"), None)

    def test_bin_consumption_and_fg_rows(self):
        tx = build_transaction_payload(_mpe_payload(12.568), target_system="Ops")
        step = self._se_step(tx)
        self.assertIsNotNone(step, "Manufacture SE step missing")
        p = step["params"]
        self.assertEqual(p.get("stock_entry_type"), "Manufacture")
        self.assertTrue(p.get("__submit"))
        items = p.get("items")
        self.assertEqual(len(items), 2)  # 1 aggregated consume + 1 FG

        consume = next(i for i in items if not i.get("is_finished_item"))
        self.assertEqual(consume["item_code"], "C_4910")
        self.assertEqual(consume["s_warehouse"], "Sheeting - SPP")
        self.assertEqual(consume["batch_no"], "C_4910/26/05/16/001")
        self.assertEqual(round(float(consume["qty"]), 3), 7.975)  # 4.172 + 3.803

        fg = next(i for i in items if i.get("is_finished_item"))
        self.assertEqual(fg["item_code"], "T5071")
        self.assertEqual(fg["t_warehouse"], "F1 - Moulded - SPP")
        self.assertEqual(float(fg["qty"]), 12.568)

    def test_balance_updates_staged(self):
        tx = build_transaction_payload(_mpe_payload(12.568), target_system="Ops")
        updates = tx["context"].get("bin_balance_updates")
        self.assertEqual(len(updates), 2)
        by_bin = {u["bin"]: u["balance_qty"] for u in updates}
        self.assertEqual(by_bin["BLB -00092"], 0.163)
        self.assertEqual(by_bin["BLB -00003"], 0.84)

    def test_zero_qty_omits_se(self):
        tx = build_transaction_payload(_mpe_payload(0), target_system="Ops")
        self.assertIsNone(self._se_step(tx), "SE must not be built when produced qty is zero")

    def test_balance_carry_forward_updates_item_bin_mapping(self):
        from shree_polymer_console.shree_polymer_console.api import _apply_moulding_bin_balances
        frappe.db.delete("Console Item Bin Mapping", {"blanking__bin": "BLB-BALTEST"})
        ibm = frappe.get_doc({
            "doctype": "Console Item Bin Mapping", "blanking__bin": "BLB-BALTEST",
            "spp_batch_number": "BT-1", "compound": "C_X", "mat": "T_X",
            "qty": 4.0, "is_retired": 0,
        })
        ibm.insert(ignore_permissions=True, ignore_links=True)

        # Partial consumption -> balance kept on the mapping.
        _apply_moulding_bin_balances(
            {"bin_balance_updates": [{"bin": "BLB-BALTEST", "spp_batch_number": "BT-1",
                                      "balance_qty": 0.84}]}, "REF")
        self.assertEqual(frappe.db.get_value("Console Item Bin Mapping", ibm.name, "qty"), 0.84)
        self.assertEqual(frappe.db.get_value("Console Item Bin Mapping", ibm.name, "is_retired"), 0)

        # Fully consumed -> retired.
        _apply_moulding_bin_balances(
            {"bin_balance_updates": [{"bin": "BLB-BALTEST", "spp_batch_number": "BT-1",
                                      "balance_qty": 0}]}, "REF")
        self.assertEqual(frappe.db.get_value("Console Item Bin Mapping", ibm.name, "is_retired"), 1)
        frappe.db.delete("Console Item Bin Mapping", {"name": ibm.name})
