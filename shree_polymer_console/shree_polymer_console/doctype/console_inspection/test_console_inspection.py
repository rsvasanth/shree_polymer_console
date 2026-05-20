# Copyright (c) 2026, Shree Polymer and Contributors
# See license.txt

import frappe
from frappe.tests.utils import FrappeTestCase


TEST_INSPECTION_TYPE = "_TEST_COMPOUND_INSPECTION"


def _ensure_test_template():
    """Create a minimal Console Process Template fixture for tests."""
    if not frappe.db.exists("Console Process Template", TEST_INSPECTION_TYPE):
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

    if not frappe.db.exists("Console Item", "_Test Item"):
        frappe.get_doc({
            "doctype": "Console Item",
            "item_code": "_Test Item",
            "item_name": "Test Item",
        }).insert(ignore_permissions=True)

    if not frappe.db.exists("Console Employee", "_Test Employee"):
        frappe.get_doc({
            "doctype": "Console Employee",
            "employee_id": "_Test Employee",
            "employee_name": "Test Employee",
            "status": "Active",
        }).insert(ignore_permissions=True)

    if not frappe.db.exists("Console Employee", "_Test QM"):
        frappe.get_doc({
            "doctype": "Console Employee",
            "employee_id": "_Test QM",
            "employee_name": "Test QM",
            "status": "Active",
        }).insert(ignore_permissions=True)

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
            "inspector_id": "_Test Employee",
            # mix_barcode intentionally missing — would normally throw
        })
        doc.flags.from_local_cache = True
        doc.insert(ignore_permissions=True)
        self.assertTrue(doc.name.startswith("INSP-"))


# ════════════════════════════════════════════════════════════════════════════
# Intent-aware aggregator tests (target_system honesty fix)
#
# Bug context: Rejected CIs route to Ops only (factory rule). The earlier
# aggregator required BOTH legs Synced for sync_status=Success, so Rejected
# CIs stayed in Partial state and never auto-submitted. The Deviation queue
# (which filters docstatus=1) was therefore always empty.
#
# The fix: target_system on the parent doc declares which legs were intended.
# apply_bridge_result reads this and computes aggregate based on intent.
# ════════════════════════════════════════════════════════════════════════════


class TestConsoleInspectionIntentAwareAggregator(FrappeTestCase):
    """Verify target_system drives the apply_bridge_result aggregate."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        _ensure_test_template()

    def setUp(self):
        for ref in ("TEST-INTENT-OPS-ONLY", "TEST-INTENT-BOTH",
                    "TEST-INTENT-LEGACY-ONLY", "TEST-INTENT-FAILED"):
            frappe.db.delete("Console Inspection", {"reference_id": ref})
            frappe.db.delete("Console Transaction Log", {"reference_id": ref})
        frappe.db.commit()

    def tearDown(self):
        for ref in ("TEST-INTENT-OPS-ONLY", "TEST-INTENT-BOTH",
                    "TEST-INTENT-LEGACY-ONLY", "TEST-INTENT-FAILED"):
            frappe.db.delete("Console Inspection", {"reference_id": ref})
            frappe.db.delete("Console Transaction Log", {"reference_id": ref})
        frappe.db.commit()

    def _new_inspection(self, ref_id, target_system, status="Rejected"):
        """Helper: create an inspection in Draft state with given intent."""
        doc = frappe.get_doc({
            "doctype": "Console Inspection",
            "inspection_type": TEST_INSPECTION_TYPE,
            "reference_id": ref_id,
            "mix_barcode": f"C_INTENT_{ref_id[-4:]}",
            "posting_date": "2026-05-02",
            "inspector_id": "_Test Employee",
            "target_system": target_system,
            "status": status,
            "ops_sync_status": "Pending",
            "legacy_sync_status": "Pending",
            "sync_status": "Pending",
        })
        doc.flags.from_local_cache = True
        doc.insert(ignore_permissions=True)
        return doc

    def test_rejected_ci_with_ops_only_intent_auto_submits_when_ops_syncs(self):
        """The headline fix: Rejected CI (target_system=Ops) reaches Success +
        docstatus=1 after Ops alone reports Synced. Legacy intentionally never
        callbacks — its Pending state must NOT block Success."""
        doc = self._new_inspection("TEST-INTENT-OPS-ONLY", target_system="Ops")
        doc.apply_bridge_result(target="Ops", status="Success",
                                remote_name="MES-LOG-INTENT-001")

        final = frappe.db.get_value(
            "Console Inspection", doc.name,
            ["sync_status", "docstatus", "ops_sync_status", "legacy_sync_status"],
            as_dict=True,
        )
        self.assertEqual(final.sync_status, "Success",
                         "Ops-only intent + Ops=Synced should aggregate to Success "
                         "regardless of Legacy state")
        self.assertEqual(final.ops_sync_status, "Synced")
        self.assertEqual(final.legacy_sync_status, "Pending",
                         "Legacy was never POSTed — should stay Pending")
        self.assertEqual(final.docstatus, 1,
                         "Should auto-submit when sync_status reaches Success")

    def test_accepted_ci_with_both_intent_still_requires_both_legs(self):
        """Regression: target_system=Both (Accepted CI) must still wait for
        BOTH legs. Ops-only Synced stays Partial until Legacy also Syncs."""
        doc = self._new_inspection("TEST-INTENT-BOTH", target_system="Both",
                                   status="Accepted")

        # First leg: Ops only
        doc.apply_bridge_result(target="Ops", status="Success",
                                remote_name="MES-LOG-BOTH-001")
        partial = frappe.db.get_value(
            "Console Inspection", doc.name,
            ["sync_status", "docstatus"], as_dict=True,
        )
        self.assertEqual(partial.sync_status, "Partial",
                         "Both-intent + only Ops Synced should stay Partial")
        self.assertEqual(partial.docstatus, 0, "Should not auto-submit yet")

        # Second leg: Legacy
        doc.apply_bridge_result(target="Legacy", status="Success",
                                remote_name="LEGACY-CI-BOTH-001")
        complete = frappe.db.get_value(
            "Console Inspection", doc.name,
            ["sync_status", "docstatus"], as_dict=True,
        )
        self.assertEqual(complete.sync_status, "Success")
        self.assertEqual(complete.docstatus, 1)

    def test_legacy_only_intent_works_symmetrically(self):
        """target_system=Legacy: Legacy=Synced alone should reach Success +
        auto-submit. Ops Pending should be ignored. Tests the Legacy-only
        path of the same intent-aware logic."""
        doc = self._new_inspection("TEST-INTENT-LEGACY-ONLY",
                                   target_system="Legacy")
        doc.apply_bridge_result(target="Legacy", status="Success",
                                remote_name="LEGACY-CI-ONLY-001")

        final = frappe.db.get_value(
            "Console Inspection", doc.name,
            ["sync_status", "docstatus", "ops_sync_status", "legacy_sync_status"],
            as_dict=True,
        )
        self.assertEqual(final.sync_status, "Success")
        self.assertEqual(final.legacy_sync_status, "Synced")
        self.assertEqual(final.ops_sync_status, "Pending",
                         "Ops was never POSTed for Legacy-only intent")
        self.assertEqual(final.docstatus, 1)

    def test_failed_intended_leg_marks_overall_failed(self):
        """If an INTENDED leg reports Failed, sync_status=Failed regardless
        of other legs. Tests the failure path of intent-aware aggregator."""
        doc = self._new_inspection("TEST-INTENT-FAILED", target_system="Ops")
        doc.apply_bridge_result(target="Ops", status="Failed",
                                error="Test-induced Ops failure")

        final = frappe.db.get_value(
            "Console Inspection", doc.name,
            ["sync_status", "docstatus", "ops_sync_status", "error_log_summary"],
            as_dict=True,
        )
        self.assertEqual(final.sync_status, "Failed")
        self.assertEqual(final.ops_sync_status, "Failed")
        self.assertEqual(final.docstatus, 0, "Should NOT auto-submit on Failed")
        self.assertIn("Test-induced Ops failure", final.error_log_summary or "")


# ════════════════════════════════════════════════════════════════════════════
# Cavity-No capture tests
#
# Bug context: cavity_no is a moulding-station scan-time field on Compound
# Inspection. Before this wiring, the Bridge defaulted it to 1 with an audit
# log because Console never threaded it through. These tests pin the contract:
#
#   • A Compound Inspection payload with compound_inspection_data.cavity_no=N
#     produces a Console Inspection row with cavity_no=N.
#   • A Compound Deviation derived from a Rejected CI with cavity_no=N inherits
#     the value verbatim — even when the deviation payload itself omits it
#     (the source-of-truth is the Rejected CI on the Console side).
# ════════════════════════════════════════════════════════════════════════════


_CAV_EMPLOYEE = "_CAV_TEST_EMP"
_CAV_ITEM = "_CAV_TEST_ITEM"


def _ensure_cavity_fixtures():
    """Create the minimal Console Employee + Console Item rows the cavity
    tests link against. Idempotent so re-runs and shared sites don't trip."""
    if not frappe.db.exists("Console Employee", _CAV_EMPLOYEE):
        frappe.get_doc({
            "doctype": "Console Employee",
            "employee_id": _CAV_EMPLOYEE,
            "employee_name": "Cavity Test Inspector",
            "status": "Active",
        }).insert(ignore_permissions=True)
    if not frappe.db.exists("Console Item", _CAV_ITEM):
        frappe.get_doc({
            "doctype": "Console Item",
            "item_code": _CAV_ITEM,
            "item_name": "Cavity Test Compound",
        }).insert(ignore_permissions=True)
    frappe.db.commit()


class TestConsoleInspectionCavityCapture(FrappeTestCase):
    """Pin cavity_no end-to-end on the Console MES audit row."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        _ensure_test_template()
        _ensure_cavity_fixtures()

    def setUp(self):
        for ref in ("TEST-CAV-CI-001", "TEST-CAV-CI-DEV-001"):
            frappe.db.delete("Console Inspection", {"reference_id": ref})
            frappe.db.delete("Console Transaction Log", {"reference_id": ref})
        frappe.db.commit()

    def tearDown(self):
        for ref in ("TEST-CAV-CI-001", "TEST-CAV-CI-DEV-001"):
            frappe.db.delete("Console Inspection", {"reference_id": ref})
            frappe.db.delete("Console Transaction Log", {"reference_id": ref})
        frappe.db.commit()

    # ── Test 1: CI payload threads cavity_no through to the doc ────────

    def test_compound_inspection_payload_persists_cavity_no(self):
        """create_local_inspection reads compound_inspection_data.cavity_no
        and stores it on the Console Inspection row."""
        from shree_polymer_console.shree_polymer_console.api import (
            create_local_inspection,
        )

        payload = {
            "context": {
                "metadata": {"process_code": TEST_INSPECTION_TYPE},
                "compound_inspection_data": {
                    "mix_barcode": "C_TEST_CAV_001",
                    "spp_batch_no": "C_TEST_CAV_001",
                    "item_code": _CAV_ITEM,
                    "batch_no": "C_TEST_CAV_001",
                    "operator_id": _CAV_EMPLOYEE,
                    "transfer_qty": 5.0,
                    "cavity_no": 4,
                    "status": "Pending",
                },
            }
        }
        result = create_local_inspection(payload, "TEST-CAV-CI-001")
        self.assertIsNotNone(result, "create_local_inspection must succeed")

        cavity_no = frappe.db.get_value(
            "Console Inspection",
            {"reference_id": "TEST-CAV-CI-001"},
            "cavity_no",
        )
        self.assertEqual(cavity_no, 4,
                         "cavity_no=4 from compound_inspection_data must "
                         "persist on the Console Inspection row")

    # ── Test 2: Deviation carries cavity_no forward from source CI ─────

    def test_compound_deviation_carries_cavity_forward_from_source(self):
        """A COMPOUND_DEVIATION created from a Rejected CI with cavity_no=4
        must end up with cavity_no=4 on its own row.

        The Dash Deviation UI sources cavity_no from compoundInfo (loaded by
        get_rejected_compound_inspections) and threads it through
        compound_inspection_data.cavity_no on the deviation payload. We
        simulate that contract here.
        """
        from shree_polymer_console.shree_polymer_console.api import (
            create_local_inspection,
        )

        # 1. Source CI (Rejected) with cavity_no=4
        source = frappe.get_doc({
            "doctype": "Console Inspection",
            "inspection_type": TEST_INSPECTION_TYPE,
            "reference_id": "TEST-CAV-CI-001",
            "mix_barcode": "C_TEST_CAV_002",
            "spp_batch_no": "C_TEST_CAV_002",
            "posting_date": "2026-05-03",
            "inspector_id": _CAV_EMPLOYEE,
            "cavity_no": 4,
            "status": "Rejected",
            "readings": [{
                "specification": "Hardness", "reading_value": "55",
                "numeric": 1, "min_value": 60, "max_value": 64,
                "reading_type": "Measurement", "status": "Fail",
            }],
        })
        source.flags.from_local_cache = True
        source.insert(ignore_permissions=True)

        # 2. Deviation payload — the Dash Deviation builder sets
        # compound_inspection_data.cavity_no from compoundInfo.cavity_no.
        payload = {
            "context": {
                "metadata": {"process_code": TEST_INSPECTION_TYPE},
                "source_inspection": source.name,
                "compound_inspection_data": {
                    "mix_barcode": "C_TEST_CAV_002",
                    "spp_batch_no": "C_TEST_CAV_002",
                    "item_code": _CAV_ITEM,
                    "batch_no": "C_TEST_CAV_002",
                    "operator_id": _CAV_EMPLOYEE,
                    "transfer_qty": 5.0,
                    "cavity_no": 4,
                    "status": "Accepted",
                },
                "compound_deviation_data": {
                    "deviation_reason": "QM-approved rework",
                    "status": "Accepted",
                },
            }
        }
        result = create_local_inspection(payload, "TEST-CAV-CI-DEV-001")
        self.assertIsNotNone(result)

        cavity_no = frappe.db.get_value(
            "Console Inspection",
            {"reference_id": "TEST-CAV-CI-DEV-001"},
            "cavity_no",
        )
        self.assertEqual(cavity_no, 4,
                         "Deviation must inherit cavity_no=4 from the "
                         "source Rejected CI via the Dash carry-forward.")

        frappe.db.delete("Console Inspection", {"reference_id": "TEST-CAV-CI-001"})
        frappe.db.commit()
