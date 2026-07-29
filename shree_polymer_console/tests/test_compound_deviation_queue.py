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
from unittest.mock import patch

import frappe

from shree_polymer_console.shree_polymer_console.api import (
	_compound_reading_is_oor,
	_get_editable_deviation,
	update_compound_deviation,
	delete_compound_deviation,
)


class _FakeDeviation:
	def __init__(self, ops_sync_status="Pending", status="Rejected",
				 deviation_reason="orig", docstatus=1):
		self.ops_sync_status = ops_sync_status
		self.status = status
		self.deviation_reason = deviation_reason
		self.docstatus = docstatus
		self.comments = []

	def add_comment(self, kind, text):
		self.comments.append((kind, text))

	def cancel(self):
		self.docstatus = 2


class TestDeviationGuards(unittest.TestCase):
	"""Guarded CRUD: a deviation whose Ops leg has synced (stock moved) is
	immutable; verdict changes and voids require a reason."""

	def setUp(self):
		frappe.local.flags = frappe._dict()

	def test_locked_deviation_cannot_be_edited(self):
		locked = _FakeDeviation(ops_sync_status="Success")
		with patch("frappe.get_doc", return_value=locked):
			with self.assertRaises(Exception):
				_get_editable_deviation("DEV-1")

	def test_unlocked_deviation_is_editable(self):
		ok = _FakeDeviation(ops_sync_status="Pending")
		with patch("frappe.get_doc", return_value=ok):
			self.assertIs(_get_editable_deviation("DEV-2"), ok)

	def test_verdict_change_requires_reason(self):
		ok = _FakeDeviation(ops_sync_status="Pending", status="Rejected")
		with patch("frappe.get_doc", return_value=ok):
			with self.assertRaises(Exception):
				update_compound_deviation("DEV-3", new_status="Accepted", reason="")

	def test_void_requires_reason(self):
		with self.assertRaises(Exception):
			delete_compound_deviation("DEV-4", reason="  ")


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
