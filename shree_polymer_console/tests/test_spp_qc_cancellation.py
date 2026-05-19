# -*- coding: utf-8 -*-
import frappe
from frappe.tests.utils import FrappeTestCase
from unittest.mock import patch, MagicMock

class TestSPPQCCancellation(FrappeTestCase):
	def setUp(self):
		super(TestSPPQCCancellation, self).setUp()
		
		# Create test employee if not exists
		if not frappe.db.exists("Console Employee", "EMP-QC-001"):
			frappe.get_doc({
				"doctype": "Console Employee",
				"employee_id": "EMP-QC-001",
				"employee_name": "QC Inspector",
				"status": "Active"
			}).insert(ignore_permissions=True)

		# Create test item if not exists
		if not frappe.db.exists("Console Item", "ITEM-QC-001"):
			frappe.get_doc({
				"doctype": "Console Item",
				"item_code": "ITEM-QC-001",
				"item_name": "Test Item"
			}).insert(ignore_permissions=True)

		# Create template if not exists
		if not frappe.db.exists("Console SPP QC Template", {"item_code": "ITEM-QC-001"}):
			frappe.get_doc({
				"doctype": "Console SPP QC Template",
				"template_name": "ITEM-QC-001-QC",
				"item_code": "ITEM-QC-001",
				"parameters": [
					{
						"parameter": "Hardness",
						"min_value": 60,
						"max_value": 80,
						"nominal_value": 70
					}
				]
			}).insert(ignore_permissions=True)

	def test_on_cancel_without_ops_reference(self):
		"""Assert that cancellation proceeds smoothly if no ops reference is linked yet"""
		qc = frappe.get_doc({
			"doctype": "Console SPP QC Inspection",
			"inspection_type": "Lot",
			"lot_no": "LOT-001",
			"item_code": "ITEM-QC-001",
			"inspector": "EMP-QC-001",
			"status": "Accepted",
			"posting_date": "2026-05-19",
			"posting_time": "12:00:00",
			"total_inspected_qty": 100,
			"total_accepted_qty": 100,
			"total_rejected_qty": 0,
			"readings": [
				{
					"parameter": "Hardness",
					"reading_value": 70,
					"min_value": 60,
					"max_value": 80,
					"nominal_value": 70
				}
			]
		})
		qc.insert(ignore_permissions=True)
		qc.submit()
		
		# Cancel
		qc.cancel()
		self.assertEqual(qc.docstatus, 2)
		self.assertEqual(qc.sync_status, "Cancelled")

	def test_on_cancel_same_site_success(self):
		"""Assert that same-site cancellation cancels the linked Stock Entry successfully"""
		# Mock get_installed_apps to include shree_polymer_ops
		installed_apps = list(frappe.get_installed_apps())
		if "shree_polymer_ops" not in installed_apps:
			installed_apps.append("shree_polymer_ops")

		mock_se = MagicMock()
		mock_se.docstatus = 1

		# Patch get_installed_apps and get_doc dynamically
		original_get_doc = frappe.get_doc
		def mock_get_doc_fn(doctype, *args, **kwargs):
			if doctype == "Stock Entry":
				return mock_se
			return original_get_doc(doctype, *args, **kwargs)

		qc = frappe.get_doc({
			"doctype": "Console SPP QC Inspection",
			"inspection_type": "Lot",
			"lot_no": "LOT-001",
			"item_code": "ITEM-QC-001",
			"inspector": "EMP-QC-001",
			"status": "Accepted",
			"posting_date": "2026-05-19",
			"posting_time": "12:00:00",
			"total_inspected_qty": 100,
			"total_accepted_qty": 100,
			"total_rejected_qty": 0,
			"ops_reference": "STE-TEST-001",
			"stock_entry_reference": "STE-TEST-001",
			"readings": [
				{
					"parameter": "Hardness",
					"reading_value": 70,
					"min_value": 60,
					"max_value": 80,
					"nominal_value": 70
				}
			]
		})
		qc.insert(ignore_permissions=True)
		qc.submit()

		with patch('frappe.get_installed_apps', return_value=installed_apps):
			with patch('frappe.get_doc', side_effect=mock_get_doc_fn):
				with patch('frappe.db.exists', return_value=True):
					qc.cancel()
			
		mock_se.cancel.assert_called_once()
		self.assertEqual(qc.docstatus, 2)
		self.assertEqual(qc.sync_status, "Cancelled")

	def test_on_cancel_same_site_failure_blocks_console(self):
		"""Assert that if Same-Site Stock Entry cancellation throws an exception, local cancellation is blocked"""
		installed_apps = list(frappe.get_installed_apps())
		if "shree_polymer_ops" not in installed_apps:
			installed_apps.append("shree_polymer_ops")
		
		# Mock Stock Entry document that throws on cancel
		mock_se = MagicMock()
		mock_se.docstatus = 1
		mock_se.cancel.side_effect = Exception("Downstream Stock Consumed")

		original_get_doc = frappe.get_doc
		def mock_get_doc_fn(doctype, *args, **kwargs):
			if doctype == "Stock Entry":
				return mock_se
			return original_get_doc(doctype, *args, **kwargs)

		qc = frappe.get_doc({
			"doctype": "Console SPP QC Inspection",
			"inspection_type": "Lot",
			"lot_no": "LOT-001",
			"item_code": "ITEM-QC-001",
			"inspector": "EMP-QC-001",
			"status": "Accepted",
			"posting_date": "2026-05-19",
			"posting_time": "12:00:00",
			"total_inspected_qty": 100,
			"total_accepted_qty": 100,
			"total_rejected_qty": 0,
			"ops_reference": "STE-TEST-002",
			"stock_entry_reference": "STE-TEST-002",
			"readings": [
				{
					"parameter": "Hardness",
					"reading_value": 70,
					"min_value": 60,
					"max_value": 80,
					"nominal_value": 70
				}
			]
		})
		qc.insert(ignore_permissions=True)
		qc.submit()

		with patch('frappe.get_installed_apps', return_value=installed_apps):
			with patch('frappe.get_doc', side_effect=mock_get_doc_fn):
				with patch('frappe.db.exists', return_value=True):
					with self.assertRaises(frappe.ValidationError) as context:
						qc.cancel()

		self.assertIn("Failed to cancel linked Stock Entry", str(context.exception))

	@patch('shree_polymer_console.shree_polymer_console.stock_sync.call_ops_api')
	def test_on_cancel_cross_site_success(self, mock_call_ops_api):
		"""Assert that cross-site cancellation successfully calls Ops API"""
		installed_apps = [app for app in frappe.get_installed_apps() if app != "shree_polymer_ops"]
		mock_call_ops_api.return_value = {"status": "Success"}

		qc = frappe.get_doc({
			"doctype": "Console SPP QC Inspection",
			"inspection_type": "Lot",
			"lot_no": "LOT-001",
			"item_code": "ITEM-QC-001",
			"inspector": "EMP-QC-001",
			"status": "Accepted",
			"posting_date": "2026-05-19",
			"posting_time": "12:00:00",
			"total_inspected_qty": 100,
			"total_accepted_qty": 100,
			"total_rejected_qty": 0,
			"ops_reference": "STE-TEST-003",
			"stock_entry_reference": "STE-TEST-003",
			"readings": [
				{
					"parameter": "Hardness",
					"reading_value": 70,
					"min_value": 60,
					"max_value": 80,
					"nominal_value": 70
				}
			]
		})
		qc.insert(ignore_permissions=True)
		qc.submit()

		with patch('frappe.get_installed_apps', return_value=installed_apps):
			qc.cancel()

		mock_call_ops_api.assert_called_once_with(
			"frappe.client.cancel",
			doctype="Stock Entry",
			name="STE-TEST-003"
		)
		self.assertEqual(qc.docstatus, 2)
		self.assertEqual(qc.sync_status, "Cancelled")

	@patch('shree_polymer_console.shree_polymer_console.stock_sync.call_ops_api')
	def test_on_cancel_cross_site_failure_blocks_console(self, mock_call_ops_api):
		"""Assert that cross-site failure throws and keeps local document status as submitted"""
		installed_apps = [app for app in frappe.get_installed_apps() if app != "shree_polymer_ops"]
		mock_call_ops_api.side_effect = Exception("HTTP Timeout or Ledger Locked")

		qc = frappe.get_doc({
			"doctype": "Console SPP QC Inspection",
			"inspection_type": "Lot",
			"lot_no": "LOT-001",
			"item_code": "ITEM-QC-001",
			"inspector": "EMP-QC-001",
			"status": "Accepted",
			"posting_date": "2026-05-19",
			"posting_time": "12:00:00",
			"total_inspected_qty": 100,
			"total_accepted_qty": 100,
			"total_rejected_qty": 0,
			"ops_reference": "STE-TEST-004",
			"stock_entry_reference": "STE-TEST-004",
			"readings": [
				{
					"parameter": "Hardness",
					"reading_value": 70,
					"min_value": 60,
					"max_value": 80,
					"nominal_value": 70
				}
			]
		})
		qc.insert(ignore_permissions=True)
		qc.submit()

		with patch('frappe.get_installed_apps', return_value=installed_apps):
			with self.assertRaises(frappe.ValidationError) as context:
				qc.cancel()

		self.assertIn("Failed to cancel linked Stock Entry", str(context.exception))
