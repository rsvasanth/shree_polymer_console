"""Regression tests — Work Planning Job Card → child-row mapping.

Guards the fix for the WP-2026-00136 corruption, where lines whose Ops BOM has
no operations were dropped from the Ops leg (valid_items became a filtered
subset of doc.items), and the returned Job Cards were then written back to
doc.items by the *valid* index — stapling each card onto the wrong row and
orphaning the trailing rows.

Asserts _map_jc_results_to_rows:
  (a) maps each Ops create_jc_{i} to the ORIGINAL doc.items row when lines were
      skipped (the exact WP-2026-00136 shape);
  (b) leaves skipped rows with no card;
  (c) differs from the old naive positional mapping (i -> doc.items[i]);
  (d) is the identity mapping on the common no-skip path;
  (e) tolerates missing / empty results without crashing.

Run via:
  bench --site sppconsole-staging.local run-tests \
    --module shree_polymer_console.shree_polymer_console.tests.test_wp_jobcard_mapping
"""

import unittest

from shree_polymer_console.shree_polymer_console.api import _map_jc_results_to_rows


class TestWorkPlanningJobCardMapping(unittest.TestCase):
    def test_maps_to_original_rows_when_lines_skipped(self):
        # WP-2026-00136 shape: 7 rows; T5036(idx2) + T9150(idx4) skipped.
        # valid rows -> original doc.items index [0, 1, 3, 5, 6].
        valid_row_indexes = [0, 1, 3, 5, 6]
        remote_results = {
            "create_jc_0": {"name": "MIXPO-JOB08127"},  # T5124 -> row 0
            "create_jc_1": {"name": "MIXPO-JOB08128"},  # T1604 -> row 1
            "create_jc_2": {"name": "MIXPO-JOB08129"},  # T5136 -> row 3
            "create_jc_3": {"name": "MIXPO-JOB08130"},  # T4012 TI -> row 5
            "create_jc_4": {"name": "MIXPO-JOB08131"},  # T2439 -> row 6
        }
        got = _map_jc_results_to_rows(valid_row_indexes, remote_results, n_doc_items=7)
        self.assertEqual(
            got,
            [(0, "MIXPO-JOB08127"), (1, "MIXPO-JOB08128"), (3, "MIXPO-JOB08129"),
             (5, "MIXPO-JOB08130"), (6, "MIXPO-JOB08131")],
        )

    def test_skipped_rows_get_no_card(self):
        mapping = dict(_map_jc_results_to_rows(
            [0, 1, 3, 5, 6],
            {f"create_jc_{i}": {"name": f"JC{i}"} for i in range(5)},
            n_doc_items=7,
        ))
        # T5136's card must be on row 3, not row 2 (T5036).
        self.assertEqual(mapping[3], "JC2")
        self.assertNotIn(2, mapping)  # T5036 skipped
        self.assertNotIn(4, mapping)  # T9150 skipped

    def test_differs_from_old_positional_bug(self):
        valid_row_indexes = [0, 1, 3, 5, 6]
        remote = {f"create_jc_{i}": {"name": f"JC{i}"} for i in range(5)}
        got = _map_jc_results_to_rows(valid_row_indexes, remote, 7)
        naive = [(i, remote[f"create_jc_{i}"]["name"]) for i in range(5)]
        self.assertNotEqual(naive, got)
        # The old bug put valid index 2's card on doc row 2 (T5036).
        self.assertEqual(dict(naive)[2], "JC2")
        self.assertNotEqual(dict(got).get(2), "JC2")

    def test_identity_mapping_on_no_skip_path(self):
        got = _map_jc_results_to_rows(
            [0, 1, 2],
            {"create_jc_0": {"name": "A"}, "create_jc_1": {"name": "B"}, "create_jc_2": {"name": "C"}},
            n_doc_items=3,
        )
        self.assertEqual(got, [(0, "A"), (1, "B"), (2, "C")])

    def test_missing_and_empty_results_are_tolerated(self):
        # Only one of two lines came back — the other is skipped, not crashed.
        self.assertEqual(_map_jc_results_to_rows([0, 1], {"create_jc_0": {"name": "A"}}, 2), [(0, "A")])
        self.assertEqual(_map_jc_results_to_rows([0], None, 1), [])
        # A row index beyond the child table is dropped defensively.
        self.assertEqual(_map_jc_results_to_rows([9], {"create_jc_0": {"name": "A"}}, 3), [])


if __name__ == "__main__":
    unittest.main()
