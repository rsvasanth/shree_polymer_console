# -*- coding: utf-8 -*-
# Copyright (c) 2026, Shree Polymer and contributors
# For license information, please see license.txt

from __future__ import unicode_literals
import frappe
from frappe.model.document import Document
from frappe.utils import flt
import uuid

class ConsoleSPPQCInspection(Document):
	def validate(self):
		# Audit-trail writes (api._safe_local_create) skip strict checks so a
		# partial Dash payload still leaves a diagnostic record.
		if self.flags.get("from_local_cache"):
			return

		# 1. Initialize Sync Fields
		self.process_code = "QUALITY_CONTROL"
		if not self.reference_id:
			self.reference_id = str(uuid.uuid4())
		if not self.submitted_by:
			self.submitted_by = frappe.session.user

		# 2. Strict Link Validations
		if not self.inspector:
			frappe.throw("Inspector ID is mandatory.")
		if not frappe.db.exists("Console Employee", self.inspector):
			frappe.throw(f"Inspector ID <b>{self.inspector}</b> is not a valid Employee.")
			
		if self.operator:
			if not frappe.db.exists("Console Employee", self.operator):
				frappe.throw(f"Operator ID <b>{self.operator}</b> is not a valid Employee.")

		if not self.item_code:
			frappe.throw("Item Code is mandatory.")
		if not frappe.db.exists("Console Item", self.item_code):
			frappe.throw(f"Item Code <b>{self.item_code}</b> does not exist.")

		# 3. Dynamic Warehouse Validation (Resolved at scan-time or validated at template level)
		if self.workstation and not frappe.db.exists("Console Workstation", self.workstation):
			frappe.throw(f"Workstation <b>{self.workstation}</b> is not valid.")
			
		if self.mould_reference and not frappe.db.exists("Console Asset", self.mould_reference):
			frappe.throw(f"Mould <b>{self.mould_reference}</b> is not valid.")

		# 4. Strict Template Gate
		template_name = frappe.db.get_value("Console SPP QC Template", {"item_code": self.item_code}, "name")
		if not template_name:
			frappe.throw(f"No active Quality Control Template found for Item <b>{self.item_code}</b>. Please configure the template on the Ops site first.")

		# 5. Quantity & Math Validation
		inspected = flt(self.total_inspected_qty)
		accepted = flt(self.total_accepted_qty)
		rejected = flt(self.total_rejected_qty)

		if inspected < 0:
			frappe.throw("Total Inspected Qty cannot be negative.")
		if accepted < 0:
			frappe.throw("Total Accepted Qty cannot be negative.")
		if rejected < 0:
			frappe.throw("Total Rejected Qty cannot be negative.")

		if inspected != accepted + rejected:
			frappe.throw(f"Validation Error: Total Inspected Qty ({inspected}) must equal the sum of Accepted Qty ({accepted}) and Rejected Qty ({rejected}).")

		# 6. Mould-specific Weight Conversions (Line, Patrol, Lot)
		if self.inspection_type in ("Line", "Patrol", "Lot"):
			# Resolve piece weight from mould spec if not already populated
			if self.mould_reference and not self.one_no_qty_equal_kgs:
				self.one_no_qty_equal_kgs = frappe.db.get_value(
					"Console Mould Specification", self.mould_reference, "one_no_qty_equal_kgs"
				)
			
			if self.one_no_qty_equal_kgs:
				self.total_rejected_qty_kg = flt(self.total_rejected_qty) * flt(self.one_no_qty_equal_kgs)
			else:
				self.total_rejected_qty_kg = 0.0
		else:
			self.one_no_qty_equal_kgs = 0.0
			self.total_rejected_qty_kg = 0.0

		# 7. Child Grid Parameter & Boundary Validation
		if not self.readings:
			frappe.throw("At least one quality inspection reading is required.")

		# Load template rules for lookup
		template = frappe.get_doc("Console SPP QC Template", template_name)
		param_map = {row.parameter: row for row in template.parameters}

		for row in self.readings:
			if row.parameter not in param_map:
				frappe.throw(f"Parameter <b>{row.parameter}</b> is not defined in the active QC Template for Item {self.item_code}.")
			
			# Backfill template boundaries to ensure data consistency
			t_param = param_map[row.parameter]
			row.nominal_value = t_param.nominal_value
			row.min_value = t_param.min_value
			row.max_value = t_param.max_value

			# Check range bounds
			if row.reading_value is None:
				frappe.throw(f"A reading value is required for Parameter <b>{row.parameter}</b>.")
			
			val = flt(row.reading_value)
			if t_param.min_value <= val <= t_param.max_value:
				row.reading_status = "Pass"
			else:
				row.reading_status = "Fail"

	def on_submit(self):
		"""
		Emits a log entry for the Bridge to track this transaction.
		"""
		if not self.reference_id:
			return

		# Ensure a Transaction Log exists for this submission
		if not frappe.db.exists("Console Transaction Log", {"reference_id": self.reference_id}):
			frappe.get_doc({
				"doctype": "Console Transaction Log",
				"reference_id": self.reference_id,
				"process_code": self.process_code,
				"status": "Pending",
				"target_system": self.target_system or "Both"
			}).insert(ignore_permissions=True)

	def on_cancel(self):
		"""
		Atomic rollback mechanism:
		Attempts to cancel the linked Stock Entry on Ops first.
		If downstream operations have consumed the stock or if the ledger is locked,
		ERPNext will throw an error, aborting the cancellation on the Console.
		Legacy cancellation is handled manually, so we bypass it.
		"""
		se_ref = self.stock_entry_reference or self.ops_reference
		if se_ref:
			# Check if shree_polymer_ops is installed locally (same-site mode)
			if "shree_polymer_ops" in frappe.get_installed_apps():
				try:
					# Directly load and cancel Stock Entry
					se_doc = frappe.get_doc("Stock Entry", se_ref)
					if se_doc.docstatus == 1:
						se_doc.cancel()
				except Exception as e:
					frappe.throw(
						f"Cannot cancel: Failed to cancel linked Stock Entry <b>{se_ref}</b> on Ops. "
						f"Error: {str(e)}"
					)
			else:
				# Cross-site mode: call Ops API via HTTP
				from shree_polymer_console.shree_polymer_console.stock_sync import call_ops_api
				try:
					call_ops_api(
						"frappe.client.cancel",
						doctype="Stock Entry",
						name=se_ref
					)
				except Exception as e:
					frappe.throw(
						f"Cannot cancel: Failed to cancel linked Stock Entry <b>{se_ref}</b> on Ops. "
						f"Error: {str(e)}"
					)

		# Revert Console Transaction Log status if it exists
		if self.reference_id:
			log_name = frappe.db.get_value("Console Transaction Log", {"reference_id": self.reference_id}, "name")
			if log_name:
				frappe.db.set_value("Console Transaction Log", log_name, "status", "Cancelled")

		# Update local sync fields to 'Cancelled'
		self.sync_status = "Cancelled"
		self.ops_sync_status = "Cancelled"
		frappe.db.set_value(self.doctype, self.name, {
			"sync_status": "Cancelled",
			"ops_sync_status": "Cancelled"
		}, update_modified=False)

	@frappe.whitelist()
	def apply_bridge_result(self, target, status, remote_name=None, error=None, *args, **kwargs):
		"""Atomic per-leg callback handling for background sync success/failure.
		"""
		field_prefix = 'ops' if target == 'Ops' else 'legacy'
		leg_status = 'Synced' if status == 'Success' else 'Failed'

		# Try to extract the generated Stock Entry name if present in results
		stock_entry_ref = None
		if target == 'Ops' and args:
			captured_msg = args[0]
			if isinstance(captured_msg, dict):
				results = captured_msg.get("results") or {}
				se_res = results.get("ops_rejection_stock_entry") or {}
				if isinstance(se_res, dict) and se_res.get("name"):
					stock_entry_ref = se_res.get("name")

		# 1. Atomic per-field write for THIS leg
		payload = {
			f'{field_prefix}_sync_status': leg_status,
			f'{field_prefix}_reference': remote_name,
			f'{field_prefix}_error_message': error,
		}
		if stock_entry_ref:
			payload['stock_entry_reference'] = stock_entry_ref
			payload[f'{field_prefix}_reference'] = stock_entry_ref

		frappe.db.set_value(self.doctype, self.name, payload, update_modified=False)

		# 2. Re-read BOTH legs from DB (atomic snapshot)
		row = frappe.db.get_value(
			self.doctype, self.name,
			['ops_sync_status', 'legacy_sync_status'],
			as_dict=True
		) or {}
		ops_st = row.get('ops_sync_status')
		legacy_st = row.get('legacy_sync_status')

		# 3. Aggregate sync status
		if ops_st == 'Synced' and legacy_st == 'Synced':
			new_sync = 'Success'
		elif ops_st == 'Failed' or legacy_st == 'Failed':
			new_sync = 'Failed'
		elif ops_st == 'Synced' or legacy_st == 'Synced':
			new_sync = 'Partial'
		else:
			new_sync = 'Pending'

		set_payload = {'sync_status': new_sync}
		if error:
			set_payload['error_log_summary'] = str(error).split('\n')[0][:140]
		frappe.db.set_value(self.doctype, self.name, set_payload, update_modified=False)

		# 4. Self-heal concurrent races
		final = frappe.db.get_value(
			self.doctype, self.name,
			['ops_sync_status', 'legacy_sync_status', 'sync_status', 'docstatus'],
			as_dict=True
		) or {}

		if (final.get('ops_sync_status') == 'Synced'
				and final.get('legacy_sync_status') == 'Synced'
				and final.get('sync_status') != 'Success'):
			frappe.db.set_value(
				self.doctype, self.name,
				'sync_status', 'Success', update_modified=False
			)
			final['sync_status'] = 'Success'

		# 5. Auto-submit when sync_status is Success and doc is still Draft
		if final.get('sync_status') == 'Success' and final.get('docstatus') == 0:
			fresh = frappe.get_doc(self.doctype, self.name)
			if fresh.docstatus == 0:
				try:
					fresh.submit()
				except Exception as e:
					frappe.log_error(
						f'Auto-submit failed for {fresh.name}: {e}',
						f'apply_bridge_result.{self.doctype}'
					)

		frappe.db.commit()
