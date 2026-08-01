# Copyright (c) 2026, Shree Polymer and Contributors
# See license.txt

import frappe
from frappe.tests.utils import FrappeTestCase
from shree_polymer_console.shree_polymer_console.api import (
    _normalise_cut_bit_transfer_payload,
    build_transaction_payload,
    create_local_cut_bit_transfer,
)


class TestConsoleCutBitTransfer(FrappeTestCase):
    """Wave 1 + Wave 1.5 hardening tests for Console Cut Bit Transfer.

    CutBit payload is unique — no top-level item_code; identity comes from the
    first asset in items[]. _safe_local_create aggregates qty across items[].
    """
    def setUp(self):
        self.reference_id = "TEST-CBT-DOD-001"
        self.partial_ref = "TEST-CBT-PARTIAL-001"
        self.mapping_ref = "TEST-CBT-MAPPING-001"
        self.repair_ref = "TEST-SHT-CBT-REPAIR"
        self.repair_clip = "TEST-CBT-ASSET"
        self.stock_item = "TEST-CBT-COMPOUND"
        self.stock_mix_barcode = "TEST-CBT-MIX"
        for ref in (self.reference_id, self.partial_ref, self.mapping_ref, self.repair_ref):
            frappe.db.delete("Console Cut Bit Transfer", {"reference_id": ref})
            frappe.db.delete("Console Sheeting Process", {"reference_id": ref})
            frappe.db.delete("Console Transaction Log", {"reference_id": ref})
        frappe.db.delete("Console Item Clip Mapping", {"sheeting_clip": ["in", ["TC_CLIP_A", "TC_CLIP_B", self.repair_clip]]})
        frappe.db.delete("Console Stock Cache", {"item_code": self.stock_item})
        frappe.db.commit()

    def tearDown(self):
        for ref in (self.reference_id, self.partial_ref, self.mapping_ref, self.repair_ref):
            frappe.db.delete("Console Cut Bit Transfer", {"reference_id": ref})
            frappe.db.delete("Console Sheeting Process", {"reference_id": ref})
            frappe.db.delete("Console Transaction Log", {"reference_id": ref})
        frappe.db.delete("Console Item Clip Mapping", {"sheeting_clip": ["in", ["TC_CLIP_A", "TC_CLIP_B", self.repair_clip]]})
        frappe.db.delete("Console Stock Cache", {"item_code": self.stock_item})
        frappe.db.commit()

    def _insert_stock_cache(self, warehouse, qty=5, batch_no="TEST-CBT-BATCH-001"):
        frappe.get_doc({
            "doctype": "Console Stock Cache",
            "item_code": self.stock_item,
            "item_name": self.stock_item,
            "item_group": "Compound",
            "stock_uom": "Kg",
            "has_batch_no": 1,
            "warehouse": warehouse,
            "batch_no": batch_no,
            "spp_batch_no": self.stock_mix_barcode,
            "mix_barcode": self.stock_mix_barcode,
            "actual_qty": qty,
            "available_qty": qty,
            "projected_qty": qty,
        }).insert(ignore_permissions=True)

    def _make_normalise_payload(self, asset_type="Clip", source_warehouse="Sheeting - SPP"):
        return {
            "reference_id": "TEST-CBT-NORMALISE",
            "metadata": {"run_as": "QA Tester"},
            "items": [{
                "item_code": self.stock_item,
                "spp_batch_number": self.stock_mix_barcode,
                "qty": 1,
                "asset_id": "TEST-CBT-ASSET",
                "asset_type": asset_type,
                "clip_name": "TEST-CBT-ASSET",
                "source_warehouse": source_warehouse,
            }],
        }

    def _make_clip_payload(self, ref):
        return {
            "context": {
                "metadata": {"process_code": "CUT_BIT_TRANSFER", "run_as": "QA Tester"},
                "items": [
                    {"item_code": "M209", "batch_no": "B-CB-1", "native_batch_no": "NB-1",
                     "spp_batch_number": "SPP-CBT-TEST-01", "qty": 30, "asset_id": "TC_CLIP_A",
                     "asset_type": "Clip", "clip_name": "TC_CLIP_A",
                     "source_warehouse": "Sheeting - SPP"},
                    {"item_code": "M209", "batch_no": "B-CB-2", "native_batch_no": "NB-2",
                     "spp_batch_number": "SPP-CBT-TEST-02", "qty": 20, "asset_id": "TC_CLIP_B",
                     "asset_type": "Clip", "clip_name": "TC_CLIP_B",
                     "source_warehouse": "Sheeting - SPP"},
                    # A Bin — should NOT create a mapping row
                    {"item_code": "M209", "batch_no": "B-BIN-1", "native_batch_no": "NB-3",
                     "spp_batch_number": "SPP-CBT-TEST-03", "qty": 50, "asset_id": "TC_BIN_A",
                     "asset_type": "Bin", "clip_name": "TC_BIN_A",
                     "source_warehouse": "Cutbit - SPP"},
                ],
                "config": {"ops_source_warehouse": "Sheeting - SPP", "ops_target_warehouse": "Cut Bit - SPP"},
            }
        }

    def test_aggregate_qty_from_items(self):
        """CutBit identity comes from items[0]; total qty is sum of items[].qty."""
        payload = {
            "context": {
                "metadata": {"process_code": "CUT_BIT_TRANSFER", "run_as": "QA Tester"},
                "items": [
                    {"item_code": "BIT-001", "batch_no": "B-CB-1", "native_batch_no": "NB-1",
                     "spp_batch_number": "C_26D10X3", "qty": 25, "asset_id": "CLIP-1",
                     "asset_type": "Clip", "clip_name": "CLIP-1",
                     "source_warehouse": "Sheeting - SPP"},
                    {"item_code": "BIT-002", "batch_no": "B-CB-2", "native_batch_no": "NB-2",
                     "spp_batch_number": "C_26D10X3", "qty": 25, "asset_id": "CLIP-2",
                     "asset_type": "Clip", "clip_name": "CLIP-2",
                     "source_warehouse": "Sheeting - SPP"},
                ],
                "config": {
                    "ops_source_warehouse": "Sheeting - SPP",
                    "ops_target_warehouse": "Cut Bit - SPP",
                },
            }
        }
        doc_name = create_local_cut_bit_transfer(payload, self.reference_id)
        self.assertTrue(doc_name)

        doc = frappe.get_doc("Console Cut Bit Transfer", doc_name)
        self.assertEqual(doc.process_code, "CUT_BIT_TRANSFER")
        # Aggregate qty = 25 + 25 = 50
        self.assertEqual(doc.qty, 50)
        # Identity from first item
        self.assertEqual(doc.item_code, "BIT-001")
        # Both items persisted
        self.assertEqual(len(doc.items), 2)

    def test_partial_payload_still_lands_via_audit_path(self):
        """Partial payload bypasses validate — even with no items[]."""
        payload = {"context": {"metadata": {"run_as": "QA Tester"}}}
        doc_name = create_local_cut_bit_transfer(payload, self.partial_ref)
        self.assertTrue(doc_name)
        doc = frappe.get_doc("Console Cut Bit Transfer", doc_name)
        self.assertEqual(doc.process_code, "CUT_BIT_TRANSFER")
        self.assertTrue(doc.payload_snapshot)

    def test_desk_path_validates_strictly(self):
        """Desk UI path runs validate strictly — needs item_code, qty, items."""
        with self.assertRaises(frappe.ValidationError):
            frappe.get_doc({
                "doctype": "Console Cut Bit Transfer",
                "reference_id": "TEST-CBT-STRICT",
                "qty": 0,
                "items": [],
            }).insert(ignore_permissions=True)
        frappe.db.delete("Console Cut Bit Transfer", {"reference_id": "TEST-CBT-STRICT"})
        frappe.db.commit()

    # --- Cut Bit mapping lifecycle tests ---

    def test_cut_bit_does_not_create_or_retire_clip_mappings(self):
        """Cut Bit only reads clip balance; Blanking DC consumes/releases clips later."""
        payload = self._make_clip_payload(self.mapping_ref)
        create_local_cut_bit_transfer(payload, self.mapping_ref)

        clip_a = frappe.db.exists(
            "Console Item Clip Mapping",
            {"sheeting_clip": "TC_CLIP_A", "spp_batch_number": "SPP-CBT-TEST-01"},
        )
        clip_b = frappe.db.exists(
            "Console Item Clip Mapping",
            {"sheeting_clip": "TC_CLIP_B", "spp_batch_number": "SPP-CBT-TEST-02"},
        )

        self.assertIsNone(clip_a, "Cut Bit should not create Clip A mapping")
        self.assertIsNone(clip_b, "Cut Bit should not create Clip B mapping")

    def test_bins_are_skipped_during_mapping(self):
        """W1-C3: Bins scanned during Cut Bit Transfer do NOT create mapping rows."""
        payload = self._make_clip_payload(self.mapping_ref)
        create_local_cut_bit_transfer(payload, self.mapping_ref)

        bin_mapping = frappe.db.get_value(
            "Console Item Clip Mapping",
            {"sheeting_clip": "TC_BIN_A"},
            "name",
        )
        self.assertIsNone(bin_mapping, "Bin should NOT create a clip mapping row")

    def test_cut_bit_clip_handling_is_idempotent_noop(self):
        """Retrying Cut Bit should still not create clip mappings."""
        payload = self._make_clip_payload(self.mapping_ref)
        create_local_cut_bit_transfer(payload, self.mapping_ref)
        # Retry with same reference (idempotency)
        create_local_cut_bit_transfer(payload, self.mapping_ref)

        count = frappe.db.count(
            "Console Item Clip Mapping",
            {"sheeting_clip": "TC_CLIP_A", "spp_batch_number": "SPP-CBT-TEST-01"},
        )
        self.assertEqual(count, 0, "Cut Bit should not create clip mappings on retry")

    def test_payload_normalise_does_not_switch_clip_to_other_stock_warehouse(self):
        """Cut Bit stock lookup must not replace Sheeting source with any other warehouse."""
        self._insert_stock_cache("Compound Inspection - SPP")

        with self.assertRaises(frappe.ValidationError) as ctx:
            _normalise_cut_bit_transfer_payload(self._make_normalise_payload())

        message = str(ctx.exception)
        self.assertIn("Sheeting - SPP", message)
        self.assertIn("Compound Inspection - SPP", message)

    def test_payload_normalise_does_not_allow_native_batch_to_bypass_source_check(self):
        """Caller-supplied native batch cannot bypass the Sheeting source validation."""
        self._insert_stock_cache("Compound Inspection - SPP", batch_no="OTHER-BATCH")
        payload = self._make_normalise_payload()
        payload["items"][0]["native_batch_no"] = "OTHER-BATCH"

        with self.assertRaises(frappe.ValidationError) as ctx:
            _normalise_cut_bit_transfer_payload(payload)

        self.assertIn("Sheeting - SPP", str(ctx.exception))

    def test_payload_normalise_uses_sheeting_for_clip_when_stock_exists_there(self):
        """Clip leftovers move from Sheeting to Cutbit using the native batch from stock cache."""
        self._insert_stock_cache("Compound Inspection - SPP", qty=9, batch_no="WRONG-WAREHOUSE-BATCH")
        self._insert_stock_cache("Sheeting - SPP", qty=3, batch_no="SHEETING-BATCH")

        payload = _normalise_cut_bit_transfer_payload(self._make_normalise_payload())

        source_row = payload["stock_entry_data"]["items"][0]
        target_row = payload["stock_entry_data"]["items"][1]
        self.assertEqual(source_row["s_warehouse"], "Sheeting - SPP")
        self.assertEqual(source_row["batch_no"], "SHEETING-BATCH")
        self.assertEqual(target_row["t_warehouse"], "Cutbit - SPP")
        self.assertEqual(target_row["batch_no"], f"Cutbit_{self.stock_item}")
        self.assertEqual(target_row["mix_barcode"], f"CB_{self.stock_item}")

    def test_payload_normalise_repairs_sheeting_cache_identity_from_sheeting_log(self):
        """Older Sheeting cache rows without C_ identity are repaired from their exact clip mapping."""
        if not frappe.db.exists("Console Item", self.stock_item):
            frappe.get_doc({
                "doctype": "Console Item",
                "item_code": self.stock_item,
                "item_name": self.stock_item,
            }).insert(ignore_permissions=True)

        if not frappe.db.exists("Console Sheeting Clip", self.repair_clip):
            frappe.get_doc({
                "doctype": "Console Sheeting Clip",
                "clip_name": self.repair_clip,
                "barcode_text": self.repair_clip,
            }).insert(ignore_permissions=True)

        frappe.get_doc({
            "doctype": "Console Item Clip Mapping",
            "sheeting_clip": self.repair_clip,
            "compound": self.stock_item,
            "spp_batch_number": self.stock_mix_barcode,
            "qty": 2.847,
            "is_retired": 0,
            "reference_id": self.repair_ref,
        }).insert(ignore_permissions=True)

        frappe.get_doc({
            "doctype": "Console Stock Cache",
            "item_code": self.stock_item,
            "item_name": self.stock_item,
            "item_group": "Compound",
            "stock_uom": "Kg",
            "has_batch_no": 1,
            "warehouse": "Sheeting - SPP",
            "batch_no": "OPS-NATIVE-SHT-BATCH",
            "actual_qty": 2.847,
            "available_qty": 2.847,
            "projected_qty": 2.847,
        }).insert(ignore_permissions=True)

        request_payload = {
            "context": {
                "stock_entry_data": {
                    "item_code": self.stock_item,
                    "to_warehouse": "Sheeting - SPP",
                    "spp_batch_number": self.stock_mix_barcode,
                    "items": [{
                        "item_code": self.stock_item,
                        "qty": 2.847,
                        "t_warehouse": "Sheeting - SPP",
                        "spp_batch_number": self.stock_mix_barcode,
                        "is_finished_item": 1,
                    }],
                },
                "mix_barcode": self.stock_mix_barcode,
            }
        }
        response_payload = {
            "message": {
                "status": "success",
                "impacted_balances": [{
                    "item_code": self.stock_item,
                    "warehouse": "Sheeting - SPP",
                    "batch_no": "OPS-NATIVE-SHT-BATCH",
                    "available_qty": 2.847,
                    "actual_qty": 2.847,
                    "item_name": self.stock_item,
                    "item_group": "Compound",
                    "stock_uom": "Kg",
                    "has_batch_no": 1,
                }],
            }
        }
        frappe.get_doc({
            "doctype": "Console Transaction Log",
            "process_code": "SHEETING_PROCESS",
            "reference_id": self.repair_ref,
            "target_system": "Ops",
            "status": "Success",
            "request_payload": frappe.as_json(request_payload),
            "response_payload": frappe.as_json(response_payload),
        }).insert(ignore_permissions=True)
        frappe.db.commit()

        payload = _normalise_cut_bit_transfer_payload(self._make_normalise_payload())

        source_row = payload["stock_entry_data"]["items"][0]
        self.assertEqual(source_row["s_warehouse"], "Sheeting - SPP")
        self.assertEqual(source_row["batch_no"], "OPS-NATIVE-SHT-BATCH")
        cache_identity = frappe.db.get_value(
            "Console Stock Cache",
            {
                "item_code": self.stock_item,
                "warehouse": "Sheeting - SPP",
                "batch_no": "OPS-NATIVE-SHT-BATCH",
            },
            ["spp_batch_no", "mix_barcode"],
            as_dict=True,
        )
        self.assertEqual(cache_identity.spp_batch_no, self.stock_mix_barcode)
        self.assertEqual(cache_identity.mix_barcode, self.stock_mix_barcode)

    def test_ops_payload_preserves_cutbit_target_batch_identity(self):
        """Cutbit target must stay scannable by the next Sheeting process."""
        self._insert_stock_cache("Sheeting - SPP", qty=3, batch_no="SHEETING-BATCH")

        payload = _normalise_cut_bit_transfer_payload(self._make_normalise_payload())
        final_payload = build_transaction_payload(payload, target_system="Ops")
        ops_step = next(step for step in final_payload["sequence"] if step["step_id"] == "ops_cutbit_entry")
        target_row = ops_step["params"]["items"][1]

        self.assertEqual(target_row["batch_no"], f"Cutbit_{self.stock_item}")
        self.assertEqual(target_row["mix_barcode"], f"CB_{self.stock_item}")
        self.assertEqual(target_row["spp_batch_number"], f"CB_{self.stock_item}")

    def test_payload_normalise_derives_source_from_asset_type_not_input(self):
        """The scanned asset type owns the Cut Bit source route, not caller-supplied drift."""
        self._insert_stock_cache("PreForming - SPP", batch_no="BIN-BATCH")

        payload = _normalise_cut_bit_transfer_payload(
            self._make_normalise_payload(asset_type="Bin", source_warehouse="Compound Inspection - SPP")
        )

        source_row = payload["stock_entry_data"]["items"][0]
        self.assertEqual(source_row["s_warehouse"], "PreForming - SPP")
        self.assertEqual(source_row["batch_no"], "BIN-BATCH")
