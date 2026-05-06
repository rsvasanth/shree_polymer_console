# Copyright (c) 2026, Shree Polymer and Contributors
# See license.txt

import frappe
from frappe.tests.utils import FrappeTestCase
from shree_polymer_console.shree_polymer_console.api import create_local_sheeting_process


class TestConsoleSheetingProcess(FrappeTestCase):
    """Wave 1 + Wave 1.5 hardening tests for Console Sheeting Process."""

    def setUp(self):
        self.reference_id = "TEST-SHT-DOD-001"
        self.partial_ref = "TEST-SHT-PARTIAL-001"
        for ref in (self.reference_id, self.partial_ref):
            frappe.db.delete("Console Sheeting Process", {"reference_id": ref})
            frappe.db.delete("Console Transaction Log", {"reference_id": ref})
        frappe.db.commit()

    def tearDown(self):
        for ref in (self.reference_id, self.partial_ref):
            frappe.db.delete("Console Sheeting Process", {"reference_id": ref})
            frappe.db.delete("Console Transaction Log", {"reference_id": ref})
        frappe.db.commit()

    def test_create_and_persist_sheeting_items(self):
        """Items[] from Sheeting payload must persist as Console Sheeting Item child rows.
        Includes both regular sheets AND cut-bit-flagged rows."""
        payload = {
            "context": {
                "metadata": {"process_code": "SHEETING_PROCESS"},
                "stock_entry_data": {
                    "item_code": "SHT-COMPOUND-001",
                    "batch_no": "B-SHT-001",
                    "spp_batch_number": "C_26D10X3",
                    "qty": 30,
                    "from_warehouse": "Compound - SPP",
                    "to_warehouse": "Sheeting - SPP",
                },
                "mix_barcode": "C_26D10X3",
                "config": {
                    "ops_source_warehouse": "Compound - SPP",
                    "ops_target_warehouse": "Sheeting - SPP",
                },
                "items": [
                    {"item_code": "SHEET-001", "batch_no": "B-SHEET", "qty": 20,
                     "spp_batch_number": "C_26D10X3", "is_cut_bit_item": 0},
                    {"item_code": "CUTBIT-001", "batch_no": "B-CB", "qty": 10,
                     "spp_batch_number": "C_26D10X3", "is_cut_bit_item": 1},
                ],
            }
        }
        doc_name = create_local_sheeting_process(payload, self.reference_id)
        self.assertTrue(doc_name)

        doc = frappe.get_doc("Console Sheeting Process", doc_name)
        self.assertEqual(doc.process_code, "SHEETING_PROCESS")
        self.assertEqual(len(doc.items), 2)
        cut_bit_rows = [i for i in doc.items if i.is_cut_bit_item]
        self.assertEqual(len(cut_bit_rows), 1)
        self.assertEqual(cut_bit_rows[0].item_code, "CUTBIT-001")

    def test_partial_payload_still_lands_via_audit_path(self):
        """Partial payload bypasses validate via flags.from_local_cache."""
        payload = {"context": {"mix_barcode": "PARTIAL-SHT"}}
        doc_name = create_local_sheeting_process(payload, self.partial_ref)
        self.assertTrue(doc_name)
        doc = frappe.get_doc("Console Sheeting Process", doc_name)
        self.assertEqual(doc.mix_barcode, "PARTIAL-SHT")
        self.assertTrue(doc.payload_snapshot)

    def test_desk_path_validates_strictly(self):
        """Desk UI path runs validate strictly — needs item_code, qty, items."""
        with self.assertRaises(frappe.ValidationError):
            frappe.get_doc({
                "doctype": "Console Sheeting Process",
                "reference_id": "TEST-SHT-STRICT",
                "qty": 0,
                "items": [],
            }).insert(ignore_permissions=True)
        frappe.db.delete("Console Sheeting Process", {"reference_id": "TEST-SHT-STRICT"})
        frappe.db.commit()
    def test_create_local_sheeting_process_writes_clip_mappings(self):
        """BCR-1: create_local_sheeting_process must write Console Item Clip Mapping rows immediately."""
        clip_barcode = "CLIP-BCR-1-TEST"
        item_code = "SHT-ITEM-BCR-1"

        # Ensure clip exists
        if not frappe.db.exists("Console Sheeting Clip", clip_barcode):
            frappe.get_doc({
                "doctype": "Console Sheeting Clip",
                "clip_name": clip_barcode,
                "barcode_text": clip_barcode
            }).insert()

        # Ensure item exists
        if not frappe.db.exists("Console Item", item_code):
            frappe.get_doc({
                "doctype": "Console Item",
                "item_code": item_code,
                "item_name": item_code
            }).insert()

        payload = {
            "context": {
                "metadata": {"process_code": "SHEETING_PROCESS"},
                "stock_entry_data": {
                    "item_code": item_code,
                    "spp_batch_number": "BATCH-001",
                    "qty": 10
                },
                "tagged_clips": [
                    {"sheeting_clip": clip_barcode, "clip_no": clip_barcode, "qty": 10}
                ]
            }
        }

        # Cleanup existing
        frappe.db.delete("Console Item Clip Mapping", {"sheeting_clip": clip_barcode})

        create_local_sheeting_process(payload, self.reference_id)

        # Verify mapping exists
        mapping = frappe.db.get_value("Console Item Clip Mapping",
            {"sheeting_clip": clip_barcode, "spp_batch_number": "BATCH-001"},
            ["compound", "is_retired", "ops_reference", "reference_id"], as_dict=True)

        self.assertTrue(mapping)
        self.assertEqual(mapping.compound, item_code)
        self.assertEqual(mapping.is_retired, 0)
        self.assertEqual(mapping.reference_id, self.reference_id)
        self.assertIsNone(mapping.ops_reference)

    def test_apply_bridge_result_backfills_ops_reference_for_sheeting(self):
        """BCR-1: apply_bridge_result must backfill ops_reference for Sheeting clips."""
        from shree_polymer_console.shree_polymer_console.api import apply_bridge_result

        clip_barcode = "CLIP-BACKFILL-TEST"
        item_code = "SHT-ITEM-BACKFILL"

        # Ensure clip exists
        if not frappe.db.exists("Console Sheeting Clip", clip_barcode):
            frappe.get_doc({
                "doctype": "Console Sheeting Clip",
                "clip_name": clip_barcode,
                "barcode_text": clip_barcode
            }).insert()

        # Ensure item exists
        if not frappe.db.exists("Console Item", item_code):
            frappe.get_doc({
                "doctype": "Console Item",
                "item_code": item_code,
                "item_name": item_code
            }).insert()

        # Create a native mapping row (simulating Step 1/2)
        frappe.db.delete("Console Item Clip Mapping", {"sheeting_clip": clip_barcode})
        frappe.get_doc({
            "doctype": "Console Item Clip Mapping",
            "sheeting_clip": clip_barcode,
            "compound": item_code,
            "spp_batch_number": "BATCH-001",
            "qty": 5,
            "is_retired": 0,
            "reference_id": self.reference_id
        }).insert()

        # Create a Transaction Log for Sheeting
        log = frappe.get_doc({
            "doctype": "Console Transaction Log",
            "process_code": "SHEETING_PROCESS",
            "reference_id": self.reference_id,
            "target_system": "Ops",
            "status": "Pending"
        }).insert()

        # Create a Parent Record (Console Sheeting Process)
        parent = frappe.get_doc({
            "doctype": "Console Sheeting Process",
            "reference_id": self.reference_id,
            "item_code": item_code,
            "qty": 10
        })
        parent.flags.from_local_cache = True
        parent.insert(ignore_permissions=True)



        # Simulate Ops response
        mock_res = {
            "status": "Success",
            "impacted_clips": [
                {"sheeting_clip": clip_barcode, "name": "OPS-MAP-123"}
            ]
        }

        apply_bridge_result(self.reference_id, "Ops", "Success", impacted_clips=mock_res["impacted_clips"])


        # Verify backfill
        ops_ref = frappe.db.get_value("Console Item Clip Mapping",
            {"sheeting_clip": clip_barcode, "reference_id": self.reference_id}, "ops_reference")
        self.assertEqual(ops_ref, "OPS-MAP-123")

