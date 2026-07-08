"""Guards: cloud Console must auto-populate the Work Plan Item Target row in
Console Device Settings.sync_configurations on next master sync, otherwise
the Console Work Plan Item Target mirror stays empty and the
ConsoleWorkPlanning rule-3 validate (Target Qty) throws for every item.
"""

import frappe
from frappe.tests.utils import FrappeTestCase

from shree_polymer_console.shree_polymer_console.sync_handler import (
	_ensure_qi_sync_config,
)


class TestEnsureWpitSyncConfig(FrappeTestCase):
	def setUp(self):
		self.settings = frappe.get_doc("Console Device Settings", "Console Device Settings")
		# Snapshot so tearDown can restore — production data must not drift.
		self._snapshot = [
			{
				"sync_doctype": c.sync_doctype,
				"is_enabled": c.is_enabled,
				"sync_priority": c.sync_priority,
			}
			for c in self.settings.sync_configurations
		]

	def tearDown(self):
		s = frappe.get_doc("Console Device Settings", "Console Device Settings")
		s.sync_configurations = []
		for row in self._snapshot:
			s.append("sync_configurations", row)
		s.save(ignore_permissions=True)
		frappe.db.commit()

	def _wpit_row(self, settings):
		return next(
			(c for c in settings.sync_configurations if c.sync_doctype == "Work Plan Item Target"),
			None,
		)

	def test_adds_wpit_when_missing(self):
		s = frappe.get_doc("Console Device Settings", "Console Device Settings")
		s.sync_configurations = [
			c for c in s.sync_configurations if c.sync_doctype != "Work Plan Item Target"
		]
		s.save(ignore_permissions=True)
		frappe.db.commit()

		self.assertIsNone(self._wpit_row(s), "precondition: row should be absent")

		_ensure_qi_sync_config(s)
		s.reload()

		row = self._wpit_row(s)
		self.assertIsNotNone(row, "Work Plan Item Target row was not added")
		self.assertEqual(int(row.is_enabled), 1)
		self.assertEqual(int(row.sync_priority), 30)

	def test_reenables_wpit_when_disabled(self):
		s = frappe.get_doc("Console Device Settings", "Console Device Settings")
		row = self._wpit_row(s)
		if not row:
			s.append("sync_configurations", {
				"sync_doctype": "Work Plan Item Target",
				"is_enabled": 0,
				"sync_priority": 30,
			})
		else:
			row.is_enabled = 0
		s.save(ignore_permissions=True)
		frappe.db.commit()

		_ensure_qi_sync_config(s)
		s.reload()

		row = self._wpit_row(s)
		self.assertIsNotNone(row)
		self.assertEqual(int(row.is_enabled), 1, "row was not re-enabled")
