"""Backend coverage for get_inspection_defects — the endpoint that feeds the
Defect Type dropdown on the Line / Patrol / Lot inspection screens. Without
this, Dash falls back to a free-text input and operators cannot see the
process-specific defect catalog.

Linkage architecture (per user confirmation):
  Console Process Template (LINE_INSPECTION / PATROL_INSPECTION / LOT_INSPECTION)
    -> mapped to inspection_type label ("Line Inspection" etc.)
       -> matches Console SPP Inspection Template.inspection_type
          -> drives the defects table that the UI renders.
"""

import frappe
from frappe.tests.utils import FrappeTestCase

from shree_polymer_console.shree_polymer_console.api import get_inspection_defects


ITEM_CODE = "TEST-INSP-ITEM-1"
ITEM_TEMPLATE = "TEST Line T1"
DEFECT_CODES = ("TEST-FLASH", "TEST-SHORTSHOT")


def _ensure_defect_type(code, label):
    if not frappe.db.exists("Console SPP Defect Type", code):
        frappe.get_doc({
            "doctype": "Console SPP Defect Type",
            "defect_code": code,
            "defect_label": label,
        }).insert(ignore_permissions=True)


def _ensure_item(item_code):
    if not frappe.db.exists("Console Item", item_code):
        frappe.get_doc({
            "doctype": "Console Item",
            "item_code": item_code,
            "item_name": item_code,
        }).insert(ignore_permissions=True)


class TestGetInspectionDefects(FrappeTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        _ensure_defect_type("TEST-FLASH", "Test Flash")
        _ensure_defect_type("TEST-SHORTSHOT", "Test Short Shot")
        _ensure_item(ITEM_CODE)

        # Item-specific template for Line Inspection. Sits alongside the
        # existing "Line Inspection — Default" stage default and should be
        # preferred when an operator scans a lot for ITEM_CODE.
        if frappe.db.exists("Console SPP Inspection Template", ITEM_TEMPLATE):
            frappe.delete_doc("Console SPP Inspection Template", ITEM_TEMPLATE, force=True, ignore_permissions=True)
        doc = frappe.get_doc({
            "doctype": "Console SPP Inspection Template",
            "template_name": ITEM_TEMPLATE,
            "inspection_type": "Line Inspection",
            "item_code": ITEM_CODE,
            "is_active": 1,
            "is_default_for_inspection_type": 0,
        })
        doc.append("defects", {
            "defect_type": "TEST-FLASH",
            "defect_label": "Flash",
            "display_order": 1,
        })
        doc.append("defects", {
            "defect_type": "TEST-SHORTSHOT",
            "defect_label": "Short Shot",
            "display_order": 2,
        })
        doc.insert(ignore_permissions=True)
        frappe.db.commit()

    @classmethod
    def tearDownClass(cls):
        if frappe.db.exists("Console SPP Inspection Template", ITEM_TEMPLATE):
            frappe.delete_doc("Console SPP Inspection Template", ITEM_TEMPLATE, force=True, ignore_permissions=True)
        frappe.db.commit()
        super().tearDownClass()

    def test_item_specific_template_wins(self):
        out = get_inspection_defects("LINE_INSPECTION", ITEM_CODE)
        types = [d["defect_type"] for d in out]
        self.assertEqual(types, ["TEST-FLASH", "TEST-SHORTSHOT"])

    def test_unknown_process_code_returns_empty(self):
        self.assertEqual(get_inspection_defects("NOT_A_REAL_PROCESS", ITEM_CODE), [])

    def test_returns_empty_on_missing_inspection_type(self):
        self.assertEqual(get_inspection_defects("", ITEM_CODE), [])
        self.assertEqual(get_inspection_defects(None, ITEM_CODE), [])
