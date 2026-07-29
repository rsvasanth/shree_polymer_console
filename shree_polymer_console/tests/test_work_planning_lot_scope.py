# -*- coding: utf-8 -*-
# Copyright (c) 2026, Shree Polymer and Contributors
# See license.txt
"""Unit tests for the configurable Work Planning lot-number serial reset.

_work_planning_lot_scope builds the filter that selects which prior serials
share one running count. The reset period is configurable via Console SPP
Settings.work_planning_lot_reset; these DB-free tests lock each mode.
"""
from __future__ import unicode_literals

import datetime
import unittest

from shree_polymer_console.shree_polymer_console.api import _work_planning_lot_scope


class TestWorkPlanningLotScope(unittest.TestCase):
	DT = datetime.date(2026, 7, 29)

	def test_per_shift_is_default_scope(self):
		self.assertEqual(
			_work_planning_lot_scope("Per Shift", self.DT, "A"),
			{"posted_date": self.DT, "shift_series": "A"},
		)

	def test_unknown_mode_falls_back_to_per_shift(self):
		# A blank/legacy/garbage setting must never widen the scope silently.
		self.assertEqual(
			_work_planning_lot_scope("", self.DT, "A"),
			{"posted_date": self.DT, "shift_series": "A"},
		)

	def test_per_day_drops_shift_series(self):
		self.assertEqual(
			_work_planning_lot_scope("Per Day", self.DT, "A"),
			{"posted_date": self.DT},
		)

	def test_per_month_uses_calendar_month_range(self):
		self.assertEqual(
			_work_planning_lot_scope("Per Month", self.DT, "A"),
			{"posted_date": ["between", [datetime.date(2026, 7, 1),
										 datetime.date(2026, 7, 31)]]},
		)

	def test_never_is_unscoped(self):
		self.assertEqual(_work_planning_lot_scope("Never", self.DT, "A"), {})


if __name__ == "__main__":
	unittest.main()
