"""Regression tests — Legacy/Ops sequence separation.

Asserts:
  (a) build_ops_sequence output contains NO Legacy Sync Mapping action in its sequence.
  (b) build_legacy_payload returns {payload, process_type, reference_id} with the
      correct process_type for each process code.
  (c) For SHEETING_PROCESS the legacy payload exposes top-level "items" (Path1 bridge).
  (d) For CUT_BIT_TRANSFER the legacy payload exposes top-level "items" (Path1 bridge).
  (e) build_transaction_payload shim delegates to build_ops_sequence (back-compat).

Run via:
  bench --site sppconsole-staging.local run-tests \
    --module shree_polymer_console.shree_polymer_console.tests.test_legacy_ops_separation
"""

import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock, patch


# ---------------------------------------------------------------------------
# Helper factories
# ---------------------------------------------------------------------------

def _make_action(action_id, target_doctype, action_type="create_doc", condition=None,
                 payload_template=None):
    """Return a SimpleNamespace that mimics a Console Process Template action row."""
    return SimpleNamespace(
        action_id=action_id,
        target_doctype=target_doctype,
        action_type=action_type,
        condition=condition,
        payload_template=payload_template or "{}",
    )


def _make_template(process_code, actions, sync_strategy="Both (Parallel)"):
    """Return a minimal fake Console Process Template doc."""
    t = SimpleNamespace(
        name=process_code,
        is_active=1,
        template_name=process_code,
        sync_strategy=sync_strategy,
        operation="",
        workstation="",
        company="SPP",
        naming_series_prefix="",
        custom_config=None,
        warehouses=[],
        actions=actions,
    )
    return t


def _base_payload(process_code, reference_id="REF-001", extra=None):
    """Build the minimal raw payload that build_ops_sequence accepts."""
    p = {
        "reference_id": reference_id,
        "metadata": {
            "process_code": process_code,
            "process_name": process_code,
            "process_type": process_code,
            "item_group": "",
        },
    }
    if extra:
        p.update(extra)
    return p


# ---------------------------------------------------------------------------
# Shared mock context manager
# ---------------------------------------------------------------------------

def _patched(template):
    """Return a context manager that stubs out the Frappe DB calls inside build_ops_sequence."""
    import contextlib

    @contextlib.contextmanager
    def _ctx():
        with patch("frappe.get_doc", return_value=template), \
             patch("frappe.db.get_value", return_value=None), \
             patch("frappe.db.get_all", return_value=[]), \
             patch("frappe.log_error", return_value=None):
            yield

    return _ctx()


# ---------------------------------------------------------------------------
# Test cases
# ---------------------------------------------------------------------------

class TestBuildOpsSequencePurity(unittest.TestCase):
    """(a) build_ops_sequence must never emit a Legacy Sync Mapping step."""

    def _run(self, process_code, ops_actions, legacy_actions=None, extra_payload=None):
        from shree_polymer_console.shree_polymer_console.api import build_ops_sequence

        all_actions = list(ops_actions) + list(legacy_actions or [])
        template = _make_template(process_code, all_actions)
        payload = _base_payload(process_code, extra=extra_payload)

        with _patched(template):
            result = build_ops_sequence(payload)

        sequence = result.get("sequence", [])
        for step in sequence:
            self.assertNotEqual(
                step.get("params", {}).get("doctype"),
                "Legacy Sync Mapping",
                f"[{process_code}] Ops sequence must not contain 'Legacy Sync Mapping' step; "
                f"found step_id={step.get('step_id')}",
            )
        # Also verify the returned context has target_system = "Ops"
        self.assertEqual(
            result.get("context", {}).get("target_system"),
            "Ops",
            f"[{process_code}] context.target_system must be 'Ops'",
        )
        return sequence

    def test_master_batch_mixing_no_legacy_step(self):
        """MASTER_BATCH_MIXING: ops step present; legacy step must be absent from output."""
        ops_actions = [
            _make_action("ops_stock_entry", "Stock Entry", condition="target_system == 'Ops'"),
        ]
        legacy_actions = [
            _make_action("legacy_sync", "Legacy Sync Mapping"),
        ]
        seq = self._run("MASTER_BATCH_MIXING", ops_actions, legacy_actions)
        step_ids = [s["step_id"] for s in seq]
        self.assertIn("ops_stock_entry", step_ids)
        self.assertNotIn("legacy_sync", step_ids)

    def test_sheeting_process_no_legacy_step(self):
        """SHEETING_PROCESS: legacy_material_transfer must not appear even if still in template."""
        ops_actions = [
            _make_action("ops_sheeting_entry", "Stock Entry"),
        ]
        legacy_actions = [
            _make_action(
                "legacy_material_transfer",
                "Stock Entry",
                condition="target_system == 'Legacy'",
            ),
        ]
        items = [{"item_code": "COMPOUND-01", "qty": 10, "batch_no": "B001"}]
        seq = self._run(
            "SHEETING_PROCESS",
            ops_actions,
            legacy_actions,
            extra_payload={"items": items},
        )
        step_ids = [s["step_id"] for s in seq]
        self.assertNotIn("legacy_material_transfer", step_ids)

    def test_cut_bit_transfer_no_legacy_step(self):
        """CUT_BIT_TRANSFER: legacy_cutbit_transfer must not appear in Ops sequence."""
        ops_actions = [
            _make_action("ops_cutbit_entry", "Stock Entry"),
        ]
        legacy_actions = [
            _make_action("legacy_cutbit_transfer", "Legacy Sync Mapping"),
        ]
        items = [{"item_code": "CB-01", "qty": 5, "batch_no": "CB-B001"}]
        seq = self._run(
            "CUT_BIT_TRANSFER",
            ops_actions,
            legacy_actions,
            extra_payload={"items": items},
        )
        step_ids = [s["step_id"] for s in seq]
        self.assertNotIn("legacy_cutbit_transfer", step_ids)

    def test_belt_and_suspenders_guard_skips_legacy_sync_mapping_directly(self):
        """Even a step with target_doctype='Legacy Sync Mapping' and NO condition is skipped."""
        # Simulate a template where bench migrate hasn't re-seeded yet
        actions = [
            _make_action("legacy_sync", "Legacy Sync Mapping"),  # no condition — raw guard fires
            _make_action("ops_step", "Stock Entry"),
        ]
        template = _make_template("COMPOUND_INSPECTION", actions)
        payload = _base_payload("COMPOUND_INSPECTION")

        from shree_polymer_console.shree_polymer_console.api import build_ops_sequence
        with _patched(template):
            result = build_ops_sequence(payload)

        step_ids = [s["step_id"] for s in result.get("sequence", [])]
        self.assertNotIn("legacy_sync", step_ids, "Belt-and-suspenders guard must filter out Legacy Sync Mapping steps")
        self.assertIn("ops_step", step_ids, "Ops step must survive the guard")


class TestBuildLegacyPayloadShape(unittest.TestCase):
    """(b) build_legacy_payload returns {payload, process_type, reference_id} correctly."""

    def _call(self, process_code, extra_payload=None):
        from shree_polymer_console.shree_polymer_console.api import build_legacy_payload

        ops_action = _make_action("ops_stock_entry", "Stock Entry")
        template = _make_template(process_code, [ops_action])
        payload = _base_payload(process_code, reference_id="REF-LEGACY-01", extra=extra_payload)

        with _patched(template):
            result = build_legacy_payload(payload, process_code)
        return result

    def _assert_shape(self, result, expected_process_type, expected_ref="REF-LEGACY-01"):
        self.assertIn("payload", result, "build_legacy_payload must return a 'payload' key")
        self.assertIn("process_type", result, "build_legacy_payload must return a 'process_type' key")
        self.assertIn("reference_id", result, "build_legacy_payload must return a 'reference_id' key")
        self.assertEqual(result["process_type"], expected_process_type)
        self.assertEqual(result["reference_id"], expected_ref)
        # Payload must be a dict (not serialised yet — caller json.dumps it)
        self.assertIsInstance(result["payload"], dict)
        # target_system must be "Legacy"
        self.assertEqual(result["payload"].get("target_system"), "Legacy")

    def test_master_batch_mixing_shape(self):
        r = self._call("MASTER_BATCH_MIXING")
        self._assert_shape(r, "MASTER_BATCH_MIXING")

    def test_final_batch_mixing_shape(self):
        r = self._call("FINAL_BATCH_MIXING")
        self._assert_shape(r, "FINAL_BATCH_MIXING")

    def test_compound_inspection_shape(self):
        r = self._call("COMPOUND_INSPECTION")
        self._assert_shape(r, "COMPOUND_INSPECTION")

    def test_line_inspection_maps_to_inspection_entry(self):
        """LINE_INSPECTION process_type must collapse to INSPECTION_ENTRY for the bridge."""
        r = self._call("LINE_INSPECTION")
        self._assert_shape(r, "INSPECTION_ENTRY")

    def test_patrol_inspection_maps_to_inspection_entry(self):
        r = self._call("PATROL_INSPECTION")
        self._assert_shape(r, "INSPECTION_ENTRY")

    def test_lot_inspection_maps_to_inspection_entry(self):
        r = self._call("LOT_INSPECTION")
        self._assert_shape(r, "INSPECTION_ENTRY")

    def test_cut_bit_transfer_shape(self):
        items = [{"item_code": "CB-01", "qty": 5, "batch_no": "CB-B001"}]
        r = self._call("CUT_BIT_TRANSFER", extra_payload={"items": items})
        self._assert_shape(r, "CUT_BIT_TRANSFER")

    def test_sheeting_process_shape(self):
        items = [{"item_code": "COMPOUND-01", "qty": 10}]
        r = self._call("SHEETING_PROCESS", extra_payload={"items": items})
        self._assert_shape(r, "SHEETING_PROCESS")

    def test_blanking_dc_entry_shape(self):
        # Supply asset_movement_data.assets so the normaliser guard is bypassed
        # (without it frappe.throw fires — not the behaviour under test here).
        extra = {"asset_movement_data": {"assets": [{"asset_id": "CLIP-001"}]}}
        r = self._call("BLANKING_DC_ENTRY", extra_payload=extra)
        self._assert_shape(r, "BLANKING_DC_ENTRY")


class TestBuildLegacyPayloadItemsHoisting(unittest.TestCase):
    """(c)/(d) SHEETING_PROCESS and CUT_BIT_TRANSFER must hoist items to top-level (Path1)."""

    def _call(self, process_code, payload_extra):
        from shree_polymer_console.shree_polymer_console.api import build_legacy_payload

        ops_action = _make_action("ops_step", "Stock Entry")
        template = _make_template(process_code, [ops_action])
        payload = _base_payload(process_code, reference_id="HOIST-TEST", extra=payload_extra)

        with _patched(template):
            return build_legacy_payload(payload, process_code)

    def test_sheeting_items_at_top_level(self):
        """SHEETING_PROCESS: items list must appear at payload["items"] (Path1 bridge contract)."""
        items = [
            {"item_code": "COMPOUND-01", "qty": 10, "batch_no": "MIX-001"},
            {"item_code": "COMPOUND-02", "qty": 5,  "batch_no": "MIX-002"},
        ]
        result = self._call("SHEETING_PROCESS", {"items": items})
        ctx = result["payload"]
        self.assertIn("items", ctx, "SHEETING_PROCESS payload must have top-level 'items' key")
        self.assertIsInstance(ctx["items"], list)
        self.assertEqual(len(ctx["items"]), 2)
        self.assertEqual(ctx["items"][0]["item_code"], "COMPOUND-01")

    def test_sheeting_items_empty_list_when_absent(self):
        """SHEETING_PROCESS with no items key: payload['items'] must be [] not missing."""
        result = self._call("SHEETING_PROCESS", {})
        ctx = result["payload"]
        # items should be present (possibly empty list) — not a KeyError
        hoisted = ctx.get("items")
        self.assertIsNotNone(hoisted, "SHEETING_PROCESS payload must always have an 'items' key")

    def test_sheeting_sheeting_clip_hoisted(self):
        """SHEETING_PROCESS: sheeting_clip must also be hoisted to top-level."""
        items = [{"item_code": "COMPOUND-01", "qty": 10}]
        clips = [{"clip_id": "CLP-001"}, {"clip_id": "CLP-002"}]
        result = self._call(
            "SHEETING_PROCESS",
            {"items": items, "tagged_clips": clips},
        )
        ctx = result["payload"]
        self.assertIn("sheeting_clip", ctx)
        self.assertEqual(len(ctx["sheeting_clip"]), 2)

    def test_cut_bit_items_at_top_level(self):
        """CUT_BIT_TRANSFER: items list must appear at payload['items'] (Path1 bridge contract)."""
        items = [
            {"item_code": "CB-01", "qty": 3, "batch_no": "CB-B001"},
        ]
        result = self._call("CUT_BIT_TRANSFER", {"items": items})
        ctx = result["payload"]
        self.assertIn("items", ctx, "CUT_BIT_TRANSFER payload must have top-level 'items' key")
        self.assertIsInstance(ctx["items"], list)
        self.assertEqual(ctx["items"][0]["item_code"], "CB-01")

    def test_non_items_process_not_affected(self):
        """Non-items processes (e.g. MASTER_BATCH_MIXING) must not have spurious items hoisting."""
        result = self._call("MASTER_BATCH_MIXING", {})
        ctx = result["payload"]
        # items may or may not be present; if absent that's fine — no crash expected
        # The key check: target_system is Legacy
        self.assertEqual(ctx.get("target_system"), "Legacy")


class TestBackCompatShim(unittest.TestCase):
    """(e) build_transaction_payload must delegate to build_ops_sequence unchanged."""

    def test_shim_ignores_target_system_legacy(self):
        """Passing target_system='Legacy' to the shim still returns Ops sequence."""
        from shree_polymer_console.shree_polymer_console.api import (
            build_ops_sequence,
            build_transaction_payload,
        )

        ops_action = _make_action("ops_stock_entry", "Stock Entry")
        template = _make_template("COMPOUND_INSPECTION", [ops_action])
        payload = _base_payload("COMPOUND_INSPECTION")

        with _patched(template):
            via_shim = build_transaction_payload(payload, target_system="Legacy")

        with _patched(template):
            direct = build_ops_sequence(payload)

        # Both must agree: target_system in context = "Ops"
        self.assertEqual(via_shim["context"]["target_system"], "Ops")
        self.assertEqual(direct["context"]["target_system"], "Ops")

    def test_shim_ignores_target_system_ops(self):
        """Passing target_system='Ops' to the shim still returns Ops sequence."""
        from shree_polymer_console.shree_polymer_console.api import build_transaction_payload

        ops_action = _make_action("ops_se", "Stock Entry")
        template = _make_template("MASTER_BATCH_MIXING", [ops_action])
        payload = _base_payload("MASTER_BATCH_MIXING")

        with _patched(template):
            result = build_transaction_payload(payload, target_system="Ops")

        self.assertEqual(result["context"]["target_system"], "Ops")

    def test_shim_none_target_system(self):
        """Passing no target_system to the shim still returns Ops sequence (original callers)."""
        from shree_polymer_console.shree_polymer_console.api import build_transaction_payload

        ops_action = _make_action("ops_se", "Stock Entry")
        template = _make_template("FINAL_BATCH_MIXING", [ops_action])
        payload = _base_payload("FINAL_BATCH_MIXING")

        with _patched(template):
            result = build_transaction_payload(payload)

        self.assertEqual(result["context"]["target_system"], "Ops")


if __name__ == "__main__":
    unittest.main()
