# -*- coding: utf-8 -*-
# Copyright (c) 2026, Shree Polymer and Contributors
# See license.txt
"""Unit tests for the Compound Deviation queue's out-of-range filter.

The Deviation queue lists only genuine reading failures. Maturation is a hard
gate at inspection time, so a Rejected inspection with all readings in range is
maturation noise and must be excluded. _compound_reading_is_oor is the pure
predicate that decides this per reading.
"""
from __future__ import unicode_literals

import unittest

from shree_polymer_console.shree_polymer_console.api import _compound_reading_is_oor


class TestCompoundReadingIsOOR(unittest.TestCase):
	def test_in_range_is_not_oor(self):
		self.assertFalse(_compound_reading_is_oor(
			{"reading_1": "70", "min_value": 68, "max_value": 72}))

	def test_above_max_is_oor(self):
		self.assertTrue(_compound_reading_is_oor(
			{"reading_1": "73", "min_value": 68, "max_value": 72}))

	def test_below_min_is_oor(self):
		self.assertTrue(_compound_reading_is_oor(
			{"reading_1": "1.20", "min_value": 1.27, "max_value": 1.31}))

	def test_boundary_values_are_not_oor(self):
		self.assertFalse(_compound_reading_is_oor(
			{"reading_1": "68", "min_value": 68, "max_value": 72}))
		self.assertFalse(_compound_reading_is_oor(
			{"reading_1": "72", "min_value": 68, "max_value": 72}))

	def test_non_numeric_reading_is_not_oor(self):
		self.assertFalse(_compound_reading_is_oor(
			{"reading_1": None, "min_value": 1, "max_value": 2}))
		self.assertFalse(_compound_reading_is_oor(
			{"reading_1": "", "min_value": 1, "max_value": 2}))

	def test_missing_bounds_do_not_trigger(self):
		# A one-sided spec still evaluates the side that exists.
		self.assertTrue(_compound_reading_is_oor(
			{"reading_1": "5", "min_value": None, "max_value": 4}))
		self.assertFalse(_compound_reading_is_oor(
			{"reading_1": "5", "min_value": None, "max_value": None}))


if __name__ == "__main__":
	unittest.main()
