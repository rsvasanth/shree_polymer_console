# Copyright (c) 2026, Shree Polymer and Contributors
# See license.txt

"""Tests for Blanking DC Entry — validate, bin/clip mapping writes, clip retirement.

Business chain under test
─────────────────────────
  Sheeting Process → Clips tagged to compound batch
        ↓
  Bulk Clip Release (BCR) → clips "released" to blanking floor (Console Item Clip Mapping active)
        ↓
  validate_blanking_clip_barcode  — Dash scans clip barcode, gets compound + batch + qty
  validate_blanking_bin_barcode   — Dash scans bin barcode, gets bin_code + bin_weight
        ↓
  submit (initialize_submission)  — Console records audit, Bridge + Ops execute
  _write_bin_mappings_for_blanking_dc   — creates Console Item Bin Mapping (is_retired=0)
  _consume_clips_for_blanking_dc        — deducts net_weight from clip mapping; retires if qty=0

Critical field quirks covered
──────────────────────────────
* Console Sheeting Clip: autoname=field:clip_name → name="Clip 138", barcode_text="LAZTZ9A2"
  validate_blanking_clip_barcode resolves barcode_text → clip_name before querying Clip Mapping.
* Console Item Clip Mapping.sheeting_clip = clip_name (Link), NOT the physical barcode.
* Console Blanking Bin: autoname=field:barcode_text → name=barcode. Direct lookup works.
* Clip retirement: happens at BDC when qty reaches 0, NOT at CBT.

Test groups
───────────
  1. validate_blanking_clip_barcode   (3 tests)
  2. validate_blanking_bin_barcode    (3 tests)
  3. _write_bin_mappings_for_blanking_dc (2 tests)
  4. _consume_clips_for_blanking_dc   (3 tests — partial, full retire, missing clip)
  5. Full chain payload shape          (1 test)
"""

import json
import frappe
from frappe.tests.utils import FrappeTestCase
from frappe.utils import flt

from shree_polymer_console.shree_polymer_console.api import (
    validate_blanking_clip_barcode,
    validate_blanking_bin_barcode,
    _normalise_blanking_dc_entry_payload,
    build_transaction_payload,
    _write_bin_mappings_for_blanking_dc,
    _consume_clips_for_blanking_dc,
)

# ── Stable test-data identifiers (BDC prefix to avoid CBT collisions) ────────
_ITEM_COMPOUND = "TEST_BDC_COMPOUND_C6200"
_ITEM_TO_PRODUCE = "TEST_BDC_MAT_T6200"
_BOM_NAME      = "TEST-BDC-BOM-6200"
_CLIP_NAME     = "TEST_BDC_CLIP_200"          # Console Sheeting Clip doc name (= clip_name)
_BARCODE       = "TEST_BDC_BARCODE_XYZ1"      # physical barcode (barcode_text)
_SPP_BATCH     = "TEST_BDC_C_26D08X99-1"
_NATIVE_BATCH  = "TEST-BDC-NATIVE-BATCH-001"
_BIN_BARCODE   = "TEST_BDC_BIN_BIN200"        # Console Blanking Bin name (= barcode_text)


def _ensure_fixtures():
    """Idempotent seed — item, sheeting clip, blanking bin, clip mapping."""
    # Console Item (compound)
    if not frappe.db.exists("Console Item", _ITEM_COMPOUND):
        frappe.get_doc({
            "doctype": "Console Item",
            "item_code": _ITEM_COMPOUND,
            "item_name": _ITEM_COMPOUND,
            "item_group": "Compound",
            "is_stock_item": 1,
            "has_batch_no": 1,
            "stock_uom": "Kg",
        }).insert(ignore_permissions=True, ignore_links=True)

    if not frappe.db.exists("Console Item", _ITEM_TO_PRODUCE):
        frappe.get_doc({
            "doctype": "Console Item",
            "item_code": _ITEM_TO_PRODUCE,
            "item_name": _ITEM_TO_PRODUCE,
            "item_group": "Mat",
            "is_stock_item": 1,
            "stock_uom": "Nos",
        }).insert(ignore_permissions=True, ignore_links=True)

    if not frappe.db.exists("Console BOM", _BOM_NAME):
        frappe.get_doc({
            "doctype": "Console BOM",
            "ops_name": _BOM_NAME,
            "item": _ITEM_TO_PRODUCE,
            "is_active": 1,
            "is_active_bom": 1,
        }).insert(ignore_permissions=True, ignore_links=True)

    frappe.db.delete("Console BOM Item", {"parent": _BOM_NAME})
    frappe.get_doc({
        "doctype": "Console BOM Item",
        "parent": _BOM_NAME,
        "parenttype": "Console BOM",
        "parentfield": "bom_items",
        "item_code": _ITEM_COMPOUND,
        "qty": 1,
        "uom": "Kg",
    }).insert(ignore_permissions=True, ignore_links=True)

    # Console Sheeting Clip (clip_name = doc name; barcode_text = physical barcode)
    if not frappe.db.exists("Console Sheeting Clip", _CLIP_NAME):
        frappe.get_doc({
            "doctype": "Console Sheeting Clip",
            "clip_name": _CLIP_NAME,
            "barcode_text": _BARCODE,
            "is_active": 1,
        }).insert(ignore_permissions=True)

    # Console Blanking Bin (autoname=field:barcode_text → name=barcode)
    if not frappe.db.exists("Console Blanking Bin", _BIN_BARCODE):
        frappe.get_doc({
            "doctype": "Console Blanking Bin",
            "barcode_text": _BIN_BARCODE,
            "bin_weight": 2.5,
            "is_active": 1,
        }).insert(ignore_permissions=True)

    frappe.db.commit()


def _seed_active_clip_mapping(qty=10.0):
    """Create / refresh an active Console Item Clip Mapping for the test clip."""
    _tear_down_clip_mapping()
    doc = frappe.get_doc({
        "doctype": "Console Item Clip Mapping",
        "sheeting_clip": _CLIP_NAME,
        "compound": _ITEM_COMPOUND,
        "spp_batch_number": _SPP_BATCH,
        "qty": qty,
        "is_retired": 0,
        "reference_id": "TEST-BDC-SETUP",
    })
    doc.insert(ignore_permissions=True)
    frappe.db.commit()
    return doc.name


def _tear_down_clip_mapping():
    for name in frappe.db.get_all(
        "Console Item Clip Mapping",
        filters={"sheeting_clip": _CLIP_NAME},
        pluck="name",
    ):
        frappe.delete_doc("Console Item Clip Mapping", name, ignore_permissions=True, force=True)
    frappe.db.commit()


def _tear_down_bin_mapping():
    for name in frappe.db.get_all(
        "Console Item Bin Mapping",
        filters={"blanking__bin": _BIN_BARCODE},
        pluck="name",
    ):
        frappe.delete_doc("Console Item Bin Mapping", name, ignore_permissions=True, force=True)
    frappe.db.commit()


def _seed_sheeting_stock(qty=10.0):
    frappe.db.delete("Console Stock Cache", {"item_code": _ITEM_COMPOUND, "batch_no": _NATIVE_BATCH})
    frappe.get_doc({
        "doctype": "Console Stock Cache",
        "item_code": _ITEM_COMPOUND,
        "item_name": _ITEM_COMPOUND,
        "item_group": "Compound",
        "stock_uom": "Kg",
        "has_batch_no": 1,
        "warehouse": "Sheeting - SPP",
        "batch_no": _NATIVE_BATCH,
        "spp_batch_no": _SPP_BATCH,
        "mix_barcode": _SPP_BATCH,
        "actual_qty": qty,
        "available_qty": qty,
        "projected_qty": qty,
    }).insert(ignore_permissions=True)
    frappe.db.commit()


def _tear_down_sheeting_stock():
    frappe.db.delete("Console Stock Cache", {"item_code": _ITEM_COMPOUND, "batch_no": _NATIVE_BATCH})
    frappe.db.commit()


# ─────────────────────────────────────────────────────────────────────────────
# Group 1 — validate_blanking_clip_barcode
# ─────────────────────────────────────────────────────────────────────────────
class TestValidateBlankingClipBarcode(FrappeTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        _ensure_fixtures()

    def setUp(self):
        _seed_active_clip_mapping(qty=10.0)

    def tearDown(self):
        _tear_down_clip_mapping()

    def test_valid_clip_returns_ok(self):
        """Scanning a valid clip barcode returns compound + batch + qty."""
        res = validate_blanking_clip_barcode(_BARCODE, _ITEM_TO_PRODUCE)
        self.assertTrue(res["ok"], res.get("error"))
        self.assertEqual(res["sheeting_clip"], _CLIP_NAME)
        self.assertEqual(res["compound"], _ITEM_COMPOUND)
        self.assertEqual(res["spp_batch_number"], _SPP_BATCH)
        self.assertAlmostEqual(res["qty"], 10.0)

    def test_unknown_barcode_returns_error(self):
        """Non-existent barcode returns ok=False."""
        res = validate_blanking_clip_barcode("BARCODE_DOES_NOT_EXIST", _ITEM_TO_PRODUCE)
        self.assertFalse(res["ok"])
        self.assertIn("Invalid clip barcode", res["error"])

    def test_retired_clip_returns_error(self):
        """Retired clip mapping returns ok=False."""
        mapping_name = frappe.db.get_value(
            "Console Item Clip Mapping", {"sheeting_clip": _CLIP_NAME}, "name"
        )
        frappe.db.set_value("Console Item Clip Mapping", mapping_name, "is_retired", 1)
        frappe.db.commit()

        res = validate_blanking_clip_barcode(_BARCODE, _ITEM_TO_PRODUCE)
        self.assertFalse(res["ok"])
        self.assertIn("retired", res["error"].lower())

    def test_wrong_item_to_produce_returns_bom_error(self):
        res = validate_blanking_clip_barcode(_BARCODE, "WRONG-MAT")
        self.assertFalse(res["ok"])
        self.assertIn("BOM", res["error"])


# ─────────────────────────────────────────────────────────────────────────────
# Group 2 — validate_blanking_bin_barcode
# ─────────────────────────────────────────────────────────────────────────────
class TestValidateBlankingBinBarcode(FrappeTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        _ensure_fixtures()

    def setUp(self):
        _tear_down_bin_mapping()

    def test_valid_free_bin_returns_ok(self):
        """Scanning a free bin returns bin_code + bin_weight."""
        res = validate_blanking_bin_barcode(_BIN_BARCODE)
        self.assertTrue(res["ok"], res.get("error"))
        self.assertEqual(res["bin_code"], _BIN_BARCODE)
        self.assertAlmostEqual(res["bin_weight"], 2.5)

    def test_unknown_bin_returns_error(self):
        res = validate_blanking_bin_barcode("BIN_DOES_NOT_EXIST")
        self.assertFalse(res["ok"])
        self.assertIn("Invalid bin barcode", res["error"])

    def test_in_use_bin_returns_error(self):
        """Bin with an active (non-retired) mapping is rejected."""
        frappe.get_doc({
            "doctype": "Console Item Bin Mapping",
            "compound": _ITEM_COMPOUND,
            "spp_batch_number": _SPP_BATCH,
            "blanking__bin": _BIN_BARCODE,
            "qty": 5.0,
            "is_retired": 0,
        }).insert(ignore_permissions=True)
        frappe.db.commit()

        res = validate_blanking_bin_barcode(_BIN_BARCODE)
        self.assertFalse(res["ok"])
        self.assertIn("already in use", res["error"])

    def tearDown(self):
        _tear_down_bin_mapping()


# ─────────────────────────────────────────────────────────────────────────────
# Group 3 — _write_bin_mappings_for_blanking_dc
# ─────────────────────────────────────────────────────────────────────────────
class TestWriteBinMappings(FrappeTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        _ensure_fixtures()

    def setUp(self):
        _tear_down_bin_mapping()

    def tearDown(self):
        _tear_down_bin_mapping()

    def _make_payload(self, net_weight=7.5):
        return {
            "context": {
                "items": [{
                    "bin_code": _BIN_BARCODE,
                    "compound": _ITEM_COMPOUND,
                    "spp_batch_number": _SPP_BATCH,
                    "net_weight": net_weight,
                    "sheeting_clip": _CLIP_NAME,
                }]
            }
        }

    def test_creates_bin_mapping(self):
        """New bin → Console Item Bin Mapping created with is_retired=0."""
        _write_bin_mappings_for_blanking_dc(self._make_payload(7.5), "TEST-BDC-REF-001")
        mapping = frappe.db.get_value(
            "Console Item Bin Mapping",
            {"blanking__bin": _BIN_BARCODE, "is_retired": 0},
            ["name", "qty", "compound"],
            as_dict=True,
        )
        self.assertIsNotNone(mapping)
        self.assertAlmostEqual(flt(mapping.qty), 7.5)
        self.assertEqual(mapping.compound, _ITEM_COMPOUND)

    def test_idempotent_on_retry(self):
        """Second call with same bin does NOT create a second mapping row."""
        _write_bin_mappings_for_blanking_dc(self._make_payload(7.5), "TEST-BDC-REF-001")
        _write_bin_mappings_for_blanking_dc(self._make_payload(7.5), "TEST-BDC-REF-001")
        count = len(frappe.db.get_all(
            "Console Item Bin Mapping",
            filters={"blanking__bin": _BIN_BARCODE, "is_retired": 0},
        ))
        self.assertEqual(count, 1)


# ─────────────────────────────────────────────────────────────────────────────
# Group 4 — _consume_clips_for_blanking_dc
# ─────────────────────────────────────────────────────────────────────────────
class TestConsumeClips(FrappeTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        _ensure_fixtures()

    def setUp(self):
        _seed_active_clip_mapping(qty=10.0)

    def tearDown(self):
        _tear_down_clip_mapping()

    def _make_payload(self, net_weight):
        return {
            "context": {
                "items": [{
                    "sheeting_clip": _CLIP_NAME,
                    "net_weight": net_weight,
                    "compound": _ITEM_COMPOUND,
                }]
            }
        }

    def _get_mapping(self):
        return frappe.db.get_value(
            "Console Item Clip Mapping",
            {"sheeting_clip": _CLIP_NAME},
            ["name", "qty", "is_retired"],
            as_dict=True,
        )

    def test_partial_consumption_reduces_qty(self):
        """net_weight < available → qty reduced, clip stays active."""
        _consume_clips_for_blanking_dc(self._make_payload(4.0), "TEST-BDC-CONSUME-001")
        mapping = self._get_mapping()
        self.assertAlmostEqual(flt(mapping.qty), 6.0)
        self.assertEqual(mapping.is_retired, 0)

    def test_full_consumption_retires_clip(self):
        """net_weight == available → qty=0, is_retired=1."""
        _consume_clips_for_blanking_dc(self._make_payload(10.0), "TEST-BDC-CONSUME-002")
        mapping = self._get_mapping()
        self.assertAlmostEqual(flt(mapping.qty), 0.0)
        self.assertEqual(mapping.is_retired, 1)

    def test_over_consumption_clamps_to_zero_and_retires(self):
        """net_weight > available → qty=0, is_retired=1 (no negative qty)."""
        _consume_clips_for_blanking_dc(self._make_payload(15.0), "TEST-BDC-CONSUME-003")
        mapping = self._get_mapping()
        self.assertAlmostEqual(flt(mapping.qty), 0.0)
        self.assertEqual(mapping.is_retired, 1)


# ─────────────────────────────────────────────────────────────────────────────
# Group 5 — Full chain payload shape
# ─────────────────────────────────────────────────────────────────────────────
class TestBDCPayloadShape(FrappeTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        _ensure_fixtures()

    def setUp(self):
        _seed_active_clip_mapping(qty=12.0)
        _tear_down_bin_mapping()

    def tearDown(self):
        _tear_down_clip_mapping()
        _tear_down_bin_mapping()

    def test_full_chain_writes_bin_and_consumes_clip(self):
        """Writing bin mapping + consuming clip in one sequence (simulates submit)."""
        payload = {
            "context": {
                "metadata": {"run_as": "test_operator", "produced_item": _ITEM_TO_PRODUCE},
                "item_to_produce": _ITEM_TO_PRODUCE,
                "items": [{
                    "sheeting_clip": _CLIP_NAME,
                    "compound": _ITEM_COMPOUND,
                    "spp_batch_number": _SPP_BATCH,
                    "bin_code": _BIN_BARCODE,
                    "bin_weight": 2.5,
                    "gross_weight": 9.0,
                    "net_weight": 6.5,
                    "item_to_produce": _ITEM_TO_PRODUCE,
                }]
            }
        }
        ref = "TEST-BDC-CHAIN-001"
        _write_bin_mappings_for_blanking_dc(payload, ref)
        _consume_clips_for_blanking_dc(payload, ref)

        # Bin mapping created
        bin_mapping = frappe.db.get_value(
            "Console Item Bin Mapping",
            {"blanking__bin": _BIN_BARCODE, "is_retired": 0},
            ["qty", "compound"],
            as_dict=True,
        )
        self.assertIsNotNone(bin_mapping)
        self.assertAlmostEqual(flt(bin_mapping.qty), 6.5)

        # Clip qty deducted (12.0 - 6.5 = 5.5, not retired)
        clip_mapping = frappe.db.get_value(
            "Console Item Clip Mapping",
            {"sheeting_clip": _CLIP_NAME},
            ["qty", "is_retired"],
            as_dict=True,
        )
        self.assertAlmostEqual(flt(clip_mapping.qty), 5.5)
        self.assertEqual(clip_mapping.is_retired, 0)

    def test_normalise_builds_ops_stock_transfer_rows(self):
        """Blanking DC consumes compound from Sheeting and moves it to PreForming."""
        _seed_sheeting_stock(qty=12.0)
        try:
            payload = _normalise_blanking_dc_entry_payload({
                "metadata": {
                    "process_code": "BLANKING_DC_ENTRY",
                    "reference_id": "TEST-BDC-NORMALISE-001",
                    "run_as": "test_operator",
                    "produced_item": _ITEM_TO_PRODUCE,
                },
                "item_to_produce": _ITEM_TO_PRODUCE,
                "items": [{
                    "sheeting_clip": _CLIP_NAME,
                    "compound": _ITEM_COMPOUND,
                    "spp_batch_number": _SPP_BATCH,
                    "bin_code": _BIN_BARCODE,
                    "bin_weight": 2.5,
                    "gross_weight": 9.0,
                    "net_weight": 6.5,
                    "item_to_produce": _ITEM_TO_PRODUCE,
                }]
            })
            stock_items = payload["stock_entry_data"]["items"]
            self.assertEqual(len(stock_items), 1)
            self.assertEqual(stock_items[0]["item_code"], _ITEM_COMPOUND)
            self.assertEqual(stock_items[0]["s_warehouse"], "Sheeting - SPP")
            self.assertEqual(stock_items[0]["t_warehouse"], "PreForming - SPP")
            self.assertEqual(stock_items[0]["batch_no"], _NATIVE_BATCH)
            self.assertAlmostEqual(flt(stock_items[0]["qty"]), 6.5)
        finally:
            _tear_down_sheeting_stock()

    def test_ops_payload_template_uses_normalised_blanking_items(self):
        """Persisted template must pass normalised Blanking DC Stock Entry rows to Ops."""
        _seed_sheeting_stock(qty=12.0)
        try:
            final_payload = build_transaction_payload({
                "metadata": {
                    "process_code": "BLANKING_DC_ENTRY",
                    "reference_id": "TEST-BDC-OPS-PAYLOAD-001",
                    "run_as": "test_operator",
                    "produced_item": _ITEM_TO_PRODUCE,
                },
                "item_to_produce": _ITEM_TO_PRODUCE,
                "items": [{
                    "sheeting_clip": _CLIP_NAME,
                    "compound": _ITEM_COMPOUND,
                    "spp_batch_number": _SPP_BATCH,
                    "bin_code": _BIN_BARCODE,
                    "bin_weight": 2.5,
                    "gross_weight": 9.0,
                    "net_weight": 6.5,
                    "item_to_produce": _ITEM_TO_PRODUCE,
                }]
            }, target_system="Ops")
            ops_step = next(step for step in final_payload["sequence"] if step["step_id"] == "ops_blanking_mt")
            stock_items = ops_step["params"]["items"]
            self.assertIsInstance(stock_items, list)
            self.assertEqual(stock_items[0]["s_warehouse"], "Sheeting - SPP")
            self.assertEqual(stock_items[0]["t_warehouse"], "PreForming - SPP")
        finally:
            _tear_down_sheeting_stock()
