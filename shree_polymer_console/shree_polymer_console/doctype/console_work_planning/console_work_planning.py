import frappe
from frappe.model.document import Document


class ConsoleWorkPlanning(Document):
	def apply_bridge_result(self, target, status, remote_name, detailed_err_val, captured_msg=None):
		"""Atomic per-leg update via frappe.db.set_value to avoid race when Ops + Legacy
		callbacks land near-simultaneously.
		"""
		field_prefix = 'ops' if target == 'Ops' else 'legacy'
		leg_status = 'Synced' if status == 'Success' else 'Failed'

		# 1. Atomic per-field write for THIS leg
		payload = {
			f'{field_prefix}_sync_status': leg_status,
			f'{field_prefix}_reference': remote_name,
			f'{field_prefix}_error_message': detailed_err_val,
		}
		
		frappe.db.set_value(self.doctype, self.name, payload, update_modified=False)

		# 2. Re-read BOTH legs from DB (atomic snapshot)
		row = frappe.db.get_value(
			self.doctype, self.name,
			['ops_sync_status', 'legacy_sync_status'],
			as_dict=True
		) or {}
		ops_st = row.get('ops_sync_status')
		legacy_st = row.get('legacy_sync_status')

		# 3. Aggregate
		if ops_st == 'Synced' and legacy_st == 'Synced':
			new_sync = 'Success'
		elif ops_st == 'Failed' or legacy_st == 'Failed':
			new_sync = 'Failed'
		elif ops_st == 'Synced' or legacy_st == 'Synced':
			new_sync = 'Partial'
		else:
			new_sync = 'Pending'

		set_payload = {'sync_status': new_sync}
		frappe.db.set_value(self.doctype, self.name, set_payload, update_modified=False)

		# 4. Self-heal: re-read final state from DB
		final = frappe.db.get_value(
			self.doctype, self.name,
			['ops_sync_status', 'legacy_sync_status', 'sync_status'],
			as_dict=True
		) or {}

		if (final.get('ops_sync_status') == 'Synced'
				and final.get('legacy_sync_status') == 'Synced'
				and final.get('sync_status') != 'Success'):
			frappe.db.set_value(
				self.doctype, self.name,
				'sync_status', 'Success', update_modified=False
			)

		frappe.db.commit()

	def _get_ops_results(self, captured_msg):
		"""Safely extract results from the Ops TransactionEngine response."""
		import json
		try:
			# The captured_msg here is actually the 'res' from execute_submission_step
			# which contains 'results' if successful.
			# Wait, let's check update_local_domain_record in api.py
			# It passes 'captured_msg' which is res.get("message", {})
			
			# We need to reach into the specific step result
			step_res = captured_msg.get("results", {}).get("create_work_planning", {})
			return step_res
		except Exception:
			return None

	def _sync_back_job_cards(self, ops_doc):
		"""Updates local child rows with Job Card IDs from the Ops document dict."""
		if not ops_doc or not ops_doc.get("items"):
			return
			
		ops_items = ops_doc.get("items")
		updated = False
		
		for local_row in self.items:
			# Match local row with Ops row
			# Identity parity: Lot Number + Item Code is our unique key
			match = next((item for item in ops_items if 
						 item.get("item") == local_row.item and 
						 item.get("lot_number") == local_row.lot_number), None)
			
			if match and match.get("job_card"):
				local_row.job_card = match.get("job_card")
				local_row.db_update()
				updated = True
				
		if updated:
			frappe.db.commit()
