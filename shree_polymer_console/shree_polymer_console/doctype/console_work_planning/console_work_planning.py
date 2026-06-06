import frappe
from frappe.model.document import Document
from frappe.utils import cint, flt, getdate


class ConsoleWorkPlanning(Document):
	"""Console-side Work Planning.

	Ports the business rules that previously lived only in the Ops
	`shree_polymer_ops/doctype/work_planning/work_planning.py` controller.
	Once Console owns these rules, the Ops doctype can be locked down
	(Task #12) and eventually retired.
	"""

	def validate(self):
		# Skip strict validation on the audit-trail write path used by
		# _safe_local_create — that path inserts a payload mirror, not a
		# fresh operator submission. Same pattern used by other Console
		# transactional doctypes (MBM, FBM, CD, ...).
		if self.flags.get("from_local_cache"):
			return

		# Rule 1 — shift_series required (carried from Ops; Dash should set it)
		if not self.shift_series:
			frappe.throw("Shift Series is not set on Work Planning.")

		# Rule 2 — shift_time required
		if not self.shift_time:
			frappe.throw("Shift Time is not set on Work Planning.")

		# Rule 5 — at least one item row
		if not self.items:
			frappe.throw("Please add at least one item row before saving.")

		# Rule 4 — duplicate-shift uniqueness
		# Only the base plan is unique per date + shift. Add-on plans are
		# expected to coexist with the submitted base plan for the same shift.
		if not cint(self.is_add_on) and self.date and self.shift_series:
			dup = frappe.db.get_value(
				self.doctype,
				{
					"date": getdate(self.date),
					"shift_series": self.shift_series,
					"is_add_on": 0,
					"name": ["!=", self.name],
					"docstatus": 1,
				},
				"name",
			)
			if dup:
				frappe.throw(
					f"Another submitted Work Planning {dup} already exists "
					f"for date {getdate(self.date)} and shift series "
					f"{self.shift_series}."
				)

		# Rule 3 — target qty lookup for every item
		# Each scanned item must have a non-zero target_qty configured in
		# Console Work Plan Item Target for the active shift_type. This is the
		# rule that historically lived in the Ops SQL query with the
		# `OR shift_type = self.shift_time` workaround; the Console version
		# can be clean now that Ops WPIT.shift_type is a Link to Shift Type.
		self._validate_target_qty()

	def _validate_target_qty(self):
		item_codes = [row.item for row in self.items if row.item]
		if not item_codes:
			return

		# Work Plan Item Target.shift_type holds the shift DURATION (e.g. "8:00:00"),
		# not the shift name. Resolve this plan's shift to its duration and match
		# on that (legacy `shift_type = self.shift_time` semantics).
		from shree_polymer_console.shree_polymer_console.api import resolve_shift_duration
		duration = resolve_shift_duration(
			shift_type=self.shift_type, shift_series=self.shift_series, start_time=self.shift_time)
		covered = frappe.db.sql(
			"""SELECT item
			   FROM `tabConsole Work Plan Item Target`
			   WHERE item IN %(items)s
			     AND shift_type = %(duration)s
			     AND target_qty > 0""",
			{
				"items": tuple(item_codes),
				"duration": duration or "",
			},
			pluck="item",
		)
		missing = sorted(set(item_codes) - set(covered or []))
		if missing:
			label_word = "item" if len(missing) == 1 else "items"
			frappe.throw(
				f"Target Qty is not configured for {label_word} "
				f"{', '.join(missing)} for shift type "
				f"{self.shift_type}. "
				f"Set it on Console Work Plan Item Target before "
				f"submitting Work Planning."
			)

	def on_cancel(self):
		# Rule 8 — cancel-safety
		# Don't allow cancel if any item's lot has already been consumed
		# downstream (Blank Bin Issue or Moulding Production Entry).
		# Matches the legacy Ops WorkPlanning.on_cancel semantics, ported to
		# the Console equivalents.
		if not self.items:
			return

		for row in self.items:
			lot = row.lot_number
			if not lot:
				continue

			bbi = frappe.db.get_value(
				"Console Blank Bin Issue",
				{"scan_production_lot": lot, "docstatus": 1},
				"name",
			)
			if bbi:
				frappe.throw(
					f"Cannot cancel Work Planning: lot {lot} is "
					f"already consumed by Blank Bin Issue {bbi}."
				)

			mpe = frappe.db.get_value(
				"Console Moulding Production Entry",
				{"scan_lot_number": lot, "docstatus": 1},
				"name",
			)
			if mpe:
				frappe.throw(
					f"Cannot cancel Work Planning: lot {lot} is "
					f"already consumed by Moulding Production Entry "
					f"{mpe}."
				)

	def apply_bridge_result(self, target, status, remote_name, detailed_err_val, captured_msg=None):
		"""Atomic per-leg update via frappe.db.set_value to avoid race when Ops + Legacy
		callbacks land near-simultaneously. Matches the 5-step canonical pattern used by
		MBM / FBM / Compound Deviation / BDE / BBI.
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

		frappe.db.set_value(self.doctype, self.name, {'sync_status': new_sync}, update_modified=False)

		# 4. Self-heal: residual aggregation race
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

		# 5. Auto-submit on full Success using a freshly-loaded doc.
		if final.get('sync_status') == 'Success' and final.get('docstatus') == 0:
			fresh = frappe.get_doc(self.doctype, self.name)
			if fresh.docstatus == 0:
				try:
					fresh.submit()
				except Exception as e:
					frappe.log_error(
						f'Auto-submit failed for {fresh.name}: {e}',
						f'apply_bridge_result.{self.doctype}',
					)

		frappe.db.commit()

	def _get_ops_results(self, captured_msg):
		"""Safely extract results from the Ops TransactionEngine response."""
		try:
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
			# Identity parity: Lot Number + Item Code is our unique key
			match = next(
				(item for item in ops_items if
				 item.get("item") == local_row.item and
				 item.get("lot_number") == local_row.lot_number),
				None,
			)
			if match and match.get("job_card"):
				local_row.job_card = match.get("job_card")
				local_row.db_update()
				updated = True

		if updated:
			frappe.db.commit()
