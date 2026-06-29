# -*- coding: utf-8 -*-
# Copyright (c) 2026, Shree Polymer Products and contributors
# For license information, please see license.txt
"""Regression tests for the SPP Material Receipt FG second-lookup.

Received (never work-planned) moulded FG must be accepted by the moulding-side
guards ONLY via the explicit second lookup + operator confirmation, while normal
work-planned lots and arbitrary non-MR scans are unaffected.
"""

import frappe
from frappe.tests.utils import FrappeTestCase

from shree_polymer_console.shree_polymer_console.api import (
    validate_lot_number,
    _resolve_mr_fg_context,
)

LOT = "ZZMRTEST01"
BATCH = "T" + LOT          # FG is batched T<lot> at moulding
ITEM = "ZZ-MR-TEST-ITEM"
MOULD = "ZZ-MR-TEST-MOULD"


WH = "MR-Test-WH"


def _cleanup():
    """Self-clean test artifacts (PMD has a unique mould_ref guard, so leftovers
    from a prior run would collide). Idempotent."""
    for nm in frappe.get_all("Console Stock Cache",
                             filters={"batch_no": ["in", [BATCH, "TZZNONMR01"]]}, pluck="name"):
        frappe.delete_doc("Console Stock Cache", nm, force=True, ignore_permissions=True)
    for nm in frappe.get_all("Console SPP Material Receipt Item",
                             filters={"item_code": ["in", [ITEM]]}, pluck="parent"):
        if frappe.db.exists("Console SPP Material Receipt", nm):
            frappe.delete_doc("Console SPP Material Receipt", nm, force=True, ignore_permissions=True)
    for nm in frappe.get_all("Console Product Mould Definition",
                             filters={"mould_ref": MOULD}, pluck="name"):
        frappe.delete_doc("Console Product Mould Definition", nm, force=True, ignore_permissions=True)
    frappe.db.commit()


class TestMrFgSecondLookup(FrappeTestCase):
    def setUp(self):
        _cleanup()
        self.pmd = frappe.get_doc({
            "doctype": "Console Product Mould Definition",
            "mould_ref": MOULD, "is_active": 1,
        }).insert(ignore_permissions=True, ignore_mandatory=True)

        self.mr = frappe.get_doc({
            "doctype": "Console SPP Material Receipt",
            "items": [{
                "item_code": ITEM, "batch_no": BATCH, "spp_batch_no": LOT,
                "product_mould_definition": str(self.pmd.name),
                "one_no_qty_equal_kgs": 0.25, "qty": 5, "warehouse": WH,
            }],
        }).insert(ignore_permissions=True, ignore_mandatory=True)

        frappe.get_doc({
            "doctype": "Console Stock Cache",
            "item_code": ITEM, "warehouse": WH, "batch_no": BATCH,
            "spp_batch_no": LOT, "mix_barcode": LOT,
            "available_qty": 5, "actual_qty": 5,
        }).insert(ignore_permissions=True, ignore_mandatory=True)
        frappe.db.commit()

    def tearDown(self):
        _cleanup()

    def test_resolver_finds_mr_origin_fg(self):
        ctx = _resolve_mr_fg_context(LOT)
        self.assertTrue(ctx, "resolver should find the MR FG")
        self.assertTrue(ctx["is_mr_origin"])
        self.assertEqual(ctx["item"], ITEM)
        self.assertEqual(ctx["mould"], MOULD)
        self.assertEqual(ctx["one_no_qty_equal_kgs"], 0.25)

    def test_needs_confirmation_without_accept(self):
        r = validate_lot_number(LOT)
        self.assertFalse(r["ok"])
        self.assertEqual(r["status"], "NeedsConfirmation")
        self.assertTrue(r["is_mr_stock"])
        self.assertIn("Material Receipt", r["message"])

    def test_success_on_accept(self):
        r = validate_lot_number(LOT, accept_mr=True)
        self.assertTrue(r["ok"])
        self.assertTrue(r["is_mr_origin"])
        self.assertEqual(r["item_code"], ITEM)
        self.assertEqual(r["mould"], MOULD)
        self.assertIsNone(r["job_card"])  # received FG has no Ops Job Card

    def test_accept_mr_string_is_coerced(self):
        # The dash sends accept_mr as a string over the REST boundary.
        self.assertTrue(validate_lot_number(LOT, accept_mr="true")["ok"])
        self.assertEqual(validate_lot_number(LOT, accept_mr="false")["status"], "NeedsConfirmation")

    def test_non_mr_lot_keeps_strict_error(self):
        r = validate_lot_number("NO_SUCH_LOT_ABC")
        self.assertFalse(r["ok"])
        self.assertEqual(r["status"], "Failed")
        self.assertIn("not found in Console Work Planning", r["error"])

    def test_arbitrary_stock_without_mr_is_rejected(self):
        # Stock present in the cache but with NO Material Receipt origin must not
        # be accepted — the MR-origin gate is the safety boundary.
        frappe.get_doc({
            "doctype": "Console Stock Cache",
            "item_code": "ZZ-NONMR-ITEM", "warehouse": WH,
            "batch_no": "TZZNONMR01", "spp_batch_no": "ZZNONMR01",
            "mix_barcode": "ZZNONMR01", "available_qty": 9, "actual_qty": 9,
        }).insert(ignore_permissions=True, ignore_mandatory=True)
        self.assertIsNone(_resolve_mr_fg_context("ZZNONMR01"))
        self.assertEqual(validate_lot_number("ZZNONMR01", accept_mr=True)["status"], "Failed")
