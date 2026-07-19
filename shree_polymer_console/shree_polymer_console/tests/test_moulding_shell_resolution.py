# -*- coding: utf-8 -*-
# Copyright (c) 2026, Shree Polymer Products and contributors
# For license information, please see license.txt
"""Regression tests — Moulding Production shell resolution.

_resolve_pmd_shell used to look for the shell item ONLY on the PMD's
Production Items child table (item_group='Shell'). Live PMDs store it on
Insert Specification instead — confirmed on mould MLD-7006-F (item T7006):
production_items = [C_7025 / Compound] only, insert_specifications =
[MSAC7006 / Shell / weight=15.18]. The old lookup silently found nothing,
so shell_item came back None, _moulding_shell bailed out early, and every
shelled mould was treated as shell-less: the compound requirement was
inflated by the shell's own mass ("Insufficient compound stock" errors)
and no shell consume row was ever appended to the Stock Entry.

test_shell_math_matches_worksheet_example uses a real operator worksheet
(MLDPE-27507) as an independent numeric check: shell_weight=27.15 gms,
lifts=57, cavities=16 -> shell_qty_kgs=24.761, and
weight_without_shell = total_output_weight(49.315) - shell_qty_kgs = 24.554,
matching the worksheet's "Net Compound Required" exactly.

Run via:
  bench --site sppconsole-staging.local run-tests \
    --module shree_polymer_console.shree_polymer_console.tests.test_moulding_shell_resolution
"""

import frappe
from frappe.tests.utils import FrappeTestCase
from frappe.utils import flt

from shree_polymer_console.shree_polymer_console.api import (
    _resolve_pmd_shell,
    _moulding_shell,
    MOULDING_OPS_SHELL_WAREHOUSE,
)

MOULD_INSERT_SPEC = "ZZ-SHELL-TEST-MOULD-IS"   # shell on Insert Specification (real shape)
MOULD_PROD_ITEM = "ZZ-SHELL-TEST-MOULD-PI"     # shell on Production Items (fallback shape)
MOULD_NO_SHELL = "ZZ-SHELL-TEST-MOULD-NONE"    # no shell at all
SHELL_ITEM = "ZZ-SHELL-TEST-ITEM"
COMPOUND_ITEM = "ZZ-SHELL-TEST-COMPOUND"
SHELL_BATCH = "ZZ-SHELL-TEST-BATCH-1"


def _cleanup():
    for mould_ref in [MOULD_INSERT_SPEC, MOULD_PROD_ITEM, MOULD_NO_SHELL]:
        for nm in frappe.get_all("Console Product Mould Definition",
                                 filters={"mould_ref": mould_ref}, pluck="name"):
            frappe.delete_doc("Console Product Mould Definition", nm, force=True, ignore_permissions=True)
    for nm in frappe.get_all("Console Stock Cache",
                             filters={"item_code": SHELL_ITEM}, pluck="name"):
        frappe.delete_doc("Console Stock Cache", nm, force=True, ignore_permissions=True)
    frappe.db.commit()


class TestMouldingShellResolution(FrappeTestCase):
    def setUp(self):
        _cleanup()

        # Real shape: shell only on Insert Specification (matches live MLD-7006-F/T7006).
        self.pmd_insert_spec = frappe.get_doc({
            "doctype": "Console Product Mould Definition",
            "mould_ref": MOULD_INSERT_SPEC, "mould_item_name": MOULD_INSERT_SPEC, "is_active": 1,
            "production_items": [{"item": COMPOUND_ITEM, "item_group": "Compound"}],
            "insert_specifications": [{"item_code": SHELL_ITEM, "item_group": "Shell", "weight": 27.15}],
        }).insert(ignore_permissions=True, ignore_mandatory=True)

        # Legacy-shape fallback: shell on Production Items, weight on Insert Spec by item_code.
        self.pmd_prod_item = frappe.get_doc({
            "doctype": "Console Product Mould Definition",
            "mould_ref": MOULD_PROD_ITEM, "mould_item_name": MOULD_PROD_ITEM, "is_active": 1,
            "production_items": [
                {"item": COMPOUND_ITEM, "item_group": "Compound"},
                {"item": SHELL_ITEM, "item_group": "Shell"},
            ],
            "insert_specifications": [{"item_code": SHELL_ITEM, "item_group": "Shell", "weight": 15.18}],
        }).insert(ignore_permissions=True, ignore_mandatory=True)

        # No shell at all.
        self.pmd_no_shell = frappe.get_doc({
            "doctype": "Console Product Mould Definition",
            "mould_ref": MOULD_NO_SHELL, "mould_item_name": MOULD_NO_SHELL, "is_active": 1,
            "production_items": [{"item": COMPOUND_ITEM, "item_group": "Compound"}],
        }).insert(ignore_permissions=True, ignore_mandatory=True)

        # Stock for the worksheet's shell requirement (912 Nos).
        frappe.get_doc({
            "doctype": "Console Stock Cache",
            "item_code": SHELL_ITEM, "warehouse": MOULDING_OPS_SHELL_WAREHOUSE,
            "batch_no": SHELL_BATCH, "actual_qty": 1000, "available_qty": 1000,
        }).insert(ignore_permissions=True, ignore_mandatory=True)

        frappe.db.commit()

    def tearDown(self):
        _cleanup()

    def test_finds_shell_on_insert_specification(self):
        pmd_name, shell_item, shell_weight_gms = _resolve_pmd_shell(MOULD_INSERT_SPEC)
        self.assertEqual(pmd_name, self.pmd_insert_spec.name)
        self.assertEqual(shell_item, SHELL_ITEM)
        self.assertEqual(flt(shell_weight_gms, 2), 27.15)

    def test_falls_back_to_production_items(self):
        pmd_name, shell_item, shell_weight_gms = _resolve_pmd_shell(MOULD_PROD_ITEM)
        self.assertEqual(pmd_name, self.pmd_prod_item.name)
        self.assertEqual(shell_item, SHELL_ITEM)
        self.assertEqual(flt(shell_weight_gms, 2), 15.18)

    def test_no_shell_returns_none(self):
        pmd_name, shell_item, shell_weight_gms = _resolve_pmd_shell(MOULD_NO_SHELL)
        self.assertEqual(pmd_name, self.pmd_no_shell.name)
        self.assertIsNone(shell_item)
        self.assertEqual(shell_weight_gms, 0.0)

    def test_shell_math_matches_worksheet_example(self):
        """MLDPE-27507 worksheet: shell_weight=27.15g, lifts=57, cavities=16."""
        shell = _moulding_shell(
            bom_no=None, mould_ref=MOULD_INSERT_SPEC, production_item=COMPOUND_ITEM,
            lifts=57, cavities=16,
        )
        self.assertIsNotNone(shell)
        self.assertEqual(shell["shell_item"], SHELL_ITEM)
        self.assertEqual(shell["shell_qty_nos"], 912)          # 57 x 16
        self.assertEqual(flt(shell["shell_qty_kgs"], 3), 24.761)  # 27.15/1000 x 912

        # weight_without_shell = total_output_weight - shell_qty_kgs, matching the
        # worksheet's "Net Compound Required" (49.315 - 24.761 = 24.554) exactly.
        observed_weight = 48.94
        total_rejection = 0.375  # Line 0.268 + Patrol 0.107, already folded together
        total_output_weight = flt(observed_weight + total_rejection, 3)
        self.assertEqual(total_output_weight, 49.315)
        net_compound_required = flt(total_output_weight - shell["shell_qty_kgs"], 3)
        self.assertEqual(net_compound_required, 24.554)
