# Copyright (c) 2026, Shree Polymer and Contributors
# See license.txt

import frappe
from frappe.tests.utils import FrappeTestCase


_BCR_OPERATOR = "_BCR_TEST_OPERATOR"
_BCR_ITEM = "_BCR_TEST_ITEM"
_BCR_WAREHOUSE_FROM = "_BCR_TEST_WH_FROM"
_BCR_WAREHOUSE_TO = "_BCR_TEST_WH_TO"


def _ensure_bcr_fixtures():
    """Idempotent fixture setup for BCR tests.

    Creates the Console-namespaced masters the BCR doctype links to, plus
    a pair of Console Sheeting Clip + Console Item Clip Mapping rows the
    tests can scan.
    """
    if not frappe.db.exists("Console Employee", _BCR_OPERATOR):
        frappe.get_doc({
            "doctype": "Console Employee",
            "employee_id": _BCR_OPERATOR,
            "employee_name": "BCR Test Operator",
            "status": "Active",
        }).insert(ignore_permissions=True)

    if not frappe.db.exists("Console Item", _BCR_ITEM):
        frappe.get_doc({
            "doctype": "Console Item",
            "item_code": _BCR_ITEM,
            "item_name": "BCR Test Compound",
        }).insert(ignore_permissions=True)

    for wh in (_BCR_WAREHOUSE_FROM, _BCR_WAREHOUSE_TO):
        if not frappe.db.exists("Console Warehouse", wh):
            frappe.get_doc({
                "doctype": "Console Warehouse",
                "warehouse_name": wh,
            }).insert(ignore_permissions=True)

    frappe.db.commit()


def _make_clip_with_mapping(barcode, *, retired=False, qty=10.0):
    """Create a Console Sheeting Clip + Console Item Clip Mapping pair
    matching `barcode`. If `retired` is True, the mapping is already retired
    (so the validator should reject scans of this barcode)."""
    clip_name = frappe.db.get_value(
        "Console Sheeting Clip", {"barcode_text": barcode}, "name"
    )
    if not clip_name:
        clip = frappe.get_doc({
            "doctype": "Console Sheeting Clip",
            "clip_name": barcode,         # autoname=field:clip_name
            "barcode_text": barcode,
        }).insert(ignore_permissions=True)
        clip_name = clip.name

    mapping = frappe.get_doc({
        "doctype": "Console Item Clip Mapping",
        "compound": _BCR_ITEM,
        "sheeting_clip": clip_name,
        "is_retired": 1 if retired else 0,
        "spp_batch_number": f"SPP-{barcode}",
        "qty": qty,
    }).insert(ignore_permissions=True)
    frappe.db.commit()
    return clip_name, mapping.name


def _cleanup_clip_data(barcodes):
    """Clean up Console Sheeting Clip + Console Item Clip Mapping rows
    created by these tests. Idempotent."""
    for barcode in barcodes:
        clip_name = frappe.db.get_value(
            "Console Sheeting Clip", {"barcode_text": barcode}, "name"
        )
        if clip_name:
            frappe.db.delete("Console Item Clip Mapping", {"sheeting_clip": clip_name})
            frappe.db.delete("Console Sheeting Clip", {"name": clip_name})
    frappe.db.commit()


class TestConsoleBulkClipReleaseSchema(FrappeTestCase):
    """Schema-level invariants for the Bulk Clip Release doctype.

    Pins the Wave 2 alignment:
      - Required fields throw on missing input
      - Validate hook rejects empty released_clips
      - Validate hook rejects duplicate barcodes within one release
      - Validate hook rejects clips with retired mappings
      - Validate hook auto-recomputes total_qty
      - before_insert stamps process_code='BULK_CLIP_RELEASE'
    """

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        _ensure_bcr_fixtures()

    def setUp(self):
        for ref in ("TEST-BCR-001", "TEST-BCR-002", "TEST-BCR-003", "TEST-BCR-004"):
            frappe.db.delete("Console Bulk Clip Release", {"reference_id": ref})
            frappe.db.delete("Console Transaction Log", {"reference_id": ref})
        frappe.db.commit()
        self._scratch_barcodes = []

    def tearDown(self):
        for ref in ("TEST-BCR-001", "TEST-BCR-002", "TEST-BCR-003", "TEST-BCR-004"):
            frappe.db.delete("Console Bulk Clip Release", {"reference_id": ref})
            frappe.db.delete("Console Transaction Log", {"reference_id": ref})
        _cleanup_clip_data(self._scratch_barcodes)
        frappe.db.commit()

    # ── before_insert sets process_code ───────────────────────────────

    def test_before_insert_sets_process_code(self):
        """A doc without an explicit process_code gets BULK_CLIP_RELEASE."""
        barcode = "TEST-BCR-CLIP-PC-1"
        self._scratch_barcodes.append(barcode)
        clip, mapping = _make_clip_with_mapping(barcode)

        doc = frappe.get_doc({
            "doctype": "Console Bulk Clip Release",
            "reference_id": "TEST-BCR-001",
            "release_date": "2026-05-05",
            "released_from_warehouse": _BCR_WAREHOUSE_FROM,
            "released_to_warehouse": _BCR_WAREHOUSE_TO,
            "operator_id": _BCR_OPERATOR,
            "released_clips": [{
                "clip_barcode": barcode,
                "item_code": _BCR_ITEM,
                "batch_no": f"SPP-{barcode}",
                "qty": 10.0,
                "source_clip": clip,
                "mapping_name": mapping,
            }],
        }).insert(ignore_permissions=True)

        self.assertEqual(doc.process_code, "BULK_CLIP_RELEASE")
        self.assertTrue(doc.submitted_by, "submitted_by must be stamped")

    # ── validate: empty released_clips rejected ───────────────────────

    def test_validate_rejects_empty_released_clips(self):
        with self.assertRaises(frappe.ValidationError):
            frappe.get_doc({
                "doctype": "Console Bulk Clip Release",
                "reference_id": "TEST-BCR-002",
                "release_date": "2026-05-05",
                "released_from_warehouse": _BCR_WAREHOUSE_FROM,
                "released_to_warehouse": _BCR_WAREHOUSE_TO,
                "operator_id": _BCR_OPERATOR,
                "released_clips": [],
            }).insert(ignore_permissions=True)

    # ── validate: duplicate barcodes in one release rejected ──────────

    def test_validate_rejects_duplicate_barcodes(self):
        barcode = "TEST-BCR-CLIP-DUP-1"
        self._scratch_barcodes.append(barcode)
        clip, mapping = _make_clip_with_mapping(barcode)

        with self.assertRaises(frappe.ValidationError):
            frappe.get_doc({
                "doctype": "Console Bulk Clip Release",
                "reference_id": "TEST-BCR-003",
                "release_date": "2026-05-05",
                "released_from_warehouse": _BCR_WAREHOUSE_FROM,
                "released_to_warehouse": _BCR_WAREHOUSE_TO,
                "operator_id": _BCR_OPERATOR,
                "released_clips": [
                    {
                        "clip_barcode": barcode,
                        "item_code": _BCR_ITEM,
                        "batch_no": f"SPP-{barcode}",
                        "qty": 5.0,
                        "source_clip": clip,
                        "mapping_name": mapping,
                    },
                    {
                        "clip_barcode": barcode,  # SAME barcode — must be rejected
                        "item_code": _BCR_ITEM,
                        "batch_no": f"SPP-{barcode}",
                        "qty": 5.0,
                        "source_clip": clip,
                        "mapping_name": mapping,
                    },
                ],
            }).insert(ignore_permissions=True)

    # ── validate: retired mapping rejected ────────────────────────────

    def test_validate_rejects_already_retired_mapping(self):
        barcode = "TEST-BCR-CLIP-RET-1"
        self._scratch_barcodes.append(barcode)
        clip, retired_mapping = _make_clip_with_mapping(barcode, retired=True)

        with self.assertRaises(frappe.ValidationError):
            frappe.get_doc({
                "doctype": "Console Bulk Clip Release",
                "reference_id": "TEST-BCR-004",
                "release_date": "2026-05-05",
                "released_from_warehouse": _BCR_WAREHOUSE_FROM,
                "released_to_warehouse": _BCR_WAREHOUSE_TO,
                "operator_id": _BCR_OPERATOR,
                "released_clips": [{
                    "clip_barcode": barcode,
                    "item_code": _BCR_ITEM,
                    "batch_no": f"SPP-{barcode}",
                    "qty": 10.0,
                    "source_clip": clip,
                    # mapping_name omitted on purpose — validate path
                    # should look it up by source_clip and find no
                    # active mapping (the only one is retired).
                }],
            }).insert(ignore_permissions=True)

    # ── validate: total_qty auto-recomputed ───────────────────────────

    def test_validate_recomputes_total_qty(self):
        b1, b2 = "TEST-BCR-CLIP-TQ-1", "TEST-BCR-CLIP-TQ-2"
        self._scratch_barcodes.extend([b1, b2])
        c1, m1 = _make_clip_with_mapping(b1, qty=3.0)
        c2, m2 = _make_clip_with_mapping(b2, qty=7.0)

        doc = frappe.get_doc({
            "doctype": "Console Bulk Clip Release",
            "reference_id": "TEST-BCR-001",
            "release_date": "2026-05-05",
            "released_from_warehouse": _BCR_WAREHOUSE_FROM,
            "released_to_warehouse": _BCR_WAREHOUSE_TO,
            "operator_id": _BCR_OPERATOR,
            "total_qty": 999.0,  # Deliberately wrong — should be overwritten
            "released_clips": [
                {"clip_barcode": b1, "item_code": _BCR_ITEM, "batch_no": f"SPP-{b1}",
                 "qty": 3.0, "source_clip": c1, "mapping_name": m1},
                {"clip_barcode": b2, "item_code": _BCR_ITEM, "batch_no": f"SPP-{b2}",
                 "qty": 7.0, "source_clip": c2, "mapping_name": m2},
            ],
        }).insert(ignore_permissions=True)

        self.assertEqual(doc.total_qty, 10.0,
                         "total_qty must be recomputed from released_clips")


class TestValidateClipBarcodeHelper(FrappeTestCase):
    """Per-scan validate_clip_barcode helper from api.py.

    Pins the contract Dash relies on for instant scan-time feedback.
    """

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        _ensure_bcr_fixtures()

    def setUp(self):
        self._scratch_barcodes = []

    def tearDown(self):
        _cleanup_clip_data(self._scratch_barcodes)

    def test_returns_ok_for_valid_unscanned_clip(self):
        from shree_polymer_console.shree_polymer_console.api import validate_clip_barcode

        barcode = "TEST-VCB-OK-1"
        self._scratch_barcodes.append(barcode)
        clip, mapping = _make_clip_with_mapping(barcode, qty=12.5)

        result = validate_clip_barcode(barcode, draft_barcodes=[])
        self.assertTrue(result["ok"], f"expected ok=True, got {result}")
        self.assertEqual(result["source_clip"], clip)
        self.assertEqual(result["item_code"], _BCR_ITEM)
        self.assertEqual(result["spp_batch_no"], f"SPP-{barcode}")
        self.assertEqual(result["qty"], 12.5)
        self.assertEqual(result["mapping_name"], mapping)

    def test_rejects_unknown_barcode(self):
        from shree_polymer_console.shree_polymer_console.api import validate_clip_barcode

        result = validate_clip_barcode("NOT-A-REAL-BARCODE-zzz", draft_barcodes=[])
        self.assertFalse(result["ok"])
        self.assertIn("Invalid", result["error"])

    def test_rejects_already_retired(self):
        from shree_polymer_console.shree_polymer_console.api import validate_clip_barcode

        barcode = "TEST-VCB-RET-1"
        self._scratch_barcodes.append(barcode)
        _make_clip_with_mapping(barcode, retired=True)

        result = validate_clip_barcode(barcode, draft_barcodes=[])
        self.assertFalse(result["ok"])
        self.assertIn("already released", result["error"])

    def test_rejects_already_in_draft(self):
        from shree_polymer_console.shree_polymer_console.api import validate_clip_barcode

        barcode = "TEST-VCB-DRAFT-1"
        self._scratch_barcodes.append(barcode)
        _make_clip_with_mapping(barcode)

        # JSON-encoded draft list (matches how Dash will pass it)
        result = validate_clip_barcode(barcode, draft_barcodes=f'["{barcode}"]')
        self.assertFalse(result["ok"])
        self.assertIn("already scanned in this release", result["error"])

    def test_handles_python_list_draft_arg(self):
        """Tests can pass a Python list directly (no JSON encoding)."""
        from shree_polymer_console.shree_polymer_console.api import validate_clip_barcode

        barcode = "TEST-VCB-PYLIST-1"
        self._scratch_barcodes.append(barcode)
        _make_clip_with_mapping(barcode)

        result = validate_clip_barcode(barcode, draft_barcodes=[barcode])
        self.assertFalse(result["ok"])
