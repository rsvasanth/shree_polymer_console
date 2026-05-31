"""Phase 2b — structural test for the Ops Moulding Manufacture Stock Entry.

Verifies build_transaction_payload assembles a BOM-anchored Manufacture
Stock Entry (via _normalise_moulding_production_payload + the template
action), and omits it when there is no produced qty. Actual Ops posting
(BOM explosion, batch, warehouses) is tuned Ops-side.
"""

import frappe
from frappe.tests.utils import FrappeTestCase

from shree_polymer_console.shree_polymer_console.api import build_transaction_payload


def _mpe_payload(weight, line_rej=0.0):
    return {
        "metadata": {"process_code": "MOULDING_PRODUCTION_ENTRY"},
        "reference_id": "MPE-TEST",
        "scan_lot_number": "MPE-TEST-LOT",
        "bom": "MPE-TEST-BOM",
        "production_item": "MPE-TEST-ITEM",
        "weight": weight,
        "line_rejection_qty": line_rej,
        "operator": "X",
        "job_card": "X",
    }


class TestMouldingManufactureSE(FrappeTestCase):
    def setUp(self):
        if not frappe.db.exists("Console Process Template", "MOULDING_PRODUCTION_ENTRY"):
            self.skipTest("MOULDING_PRODUCTION_ENTRY template not seeded on this site")

    def _se_step(self, tx):
        return next((s for s in tx.get("sequence", [])
                     if s.get("step_id") == "ops_moulding_stock_entry"), None)

    def test_manufacture_se_built(self):
        tx = build_transaction_payload(_mpe_payload(12.5, 0.5), target_system="Ops")
        step = self._se_step(tx)
        self.assertIsNotNone(step, "Manufacture SE step missing from Ops sequence")
        p = step["params"]
        self.assertEqual(p.get("stock_entry_type"), "Manufacture")
        self.assertEqual(p.get("from_bom"), 1)
        self.assertEqual(p.get("bom_no"), "MPE-TEST-BOM")
        self.assertEqual(float(p.get("fg_completed_qty")), 13.0)  # weight + line rejection
        self.assertEqual(p.get("to_warehouse"), "F1 - Moulded - SPP")
        self.assertTrue(p.get("__submit"))

    def test_zero_qty_omits_se(self):
        tx = build_transaction_payload(_mpe_payload(0, 0), target_system="Ops")
        self.assertIsNone(self._se_step(tx), "SE must not be built when produced qty is zero")
