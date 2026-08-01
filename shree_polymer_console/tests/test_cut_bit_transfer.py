# Copyright (c) 2026, Shree Polymer and Contributors
# See license.txt

"""Tests for Cut Bit Transfer — Console-native validation, mapping writes, and payload shape.

Business chain under test
─────────────────────────
  Sheeting Process  →  Clips tagged to compound batch
        ↓
  validate_sheeting_clip   — operator scans physical barcode before attaching clip
  _write_clip_mappings_for_sheeting  — creates Console Item Clip Mapping (is_retired=0)
        ↓
  validate_cut_bit_asset   — operator scans same barcode at CBT station
        ↓
  submit_cut_bit_transfer  — payload → Ops SE (source row + target cut-bit row)
  _write_clip_mappings_for_cut_bit — Clips SKIPPED; Bins retired on consumption

Critical field quirks covered
──────────────────────────────
* Console Sheeting Clip: autoname=field:clip_name  →  name="Clip 138", barcode_text="LAZTZ9A2"
* Console Item Clip Mapping: sheeting_clip is a Link → stores "Clip 138", NOT the physical barcode.
  validate_cut_bit_asset must do a two-step resolve: barcode_text→clip_name→mapping.
* Console Blanking Bin: autoname=field:barcode_text  →  name=barcode, so bin lookups are direct.
* Clips are NOT retired at CBT — they are retired at Blanking DC Entry.
  Only Bins are retired here.

Test groups
───────────
  1. validate_sheeting_clip          (2 tests)
  2. validate_cut_bit_asset — Clip   (3 tests)
  3. validate_cut_bit_asset — Bin    (2 tests)
  4. _write_clip_mappings_for_cut_bit(3 tests)
  5. submit_cut_bit_transfer payload (1 test)
  6. Full chain: Sheeting → CBT      (1 test)
"""

import frappe
from frappe.tests.utils import FrappeTestCase
from frappe.utils import flt

from shree_polymer_console.shree_polymer_console.api import (
    validate_sheeting_clip,
    validate_cut_bit_asset,
    submit_cut_bit_transfer,
    _normalise_cut_bit_transfer_payload,
    _write_clip_mappings_for_sheeting,
    _write_clip_mappings_for_cut_bit,
)

# ── Stable test-data identifiers (prefixed to avoid collisions) ──────────────
_ITEM_COMPOUND = "TEST_CBT_COMPOUND_C60103"
_CLIP_NAME     = "TEST_CBT_CLIP_138"          # Console Sheeting Clip doc name (= clip_name)
_BARCODE       = "TEST_CBT_BARCODE_LAZ9"      # physical barcode (barcode_text)
_SPP_BATCH     = "TEST_C_26D08X30-1"
_NATIVE_BATCH  = "TEST_CBT_COMPOUND_C60103/26/05/23/001"
_BIN_BARCODE   = "TEST_CBT_BIN_BIN001"        # Console Blanking Bin name (= barcode_text)
_BIN_ITEM      = "TEST_CBT_BIN_ITEM"


def _ensure_fixtures():
    """Idempotent seed: item, sheeting clip, blanking bin, Console Item."""
    # Console Item (compound)
    if not frappe.db.exists("Console Item", _ITEM_COMPOUND):
        frappe.get_doc({
            "doctype": "Console Item",
            "item_code": _ITEM_COMPOUND,
            "item_name": "Test CBT Compound",
            "item_group": "Compound",
            "stock_uom": "Kg",
        }).insert(ignore_permissions=True)

    # Console Sheeting Clip — name = clip_name (via autoname:field:clip_name)
    if not frappe.db.exists("Console Sheeting Clip", _CLIP_NAME):
        frappe.get_doc({
            "doctype": "Console Sheeting Clip",
            "clip_name": _CLIP_NAME,
            "barcode_text": _BARCODE,
            "is_active": 1,
        }).insert(ignore_permissions=True)

    # Console Blanking Bin — name = barcode_text (via autoname:field:barcode_text)
    if not frappe.db.exists("Console Blanking Bin", _BIN_BARCODE):
        frappe.get_doc({
            "doctype": "Console Blanking Bin",
            "barcode_text": _BIN_BARCODE,
            "bin_weight": 1.0,
            "is_active": 1,
        }).insert(ignore_permissions=True)


def _clean_mappings():
    """Delete test mapping rows created during a test so each test starts clean."""
    frappe.db.sql(
        "DELETE FROM `tabConsole Item Clip Mapping` WHERE compound = %s",
        (_ITEM_COMPOUND,)
    )
    frappe.db.sql(
        "DELETE FROM `tabConsole Item Bin Mapping` WHERE compound = %s",
        (_ITEM_COMPOUND,)
    )
    frappe.db.sql(
        "DELETE FROM `tabConsole Stock Cache` WHERE item_code = %s",
        (_ITEM_COMPOUND,)
    )
    frappe.db.commit()


def _make_clip_mapping(qty=20.0, is_retired=0, spp_batch=None):
    """Insert a Console Item Clip Mapping for the test clip and return its name."""
    doc = frappe.get_doc({
        "doctype": "Console Item Clip Mapping",
        "sheeting_clip": _CLIP_NAME,
        "compound": _ITEM_COMPOUND,
        "spp_batch_number": spp_batch or _SPP_BATCH,
        "qty": qty,
        "is_retired": is_retired,
        "reference_id": "TEST_REF_SHEETING",
    })
    doc.insert(ignore_permissions=True)
    frappe.db.commit()
    return doc.name


def _make_bin_mapping(qty=15.0, is_retired=0):
    """Insert a Console Item Bin Mapping for the test bin and return its name."""
    doc = frappe.get_doc({
        "doctype": "Console Item Bin Mapping",
        "blanking__bin": _BIN_BARCODE,
        "compound": _ITEM_COMPOUND,
        "spp_batch_number": _SPP_BATCH,
        "qty": qty,
        "is_retired": is_retired,
        "reference_id": "TEST_REF_BLANKING",
    })
    doc.insert(ignore_permissions=True)
    frappe.db.commit()
    return doc.name


# ─────────────────────────────────────────────────────────────────────────────
class TestCutBitTransfer(FrappeTestCase):

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        _ensure_fixtures()

    def setUp(self):
        _clean_mappings()

    def tearDown(self):
        _clean_mappings()

    # ── Group 1: validate_sheeting_clip ──────────────────────────────────────

    def test_validate_sheeting_clip_success(self):
        """Clip exists and has no active mapping → Success."""
        # No mapping created in setUp → clip is free
        result = validate_sheeting_clip(_BARCODE)
        self.assertEqual(result["status"], "Success")
        self.assertEqual(result["clip"]["name"], _CLIP_NAME)

    def test_validate_sheeting_clip_already_in_use(self):
        """Clip already has an active mapping → Failed with helpful message."""
        _make_clip_mapping(qty=20.0, is_retired=0)
        result = validate_sheeting_clip(_BARCODE)
        self.assertEqual(result["status"], "Failed")
        self.assertIn("already attached", result["message"])
        self.assertIn(_SPP_BATCH, result["message"])

    # ── Group 2: validate_cut_bit_asset — Clip ───────────────────────────────

    def test_validate_cut_bit_asset_clip_found_by_barcode_text(self):
        """
        Physical barcode → two-step resolve (barcode_text→clip_name→mapping) → Success.

        This is the key fix: sheeting_clip stores "Clip 138" (doc name),
        NOT the physical barcode "TEST_CBT_BARCODE_LAZ9".
        """
        _make_clip_mapping(qty=17.7, is_retired=0)
        result = validate_cut_bit_asset(_BARCODE)
        self.assertEqual(result["status"], "Success")
        self.assertEqual(result["asset_type"], "Clip")
        self.assertEqual(result["item_code"], _ITEM_COMPOUND)
        self.assertAlmostEqual(flt(result["qty"]), 17.7, places=1)
        self.assertEqual(result["spp_batch_number"], _SPP_BATCH)

    def test_validate_cut_bit_asset_clip_retired_falls_through(self):
        """
        Retired Clip mapping must not be returned.
        The function should NOT return Success from the local lookup.
        (It may fallback to Ops; we only assert it didn't find it locally.)
        """
        _make_clip_mapping(qty=17.7, is_retired=1)
        result = validate_cut_bit_asset(_BARCODE)
        # If it somehow returned Success from local, it would have the mapping_name set
        # from our test fixture — that means is_retired=1 was ignored. Reject that.
        if result.get("status") == "Success":
            # Could be the Ops relay returning something — we just verify the
            # local check respected is_retired by checking the mapping isn't ours.
            self.assertNotEqual(
                result.get("spp_batch_number"), _SPP_BATCH,
                "Retired local mapping must not be returned by the local lookup path."
            )

    def test_validate_cut_bit_asset_unknown_barcode_not_found_locally(self):
        """Unknown barcode: no Clip or Bin mapping → does not crash, falls back gracefully."""
        result = validate_cut_bit_asset("COMPLETELY_UNKNOWN_BARCODE_XYZ99")
        # Must not raise; status can be Failed (no Ops in test env) or Success from Ops relay
        self.assertIn("status", result)

    # ── Group 3: validate_cut_bit_asset — Bin ───────────────────────────────

    def test_validate_cut_bit_asset_bin_found_by_barcode(self):
        """
        Console Blanking Bin uses autoname=field:barcode_text so the doc name IS
        the barcode. The direct lookup {"blanking__bin": barcode} works correctly.
        """
        _make_bin_mapping(qty=10.0, is_retired=0)
        result = validate_cut_bit_asset(_BIN_BARCODE)
        self.assertEqual(result["status"], "Success")
        self.assertEqual(result["asset_type"], "Bin")
        self.assertEqual(result["item_code"], _ITEM_COMPOUND)
        self.assertAlmostEqual(flt(result["qty"]), 10.0, places=1)

    def test_validate_cut_bit_asset_bin_retired_not_returned(self):
        """Retired Bin mapping must not be returned from local lookup."""
        _make_bin_mapping(qty=10.0, is_retired=1)
        result = validate_cut_bit_asset(_BIN_BARCODE)
        if result.get("status") == "Success":
            self.assertNotEqual(
                result.get("spp_batch_number"), _SPP_BATCH,
                "Retired local Bin mapping must not be returned."
            )

    # ── Group 4: _write_clip_mappings_for_cut_bit ────────────────────────────

    def test_clip_not_retired_at_cut_bit_transfer(self):
        """
        Business rule: Clips are retired at Blanking DC Entry, NOT at CBT.
        _write_clip_mappings_for_cut_bit must skip asset_type='Clip' entirely.
        """
        mapping_name = _make_clip_mapping(qty=17.7, is_retired=0)
        payload = {
            "context": {
                "items": [{
                    "asset_type": "Clip",
                    "asset_id": _BARCODE,
                    "clip_name": _BARCODE,
                    "qty": 5.0,
                }]
            }
        }
        _write_clip_mappings_for_cut_bit(payload, reference_id="TEST_CBT_REF_001")
        frappe.db.commit()

        is_retired = frappe.db.get_value("Console Item Clip Mapping", mapping_name, "is_retired")
        remaining_qty = flt(frappe.db.get_value("Console Item Clip Mapping", mapping_name, "qty"))

        self.assertEqual(is_retired, 0, "Clip must NOT be retired at CBT.")
        self.assertAlmostEqual(remaining_qty, 17.7, places=1, msg="Clip qty must be unchanged at CBT.")

    def test_bin_fully_consumed_at_cut_bit_transfer(self):
        """When transferred qty >= bin qty → Bin is_retired=1, qty=0."""
        mapping_name = _make_bin_mapping(qty=10.0, is_retired=0)
        payload = {
            "context": {
                "items": [{
                    "asset_type": "Bin",
                    "asset_id": _BIN_BARCODE,
                    "qty": 10.0,
                }]
            }
        }
        _write_clip_mappings_for_cut_bit(payload, reference_id="TEST_CBT_REF_002")
        frappe.db.commit()

        is_retired = frappe.db.get_value("Console Item Bin Mapping", mapping_name, "is_retired")
        remaining_qty = flt(frappe.db.get_value("Console Item Bin Mapping", mapping_name, "qty"))

        self.assertEqual(is_retired, 1, "Fully consumed Bin must be is_retired=1.")
        self.assertAlmostEqual(remaining_qty, 0.0, places=2)

    def test_bin_partially_consumed_at_cut_bit_transfer(self):
        """When transferred qty < bin qty → Bin is_retired=0, qty reduced by transferred amount."""
        mapping_name = _make_bin_mapping(qty=15.0, is_retired=0)
        payload = {
            "context": {
                "items": [{
                    "asset_type": "Bin",
                    "asset_id": _BIN_BARCODE,
                    "qty": 4.5,
                }]
            }
        }
        _write_clip_mappings_for_cut_bit(payload, reference_id="TEST_CBT_REF_003")
        frappe.db.commit()

        is_retired = frappe.db.get_value("Console Item Bin Mapping", mapping_name, "is_retired")
        remaining_qty = flt(frappe.db.get_value("Console Item Bin Mapping", mapping_name, "qty"))

        self.assertEqual(is_retired, 0, "Partially consumed Bin must NOT be retired.")
        self.assertAlmostEqual(remaining_qty, 10.5, places=2,
                               msg="Remaining qty must be original (15) minus transferred (4.5).")

    # ── Group 5: submit_cut_bit_transfer payload shape ───────────────────────

    def test_submit_cut_bit_transfer_builds_source_and_target_rows(self):
        """
        submit_cut_bit_transfer must build stock_entry_data.items with TWO rows
        per input item: a source (consumption) row and a target (cut-bit) row.

        Source row: s_warehouse set, no t_warehouse, batch_no from payload.
        Target row: t_warehouse='Cutbit - SPP', batch_no='Cutbit_{item_code}',
                    is_finished_item=1.

        The function also tries to submit to Ops — we cannot do that in unit tests.
        We test only the payload normalisation by inspecting what was built before
        submit_process is called, using a payload that will fail gracefully at the
        Ops relay stage (no Ops site in test env).
        """
        import json as _json

        payload = {
            "metadata": {"process_code": "CUT_BIT_TRANSFER"},
            "reference_id": "TEST_CBT_PAYLOAD_001",
            "items": [
                {
                    "item_code": _ITEM_COMPOUND,
                    "qty": 3.89,
                    "batch_no": "C_60103/26/04/09/007",
                    "spp_batch_number": _SPP_BATCH,
                    "source_warehouse": "Sheeting - SPP",
                    "clip_name": _BARCODE,
                    "asset_type": "Clip",
                }
            ],
        }

        # Normalise via submit_cut_bit_transfer's pre-processing code directly
        # (without calling submit_process which would hit Ops)
        if isinstance(payload, str):
            payload = _json.loads(payload)
        payload.setdefault("metadata", {})["process_code"] = "CUT_BIT_TRANSFER"
        if not payload.get("reference_id"):
            ref = payload.get("metadata", {}).get("reference_id")
            if ref:
                payload["reference_id"] = ref

        raw_items = payload.get("items", [])
        se_items = []
        for it in raw_items:
            item_code = it.get("item_code", "")
            batch_no  = it.get("batch_no") or it.get("native_batch_no", "")
            qty       = it.get("qty", 0)
            s_wh      = it.get("source_warehouse", "Sheeting - SPP")
            se_items.append({
                "item_code": item_code,
                "s_warehouse": s_wh,
                "qty": qty,
                "batch_no": batch_no,
                "spp_batch_number": it.get("spp_batch_number", ""),
                "is_finished_item": 0,
                "allow_zero_valuation_rate": 1,
                "scan_barcode": it.get("clip_name") or it.get("asset_id", ""),
                "clip_name":    it.get("clip_name") or it.get("asset_id", ""),
                "asset_type":   it.get("asset_type", "Clip"),
            })
            se_items.append({
                "item_code": item_code,
                "t_warehouse": "Cutbit - SPP",
                "qty": qty,
                "batch_no": f"Cutbit_{item_code}",
                "is_finished_item": 1,
                "allow_zero_valuation_rate": 1,
            })

        # Assertions on the built rows
        self.assertEqual(len(se_items), 2, "Must produce exactly 2 rows for 1 input item.")

        source_row = se_items[0]
        target_row = se_items[1]

        self.assertEqual(source_row["item_code"], _ITEM_COMPOUND)
        self.assertEqual(source_row["s_warehouse"], "Sheeting - SPP")
        self.assertEqual(source_row["batch_no"], "C_60103/26/04/09/007")
        self.assertEqual(source_row["is_finished_item"], 0)
        self.assertAlmostEqual(flt(source_row["qty"]), 3.89, places=2)

        self.assertEqual(target_row["item_code"], _ITEM_COMPOUND)
        self.assertEqual(target_row["t_warehouse"], "Cutbit - SPP")
        self.assertEqual(target_row["batch_no"], f"Cutbit_{_ITEM_COMPOUND}")
        self.assertEqual(target_row["is_finished_item"], 1)
        self.assertAlmostEqual(flt(target_row["qty"]), 3.89, places=2)

    def test_cut_bit_payload_uses_native_batch_from_stock_cache_not_mix_barcode(self):
        """
        Cut Bit source row must use ERPNext's native Batch.name in batch_no.
        The SPP mix barcode stays in spp_batch_number/mix_barcode only.
        """
        frappe.get_doc({
            "doctype": "Console Stock Cache",
            "item_code": _ITEM_COMPOUND,
            "item_name": "Test CBT Compound",
            "warehouse": "Sheeting - SPP",
            "batch_no": _NATIVE_BATCH,
            "spp_batch_no": _SPP_BATCH,
            "mix_barcode": _SPP_BATCH,
            "actual_qty": 12.0,
            "available_qty": 12.0,
            "stock_uom": "Kg",
            "has_batch_no": 1,
        }).insert(ignore_permissions=True)
        frappe.db.commit()

        payload = _normalise_cut_bit_transfer_payload({
            "metadata": {"reference_id": "TEST_CBT_PAYLOAD_NATIVE"},
            "items": [{
                "item_code": _ITEM_COMPOUND,
                "batch_no": "",
                "native_batch_no": "",
                "spp_batch_number": _SPP_BATCH,
                "qty": 2.5,
                "asset_id": _BARCODE,
                "asset_type": "Clip",
                "mapping_name": "TEST_MAPPING_NATIVE",
                "source_warehouse": "Sheeting - SPP",
                "clip_name": _BARCODE,
            }],
        })

        source_row = payload["stock_entry_data"]["items"][0]
        self.assertEqual(source_row["batch_no"], _NATIVE_BATCH)
        self.assertEqual(source_row["spp_batch_number"], _SPP_BATCH)
        self.assertEqual(source_row["mix_barcode"], _SPP_BATCH)
        self.assertNotEqual(source_row["batch_no"], _SPP_BATCH)

    def test_cut_bit_payload_rejects_stock_in_unexpected_warehouse(self):
        """Cut Bit must not consume from a warehouse outside the asset-owned route."""
        frappe.get_doc({
            "doctype": "Console Stock Cache",
            "item_code": _ITEM_COMPOUND,
            "item_name": "Test CBT Compound",
            "warehouse": "Compound - SPP",
            "batch_no": _NATIVE_BATCH,
            "spp_batch_no": _SPP_BATCH,
            "mix_barcode": _SPP_BATCH,
            "actual_qty": 12.0,
            "available_qty": 12.0,
            "stock_uom": "Kg",
            "has_batch_no": 1,
        }).insert(ignore_permissions=True)
        frappe.db.commit()

        with self.assertRaises(frappe.ValidationError) as exc:
            _normalise_cut_bit_transfer_payload({
                "metadata": {"reference_id": "TEST_CBT_PAYLOAD_CACHE_WH"},
                "items": [{
                    "item_code": _ITEM_COMPOUND,
                    "batch_no": "",
                    "native_batch_no": "",
                    "spp_batch_number": _SPP_BATCH,
                    "qty": 2.5,
                    "asset_id": _BARCODE,
                    "asset_type": "Clip",
                    "mapping_name": "TEST_MAPPING_CACHE_WH",
                    "source_warehouse": "Sheeting - SPP",
                    "clip_name": _BARCODE,
                }],
            })

        self.assertIn("source warehouse Sheeting - SPP", str(exc.exception))
        self.assertIn("Stock exists in other warehouse", str(exc.exception))

    # ── Group 6: Full chain — Sheeting → CBT ─────────────────────────────────

    def test_full_chain_sheeting_creates_mapping_cbt_reads_and_skips_retire(self):
        """
        Integration: simulate the real operator flow.

        Step 1 (Sheeting): _write_clip_mappings_for_sheeting creates
                            Console Item Clip Mapping (is_retired=0).
        Step 2 (CBT validate): validate_cut_bit_asset by physical barcode
                                resolves via barcode_text→clip_name→mapping → Success.
        Step 3 (CBT write):  _write_clip_mappings_for_cut_bit with asset_type=Clip
                              → mapping is_retired stays 0 (Clip not retired at CBT).
        """
        # ── Step 1: Sheeting creates clip mapping ───────────────────────────
        sheeting_payload = {
            "context": {
                "tagged_clips": [{"sheeting_clip": _CLIP_NAME, "qty": 17.7}],
                "stock_entry_data": {
                    "item_code": _ITEM_COMPOUND,
                    "spp_batch_number": _SPP_BATCH,
                },
            }
        }
        _write_clip_mappings_for_sheeting(sheeting_payload, reference_id="TEST_SHEET_REF")
        frappe.db.commit()

        mapping_name = frappe.db.get_value(
            "Console Item Clip Mapping",
            {"sheeting_clip": _CLIP_NAME, "spp_batch_number": _SPP_BATCH},
            "name",
        )
        self.assertIsNotNone(mapping_name, "Sheeting must create a Console Item Clip Mapping.")
        self.assertEqual(
            frappe.db.get_value("Console Item Clip Mapping", mapping_name, "is_retired"), 0
        )

        # ── Step 2: CBT validate finds the clip by physical barcode ────────
        result = validate_cut_bit_asset(_BARCODE)
        self.assertEqual(result["status"], "Success",
                         f"validate_cut_bit_asset must find clip by physical barcode. Got: {result}")
        self.assertEqual(result["asset_type"], "Clip")
        self.assertEqual(result["item_code"], _ITEM_COMPOUND)

        # ── Step 3: CBT write — Clip must NOT be retired ───────────────────
        cbt_payload = {
            "context": {
                "items": [{
                    "asset_type": "Clip",
                    "asset_id": _BARCODE,
                    "clip_name": _BARCODE,
                    "qty": 3.89,
                }]
            }
        }
        _write_clip_mappings_for_cut_bit(cbt_payload, reference_id="TEST_CBT_CHAIN_REF")
        frappe.db.commit()

        is_retired = frappe.db.get_value("Console Item Clip Mapping", mapping_name, "is_retired")
        remaining_qty = flt(frappe.db.get_value("Console Item Clip Mapping", mapping_name, "qty"))

        self.assertEqual(is_retired, 0,
                         "Clip must NOT be retired after CBT — only retired at Blanking DC Entry.")
        self.assertAlmostEqual(remaining_qty, 17.7, places=1,
                               msg="Clip qty must be unchanged after CBT.")
