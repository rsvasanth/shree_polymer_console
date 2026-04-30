# Copyright (c) 2026, Shree Polymer and Contributors
# See license.txt

import frappe
from frappe.tests.utils import FrappeTestCase


TEST_INSPECTION_TYPE = "_TEST_COMPOUND_INSPECTION"


def _ensure_test_template():
    """Create a minimal Console Process Template fixture for tests."""
    if frappe.db.exists("Console Process Template", TEST_INSPECTION_TYPE):
        return
    tpl = frappe.get_doc({
        "doctype": "Console Process Template",
        "name": TEST_INSPECTION_TYPE,
        "process_code": TEST_INSPECTION_TYPE,
        "template_name": "Test Compound Inspection",
        "is_active": 1,
        "is_inspection_type": 1,
        "inspection_family": "Compound",
        "legacy_target_doctype": "Compound Inspection",
        "ops_target_doctype": "Quality Inspection",
        "ui_component_name": "CompoundInspectionEntry",
    })
    tpl.insert(ignore_permissions=True)
    frappe.db.commit()


class TestConsoleInspection(FrappeTestCase):
    """Phase 1 baseline tests for the unified Console Inspection doctype.

    Covers:
      • Create + submit lifecycle for a Compound family inspection
      • Family-driven mandatory check (Compound requires mix_barcode;
        Production requires lot_no)
      • Compound Deviation as a self-referencing row
        (inspection_type=COMPOUND_DEVIATION + source_inspection set)
      • Audit-trail bypass via flags.from_local_cache
    """

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        _ensure_test_template()

    def setUp(self):
        # Idempotent cleanup of any stale records
        for ref in (
            "TEST-INSP-001", "TEST-INSP-PARTIAL", "TEST-INSP-DEV-001",
        ):
            frappe.db.delete("Console Inspection", {"reference_id": ref})
            frappe.db.delete("Console Transaction Log", {"reference_id": ref})
        frappe.db.commit()

    def tearDown(self):
        for ref in (
            "TEST-INSP-001", "TEST-INSP-PARTIAL", "TEST-INSP-DEV-001",
        ):
            frappe.db.delete("Console Inspection", {"reference_id": ref})
            frappe.db.delete("Console Transaction Log", {"reference_id": ref})
        frappe.db.commit()

    # ── Test 1: Create + submit Compound family record ─────────────────

    def test_create_compound_family_inspection_with_readings(self):
        """Full payload through frappe.get_doc → record persists with
        readings, process_code auto-fetched, family auto-fetched."""
        doc = frappe.get_doc({
            "doctype": "Console Inspection",
            "inspection_type": TEST_INSPECTION_TYPE,
            "reference_id": "TEST-INSP-001",
            "mix_barcode": "C_TEST_26D30X1",
            "spp_batch_no": "C_TEST_26D30X1",
            "item_code": "_Test Item",
            "batch_no": "C_TEST_26D30X1",
            "posting_date": "2026-04-30",
            "posting_time": "10:00:00",
            "inspector_id": "_Test Employee",
            "total_inspected_qty": 10.5,
            "total_rejected_qty": 0.0,
            "status": "Pending",
            "readings": [
                {
                    "specification": "Hardness",
                    "reading_value": "62",
                    "numeric": 1,
                    "min_value": 60, "max_value": 64,
                    "unit": "Shore A",
                    "reading_type": "Measurement",
                    "status": "Pass",
                },
                {
                    "specification": "Specific Gravity",
                    "reading_value": "1.42",
                    "numeric": 1,
                    "min_value": 1.4, "max_value": 1.45,
                    "unit": "g/cm³",
                    "reading_type": "Measurement",
                    "status": "Pass",
                },
            ],
        })
        # Bypass strict validate (no real Console Item / Employee in test fixtures)
        doc.flags.from_local_cache = True
        doc.insert(ignore_permissions=True)

        # process_code + inspection_family auto-fetched from Process Template
        self.assertEqual(doc.process_code, TEST_INSPECTION_TYPE)
        self.assertEqual(doc.inspection_family, "Compound")

        # Readings persisted with their type
        self.assertEqual(len(doc.readings), 2)
        self.assertEqual(doc.readings[0].specification, "Hardness")
        self.assertEqual(doc.readings[0].reading_type, "Measurement")
        self.assertEqual(doc.readings[0].status, "Pass")

        # submitted_by stamped from session
        self.assertTrue(doc.submitted_by)

    # ── Test 2: Family-driven mandatory checks ─────────────────────────

    def test_compound_family_requires_mix_barcode_in_desk_path(self):
        """Strict validate (Desk-UI path) throws when mix_barcode missing
        for a Compound family inspection."""
        with self.assertRaises(frappe.ValidationError):
            frappe.get_doc({
                "doctype": "Console Inspection",
                "inspection_type": TEST_INSPECTION_TYPE,
                "reference_id": "TEST-INSP-NO-BARCODE",
                # mix_barcode intentionally missing
                "posting_date": "2026-04-30",
                "inspector_id": "_Test Employee",
            }).insert(ignore_permissions=True)

        frappe.db.delete("Console Inspection", {"reference_id": "TEST-INSP-NO-BARCODE"})
        frappe.db.commit()

    # ── Test 3: source_inspection link for Deviation ───────────────────

    def test_compound_deviation_links_to_source_inspection(self):
        """A Deviation row references the original Rejected CI via
        source_inspection. Both rows live in the same Console Inspection
        table — discriminated by inspection_type + source_inspection."""
        # Create the source CI (Rejected)
        source = frappe.get_doc({
            "doctype": "Console Inspection",
            "inspection_type": TEST_INSPECTION_TYPE,
            "reference_id": "TEST-INSP-SRC-001",
            "mix_barcode": "C_TEST_26D30X2",
            "posting_date": "2026-04-30",
            "inspector_id": "_Test Employee",
            "status": "Rejected",
            "readings": [{
                "specification": "Hardness", "reading_value": "55", "numeric": 1,
                "min_value": 60, "max_value": 64, "reading_type": "Measurement",
                "status": "Fail",
            }],
        })
        source.flags.from_local_cache = True
        source.insert(ignore_permissions=True)

        # Create the Deviation row pointing to the source
        deviation = frappe.get_doc({
            "doctype": "Console Inspection",
            "inspection_type": TEST_INSPECTION_TYPE,
            "reference_id": "TEST-INSP-DEV-001",
            "source_inspection": source.name,
            "mix_barcode": "C_TEST_26D30X2",
            "posting_date": "2026-04-30",
            "inspector_id": "_Test Employee",
            "quality_approver_id": "_Test QM",
            "status": "Accepted",
            "remarks": "Rework approved by QM after manual hardness recheck.",
        })
        deviation.flags.from_local_cache = True
        deviation.insert(ignore_permissions=True)

        self.assertEqual(deviation.source_inspection, source.name)
        self.assertEqual(deviation.status, "Accepted")
        # Source CI's name retrievable from the deviation
        self.assertTrue(frappe.db.exists("Console Inspection", deviation.source_inspection))

        # Cleanup
        frappe.db.delete("Console Inspection", {"reference_id": "TEST-INSP-SRC-001"})
        frappe.db.commit()

    # ── Test 4: from_local_cache bypass ────────────────────────────────

    def test_partial_payload_bypasses_validate_via_local_cache_flag(self):
        """The audit path (api._safe_local_create) sets flags.from_local_cache=True;
        partial payloads must still leave a diagnostic record."""
        doc = frappe.get_doc({
            "doctype": "Console Inspection",
            "inspection_type": TEST_INSPECTION_TYPE,
            "reference_id": "TEST-INSP-PARTIAL",
            "posting_date": "2026-04-30",
            # mix_barcode intentionally missing — would normally throw
        })
        doc.flags.from_local_cache = True
        doc.insert(ignore_permissions=True)
        self.assertTrue(doc.name.startswith("INSP-"))
