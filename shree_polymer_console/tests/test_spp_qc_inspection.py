# -*- coding: utf-8 -*-
# Copyright (c) 2026, Shree Polymer Products and contributors
# For license information, please see license.txt
"""Tests for Console SPP QC Inspection (legacy-aligned defect-row schema).

Replaces the older script-style test_spp_qc_inspection.py and the
test_spp_qc_cancellation.py that referenced the pre-realign schema
(`parameter`/`reading_value`/`Console SPP QC Template`).

Coverage:
  - Template lookup priority (per-item override > stage default)
  - Strict block when no template found
  - Defect aggregation (parent total = sum of child rows)
  - Defect-label auto-fill from master
  - Strict block when defect_type not in template
  - Weight conversion for moulding inspections (Line/Patrol/Lot)
  - Bidirectional UoM (one_kg_equal_nos)
  - Rejection percentage auto-calc
  - Identity validation (invalid Employee, Item, Workstation)
  - Zero-defect inspection allowed (clean run)
  - process_code + reference_id auto-set
  - Basic cancellation flow (no Ops SE linked → smooth cancel)
"""

from __future__ import unicode_literals

import frappe
from frappe.tests.utils import FrappeTestCase
from frappe.utils import flt


TEST_EMP = "TEST-QC-INSPECTOR"
TEST_OP = "TEST-QC-OPERATOR"
TEST_ITEM = "TEST-QC-ITEM-001"
TEST_ITEM_WITH_OVERRIDE = "TEST-QC-ITEM-OVERRIDE"
TEST_MOULD = "TEST-QC-MOULD"
TEST_WORKSTATION = "TEST-QC-WS-001"


def _ensure_master(doctype, name, fields):
    if not frappe.db.exists(doctype, name):
        frappe.get_doc({"doctype": doctype, **fields}).insert(ignore_permissions=True)


class TestConsoleSPPQCInspection(FrappeTestCase):

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        # The pass-2 seeders MUST have run; assert + skip cleanly if not
        if not frappe.db.exists("Console SPP Defect Type", "FLOW"):
            raise RuntimeError(
                "Test prerequisite missing: seed_spp_defect_types patch hasn't run. "
                "Run `bench --site <site> migrate` first."
            )
        if not frappe.db.exists("Console SPP Inspection Template", "Line Inspection — Default"):
            raise RuntimeError(
                "Test prerequisite missing: seed_spp_default_templates patch hasn't run."
            )

    def setUp(self):
        super().setUp()
        # Test masters
        _ensure_master("Console Employee", TEST_EMP, {
            "employee_id": TEST_EMP,
            "employee_name": "Test Inspector",
            "status": "Active",
        })
        _ensure_master("Console Employee", TEST_OP, {
            "employee_id": TEST_OP,
            "employee_name": "Test Operator",
            "status": "Active",
        })
        _ensure_master("Console Item", TEST_ITEM, {
            "item_code": TEST_ITEM,
            "item_name": "Test QC Item",
            "stock_uom": "Nos",
        })
        _ensure_master("Console Item", TEST_ITEM_WITH_OVERRIDE, {
            "item_code": TEST_ITEM_WITH_OVERRIDE,
            "item_name": "Test QC Item with Override Template",
            "stock_uom": "Nos",
        })
        _ensure_master("Console Asset", TEST_MOULD, {
            "asset_name": TEST_MOULD,
            "item_code": TEST_ITEM,
        })
        _ensure_master("Console Product Mould Definition", TEST_MOULD, {
            "naming_id": TEST_MOULD,
            "mould_ref": TEST_MOULD,
            "one_no_qty_equal_kgs": 0.050,
            "is_active": 1,
        })

        # Per-item template override (Lot Inspection) — used by override-priority test
        if not frappe.db.exists(
            "Console SPP Inspection Template",
            {"inspection_type": "Lot Inspection", "item_code": TEST_ITEM_WITH_OVERRIDE},
        ):
            frappe.get_doc({
                "doctype": "Console SPP Inspection Template",
                "template_name": f"Lot Inspection — {TEST_ITEM_WITH_OVERRIDE}",
                "inspection_type": "Lot Inspection",
                "item_code": TEST_ITEM_WITH_OVERRIDE,
                "is_active": 1,
                "defects": [
                    {"defect_type": "FLOW"},
                    {"defect_type": "BUBBLE"},
                ],
            }).insert(ignore_permissions=True)

    # ------------------------------------------------------------------
    # Template lookup
    # ------------------------------------------------------------------

    def test_stage_default_template_resolves(self):
        """Item without override → falls back to stage default."""
        doc = self._make_minimal(inspection_type="Line Inspection", item=TEST_ITEM)
        doc.insert(ignore_permissions=True)
        self.assertEqual(doc.template_used, "Line Inspection — Default")

    def test_per_item_override_beats_stage_default(self):
        """Item with override → uses override, not stage default."""
        doc = self._make_minimal(inspection_type="Lot Inspection", item=TEST_ITEM_WITH_OVERRIDE)
        doc.insert(ignore_permissions=True)
        self.assertEqual(
            doc.template_used,
            f"Lot Inspection — {TEST_ITEM_WITH_OVERRIDE}",
        )

    def test_strict_block_when_no_template_for_inspection_type(self):
        """No template at all for inspection type → strict block."""
        # Deactivate the stage default to simulate "no template"
        frappe.db.set_value(
            "Console SPP Inspection Template",
            "Line Inspection — Default",
            "is_active",
            0,
        )
        try:
            doc = self._make_minimal(inspection_type="Line Inspection", item=TEST_ITEM)
            with self.assertRaises(frappe.ValidationError):
                doc.insert(ignore_permissions=True)
        finally:
            frappe.db.set_value(
                "Console SPP Inspection Template",
                "Line Inspection — Default",
                "is_active",
                1,
            )

    # ------------------------------------------------------------------
    # Defect rows
    # ------------------------------------------------------------------

    def test_defect_aggregation_overrides_parent_total(self):
        """Parent total_rejected_qty = sum of child rejected_qty (authoritative)."""
        doc = self._make_minimal(
            inspection_type="Line Inspection",
            item=TEST_ITEM,
            items=[
                {"defect_type": "FLOW", "rejected_qty": 3},
                {"defect_type": "BUBBLE", "rejected_qty": 2},
                {"defect_type": "CUTMARK", "rejected_qty": 5},
            ],
            inspected=100,
            total_rejected_provided=999,  # garbage value to verify override
        )
        doc.insert(ignore_permissions=True)
        self.assertEqual(doc.total_rejected_qty, 10)  # 3+2+5

    def test_defect_label_autofilled_from_master(self):
        doc = self._make_minimal(
            inspection_type="Line Inspection",
            item=TEST_ITEM,
            items=[{"defect_type": "FLOW", "rejected_qty": 1}],
        )
        doc.insert(ignore_permissions=True)
        self.assertEqual(doc.items[0].defect_label, "Flow Mark")

    def test_strict_block_when_defect_not_in_template(self):
        """BONDING_FAILURE is FV-only; should be rejected for Line template."""
        doc = self._make_minimal(
            inspection_type="Line Inspection",
            item=TEST_ITEM,
            items=[{"defect_type": "BONDING_FAILURE", "rejected_qty": 1}],
        )
        with self.assertRaises(frappe.ValidationError):
            doc.insert(ignore_permissions=True)

    def test_zero_defect_inspection_allowed(self):
        """Clean run (no defects) is a valid inspection."""
        doc = self._make_minimal(
            inspection_type="Line Inspection",
            item=TEST_ITEM,
            items=[],
            inspected=100,
        )
        doc.insert(ignore_permissions=True)
        self.assertEqual(doc.total_rejected_qty, 0)
        self.assertEqual(doc.total_rejected_qty_in_percentage, 0)

    def test_traceability_fields_backfilled_on_child(self):
        doc = self._make_minimal(
            inspection_type="Line Inspection",
            item=TEST_ITEM,
            items=[{"defect_type": "FLOW", "rejected_qty": 1}],
        )
        doc.machine_no = TEST_WORKSTATION
        # Create the workstation since identity check requires it
        _ensure_master("Console Workstation", TEST_WORKSTATION, {
            "workstation_name": TEST_WORKSTATION,
        })
        doc.insert(ignore_permissions=True)
        row = doc.items[0]
        self.assertEqual(row.inspector_code, TEST_EMP)
        self.assertEqual(row.product_ref_no, TEST_ITEM)
        self.assertEqual(row.machine_no, TEST_WORKSTATION)
        self.assertEqual(row.lot_no, doc.lot_no)

    # ------------------------------------------------------------------
    # Quantities & UoM
    # ------------------------------------------------------------------

    def test_moulding_weight_conversion(self):
        """For Line/Patrol/Lot: total_rejected_qty_kg = qty * piece_weight (from mould spec)."""
        doc = self._make_minimal(
            inspection_type="Line Inspection",
            item=TEST_ITEM,
            items=[{"defect_type": "FLOW", "rejected_qty": 5}],
            inspected=100,
        )
        doc.mould_reference = TEST_MOULD
        doc.insert(ignore_permissions=True)
        # piece weight 0.050 → 5 * 0.050 = 0.250
        self.assertAlmostEqual(flt(doc.total_rejected_qty_kg), 0.250, places=4)
        self.assertAlmostEqual(flt(doc.one_no_qty_equal_kgs), 0.050, places=4)
        # one_kg_equal_nos = 1 / 0.050 = 20
        self.assertAlmostEqual(flt(doc.one_kg_equal_nos), 20.0, places=4)

    def test_incoming_uses_nos_only_no_conversion(self):
        """Incoming inspections do NOT convert Nos to Kgs."""
        doc = self._make_minimal(
            inspection_type="Incoming Inspection",
            item=TEST_ITEM,
            items=[{"defect_type": "FLOW", "rejected_qty": 5}],
            inspected=100,
        )
        doc.insert(ignore_permissions=True)
        self.assertEqual(flt(doc.total_rejected_qty_kg), 0)
        self.assertEqual(flt(doc.one_no_qty_equal_kgs), 0)

    def test_rejection_percentage_autocalc(self):
        doc = self._make_minimal(
            inspection_type="Line Inspection",
            item=TEST_ITEM,
            items=[{"defect_type": "FLOW", "rejected_qty": 5}],
            inspected=100,
        )
        doc.insert(ignore_permissions=True)
        self.assertAlmostEqual(flt(doc.total_rejected_qty_in_percentage), 5.0, places=4)

    def test_rejected_cannot_exceed_inspected(self):
        doc = self._make_minimal(
            inspection_type="Line Inspection",
            item=TEST_ITEM,
            items=[{"defect_type": "FLOW", "rejected_qty": 101}],
            inspected=100,
        )
        with self.assertRaises(frappe.ValidationError):
            doc.insert(ignore_permissions=True)

    # ------------------------------------------------------------------
    # Identity
    # ------------------------------------------------------------------

    def test_invalid_inspector_blocked(self):
        doc = self._make_minimal(inspection_type="Line Inspection", item=TEST_ITEM)
        doc.inspector_code = "DOES-NOT-EXIST"
        with self.assertRaises(frappe.ValidationError):
            doc.insert(ignore_permissions=True)

    def test_invalid_item_blocked(self):
        doc = self._make_minimal(inspection_type="Line Inspection", item="DOES-NOT-EXIST")
        with self.assertRaises(frappe.ValidationError):
            doc.insert(ignore_permissions=True)

    # ------------------------------------------------------------------
    # Sync fields
    # ------------------------------------------------------------------

    def test_process_code_and_reference_id_autoset(self):
        doc = self._make_minimal(inspection_type="Line Inspection", item=TEST_ITEM)
        doc.insert(ignore_permissions=True)
        self.assertEqual(doc.process_code, "QUALITY_CONTROL")
        self.assertTrue(doc.reference_id, "reference_id should be auto-generated")
        # UUID v4 → 36 chars
        self.assertEqual(len(doc.reference_id), 36)

    # ------------------------------------------------------------------
    # Cancellation
    # ------------------------------------------------------------------

    def test_cancel_without_stock_entry_succeeds(self):
        """Cancellation when no Ops SE linked → smooth cancel."""
        doc = self._make_minimal(inspection_type="Line Inspection", item=TEST_ITEM)
        doc.insert(ignore_permissions=True)
        doc.submit()
        self.assertEqual(doc.docstatus, 1)
        doc.cancel()
        # Re-fetch
        doc.reload()
        self.assertEqual(doc.docstatus, 2)

    # ------------------------------------------------------------------
    # Helpers
    # ------------------------------------------------------------------

    def _make_minimal(
        self,
        inspection_type,
        item,
        items=None,
        inspected=100,
        total_rejected_provided=None,
    ):
        """Build a minimal QC inspection doc for testing."""
        return frappe.get_doc({
            "doctype": "Console SPP QC Inspection",
            "inspection_type": inspection_type,
            "lot_no": f"TEST-LOT-{frappe.generate_hash(length=6)}",
            "product_ref_no": item,
            "inspector_code": TEST_EMP,
            "operator_name": "Test Operator",
            "total_inspected_qty": inspected,
            "total_rejected_qty": (
                total_rejected_provided if total_rejected_provided is not None else 0
            ),
            "status": "Accepted",
            "items": items if items is not None else [],
        })
