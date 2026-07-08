# Copyright (c) 2026, Shree Polymer and Contributors
# See license.txt

import json
import frappe
from frappe.tests.utils import FrappeTestCase
from shree_polymer_console.shree_polymer_console.api import (
    validate_blanking_clip_barcode,
    validate_blanking_bin_barcode,
)

class TestConsoleBlankingDCEntry(FrappeTestCase):
    def setUp(self):
        # Create a test item to produce
        if not frappe.db.exists("Console Item", "Test MAT-1"):
            frappe.get_doc({
                "doctype": "Console Item",
                "item_code": "Test MAT-1",
                "item_name": "Test MAT-1",
                "item_group": "Mat",
            }).insert()
            
        # Create a test compound
        if not frappe.db.exists("Console Item", "Test Compound"):
            frappe.get_doc({
                "doctype": "Console Item",
                "item_code": "Test Compound",
                "item_name": "Test Compound"
            }).insert()

        if not frappe.db.exists("Console BOM", "TEST-BLANKING-DC-BOM"):
            frappe.get_doc({
                "doctype": "Console BOM",
                "ops_name": "TEST-BLANKING-DC-BOM",
                "item": "Test MAT-1",
                "is_active": 1,
                "is_active_bom": 1,
            }).insert(ignore_permissions=True, ignore_links=True)
        frappe.db.delete("Console BOM Item", {"parent": "TEST-BLANKING-DC-BOM"})
        frappe.get_doc({
            "doctype": "Console BOM Item",
            "parent": "TEST-BLANKING-DC-BOM",
            "parenttype": "Console BOM",
            "parentfield": "bom_items",
            "item_code": "Test Compound",
            "qty": 1,
            "uom": "Kg",
        }).insert(ignore_permissions=True, ignore_links=True)
            
        # Create a Sheeting Clip
        self.clip_barcode = "CL-TEST-123"
        if not frappe.db.exists("Console Sheeting Clip", {"barcode_text": self.clip_barcode}):
            self.clip = frappe.get_doc({
                "doctype": "Console Sheeting Clip",
                "clip_name": self.clip_barcode,
                "barcode_text": self.clip_barcode,
            }).insert()
        else:
            self.clip = frappe.get_doc("Console Sheeting Clip", {"barcode_text": self.clip_barcode})
            
        # Create Item Clip Mapping
        self.mapping = frappe.get_doc({
            "doctype": "Console Item Clip Mapping",
            "sheeting_clip": self.clip.name,
            "compound": "Test Compound",
            "spp_batch_number": "SPP-TEST-999",
            "qty": 150.0,
            "is_retired": 0,
        }).insert(ignore_permissions=True)
        
        # Create Blanking Bin
        self.bin_barcode = "BIN-TEST-123"
        if not frappe.db.exists("Console Blanking Bin", {"barcode_text": self.bin_barcode}):
            self.bin = frappe.get_doc({
                "doctype": "Console Blanking Bin",
                "barcode_text": self.bin_barcode,
                "bin_weight": 5.0,
                "is_active": 1,
            }).insert(ignore_permissions=True)
        else:
            self.bin = frappe.get_doc("Console Blanking Bin", {"barcode_text": self.bin_barcode})

    def tearDown(self):
        # Cleanup
        frappe.db.rollback()

    def test_validate_blanking_clip_success(self):
        res = validate_blanking_clip_barcode(self.clip_barcode, "Test MAT-1")
        self.assertTrue(res.get("ok"))
        self.assertEqual(res.get("compound"), "Test Compound")
        self.assertEqual(res.get("qty"), 150.0)

    def test_validate_blanking_clip_empty_qty(self):
        frappe.db.set_value("Console Item Clip Mapping", self.mapping.name, "qty", 0)
        res = validate_blanking_clip_barcode(self.clip_barcode, "Test MAT-1")
        self.assertFalse(res.get("ok"))
        self.assertIn("zero quantity", res.get("error"))

    def test_validate_blanking_bin_success(self):
        res = validate_blanking_bin_barcode(self.bin_barcode)
        self.assertTrue(res.get("ok"))
        self.assertEqual(res.get("bin_weight"), 5.0)

    def test_validate_blanking_bin_in_use(self):
        frappe.get_doc({
            "doctype": "Console Item Bin Mapping",
            "compound": "Test Compound",
            "spp_batch_number": "SPP-TEST-999",
            "blanking__bin": self.bin.name,
            "qty": 50.0,
            "is_retired": 0,
        }).insert(ignore_permissions=True)
        
        res = validate_blanking_bin_barcode(self.bin_barcode)
        self.assertFalse(res.get("ok"))
        self.assertIn("already in use", res.get("error"))
