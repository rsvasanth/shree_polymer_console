import frappe
from frappe.model.document import Document


class ConsoleWorkPlanning(Document):
	def apply_bridge_result(self, target, status, remote_name, detailed_err_val, captured_msg=None):
		"""
		Handles the result of a sync operation.
		Updates parent status and captures Job Card IDs from Ops.
		"""
		if target == "Ops":
			self.ops_sync_status = "Synced" if status == "Success" else "Failed"
			self.ops_reference = remote_name
			self.ops_error_message = detailed_err_val if status == "Failed" else None
			
			if status == "Success" and captured_msg:
				# Extract results from TransactionEngine response
				results = self._get_ops_results(captured_msg)
				if results:
					self._sync_back_job_cards(results)
					self.job_card_wo = 1
					self.status = "Completed"
		else:
			self.legacy_sync_status = "Synced" if status == "Success" else "Failed"
			self.legacy_reference = remote_name
			self.legacy_error_message = detailed_err_val if status == "Failed" else None
			
		self.db_update()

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
