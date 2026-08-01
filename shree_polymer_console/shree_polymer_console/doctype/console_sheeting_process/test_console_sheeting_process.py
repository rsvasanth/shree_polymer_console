# Copyright (c) 2026, Shree Polymer and Contributors
# See license.txt

import frappe
from frappe.tests.utils import FrappeTestCase
from shree_polymer_console.shree_polymer_console.api import (
    _enrich_sheeting_impacted_balances,
    _normalise_sheeting_process_payload,
    build_transaction_payload,
    create_local_sheeting_process,
    validate_sheeting_barcode,
)


class TestConsoleSheetingProcess(FrappeTestCase):
    """Wave 1 + Wave 1.5 hardening tests for Console Sheeting Process."""

    def setUp(self):
        self.reference_id = "TEST-SHT-DOD-001"
        self.partial_ref = "TEST-SHT-PARTIAL-001"
        self.stock_item = "TEST-SHT-COMPOUND"
        self.fresh_barcode = "TEST-SHT-FRESH-MIX"
        self.cutbit_barcode = "CB_TEST-SHT-COMPOUND"
        for ref in (self.reference_id, self.partial_ref):
            frappe.db.delete("Console Sheeting Process", {"reference_id": ref})
            frappe.db.delete("Console Transaction Log", {"reference_id": ref})
        frappe.db.delete("Console Stock Cache", {"item_code": self.stock_item})
        frappe.db.commit()

    def tearDown(self):
        for ref in (self.reference_id, self.partial_ref):
            frappe.db.delete("Console Sheeting Process", {"reference_id": ref})
            frappe.db.delete("Console Transaction Log", {"reference_id": ref})
        frappe.db.delete("Console Stock Cache", {"item_code": self.stock_item})
        frappe.db.commit()

    def _insert_stock_cache(self, warehouse, mix_barcode, qty=5, batch_no=None, item_code=None):
        item_code = item_code or self.stock_item
        frappe.get_doc({
            "doctype": "Console Stock Cache",
            "item_code": item_code,
            "item_name": item_code,
            "item_group": "Compound",
            "stock_uom": "Kg",
            "has_batch_no": 1,
            "warehouse": warehouse,
            "batch_no": batch_no or f"BATCH-{mix_barcode}",
            "spp_batch_no": mix_barcode,
            "mix_barcode": mix_barcode,
            "actual_qty": qty,
            "available_qty": qty,
            "projected_qty": qty,
        }).insert(ignore_permissions=True)

    def _make_normalise_payload(self, cutbit_qty=2, cutbit_item=None, cutbit_warehouse="Cutbit - SPP"):
        items = [
            {
                "item_code": self.stock_item,
                "batch_no": "FRESH-NATIVE-BATCH",
                "qty": 3,
                "spp_batch_number": self.fresh_barcode,
                "is_cut_bit_item": 0,
                "s_warehouse": "Compound - SPP",
            }
        ]
        if cutbit_qty is not None:
            items.append({
                "item_code": cutbit_item or self.stock_item,
                "batch_no": "CUTBIT-NATIVE-BATCH",
                "qty": cutbit_qty,
                "spp_batch_number": self.cutbit_barcode,
                "is_cut_bit_item": 1,
                "s_warehouse": cutbit_warehouse,
            })
        return {
            "reference_id": "TEST-SHT-NORMALISE",
            "metadata": {"run_as": "QA Tester", "reference_id": "TEST-SHT-NORMALISE"},
            "stock_entry_data": {
                "item_code": self.stock_item,
                "spp_batch_number": self.fresh_barcode,
                "to_warehouse": "Sheeting - SPP",
            },
            "items": items,
            "tagged_clips": [{"sheeting_clip": "TEST-SHT-CLIP", "qty": 5}],
        }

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

    def test_payload_normalise_builds_fresh_plus_cutbit_rows(self):
        """Sheeting reuse consumes fresh compound + cutbit separately and produces one combined target row."""
        self._insert_stock_cache("Compound - SPP", self.fresh_barcode, qty=3, batch_no="FRESH-NATIVE-BATCH")
        self._insert_stock_cache("Cutbit - SPP", self.cutbit_barcode, qty=2, batch_no="CUTBIT-NATIVE-BATCH")

        payload = _normalise_sheeting_process_payload(self._make_normalise_payload())
        items = payload["stock_entry_data"]["items"]

        self.assertEqual(len(items), 3)
        self.assertEqual(items[0]["s_warehouse"], "Compound - SPP")
        self.assertEqual(items[0]["batch_no"], "FRESH-NATIVE-BATCH")
        self.assertEqual(items[1]["s_warehouse"], "Cutbit - SPP")
        self.assertEqual(items[1]["batch_no"], "CUTBIT-NATIVE-BATCH")
        self.assertEqual(items[2]["t_warehouse"], "Sheeting - SPP")
        self.assertEqual(items[2]["qty"], 5)
        self.assertEqual(payload["stock_entry_data"]["qty"], 5)
        self.assertEqual(payload["legacy_payload"]["items"][1]["is_cut_bit_item"], 1)

    def test_sheeting_impacted_balances_keep_console_batch_identity(self):
        """Ops may create a new native batch; Console cache must keep C_ batch identity for Cut Bit."""
        request_payload = {
            "context": {
                "stock_entry_data": {
                    "item_code": self.stock_item,
                    "to_warehouse": "Sheeting - SPP",
                    "spp_batch_number": self.fresh_barcode,
                    "items": [{
                        "item_code": self.stock_item,
                        "qty": 2.847,
                        "t_warehouse": "Sheeting - SPP",
                        "spp_batch_number": self.fresh_barcode,
                        "is_finished_item": 1,
                    }],
                },
                "mix_barcode": self.fresh_barcode,
            }
        }
        balances = [
            {
                "item_code": self.stock_item,
                "warehouse": "Sheeting - SPP",
                "batch_no": "OPS-NATIVE-SHT-BATCH",
                "available_qty": 2.847,
                "spp_batch_no": None,
                "mix_barcode": None,
            },
            {
                "item_code": self.stock_item,
                "warehouse": "Compound - SPP",
                "batch_no": "FRESH-NATIVE-BATCH",
                "available_qty": 0,
                "spp_batch_no": None,
                "mix_barcode": None,
            },
        ]

        enriched = _enrich_sheeting_impacted_balances(balances, frappe.as_json(request_payload))

        self.assertEqual(enriched[0]["spp_batch_no"], self.fresh_barcode)
        self.assertEqual(enriched[0]["mix_barcode"], self.fresh_barcode)
        self.assertIsNone(enriched[1]["spp_batch_no"])

    def test_ops_payload_template_uses_normalised_sheeting_items(self):
        """Persisted template must pass all normalised Stock Entry rows to Ops."""
        self._insert_stock_cache("Compound - SPP", self.fresh_barcode, qty=3, batch_no="FRESH-NATIVE-BATCH")
        self._insert_stock_cache("Cutbit - SPP", self.cutbit_barcode, qty=2, batch_no="CUTBIT-NATIVE-BATCH")

        payload = _normalise_sheeting_process_payload(self._make_normalise_payload())
        final_payload = build_transaction_payload(payload, target_system="Ops")
        ops_step = next(step for step in final_payload["sequence"] if step["step_id"] == "ops_sheeting_entry")
        stock_items = ops_step["params"]["items"]

        self.assertEqual(len(stock_items), 3)
        self.assertEqual(stock_items[0]["s_warehouse"], "Compound - SPP")
        self.assertEqual(stock_items[1]["s_warehouse"], "Cutbit - SPP")
        self.assertEqual(stock_items[2]["t_warehouse"], "Sheeting - SPP")

    def test_payload_normalise_rejects_cutbit_item_mismatch(self):
        """Legacy rule: cutbit item must match the primary compound item."""
        self._insert_stock_cache("Compound - SPP", self.fresh_barcode, qty=3, batch_no="FRESH-NATIVE-BATCH")

        with self.assertRaises(frappe.ValidationError) as ctx:
            _normalise_sheeting_process_payload(
                self._make_normalise_payload(cutbit_item="TEST-SHT-OTHER-COMPOUND")
            )

        self.assertIn("must match primary compound", str(ctx.exception))

    def test_payload_normalise_rejects_cutbit_wrong_source_warehouse(self):
        """Cutbit reuse must not silently consume from Compound or any other warehouse."""
        self._insert_stock_cache("Compound - SPP", self.fresh_barcode, qty=3, batch_no="FRESH-NATIVE-BATCH")
        self._insert_stock_cache("Compound - SPP", self.cutbit_barcode, qty=2, batch_no="WRONG-CUTBIT-BATCH")

        with self.assertRaises(frappe.ValidationError) as ctx:
            _normalise_sheeting_process_payload(
                self._make_normalise_payload(cutbit_warehouse="Compound - SPP")
            )

        self.assertIn("Cutbit - SPP", str(ctx.exception))

    def test_payload_normalise_rejects_cutbit_qty_above_cache(self):
        """Cutbit row qty must be available in Cutbit warehouse stock cache."""
        self._insert_stock_cache("Compound - SPP", self.fresh_barcode, qty=3, batch_no="FRESH-NATIVE-BATCH")
        self._insert_stock_cache("Cutbit - SPP", self.cutbit_barcode, qty=1, batch_no="CUTBIT-NATIVE-BATCH")

        with self.assertRaises(frappe.ValidationError) as ctx:
            _normalise_sheeting_process_payload(self._make_normalise_payload(cutbit_qty=2))

        self.assertIn("exceeds available stock", str(ctx.exception))

    def test_validate_sheeting_barcode_routes_cb_to_cutbit(self):
        """The UI validator must accept CB_* barcodes from Cutbit, not Compound."""
        self._insert_stock_cache("Cutbit - SPP", self.cutbit_barcode, qty=2, batch_no="CUTBIT-NATIVE-BATCH")

        res = validate_sheeting_barcode(self.cutbit_barcode)

        self.assertEqual(res["status"], "Success")
        self.assertEqual(res["stock"]["batch_no"], "CUTBIT-NATIVE-BATCH")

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
