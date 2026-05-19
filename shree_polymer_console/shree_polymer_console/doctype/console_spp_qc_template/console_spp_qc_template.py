# -*- coding: utf-8 -*-
# Copyright (c) 2026, Shree Polymer and contributors
# For license information, please see license.txt

from __future__ import unicode_literals
import frappe
from frappe.model.document import Document

class ConsoleSPPQCTemplate(Document):
	def validate(self):
		self.validate_parameters()

	def validate_parameters(self):
		"""Ensure min_value, nominal_value, and max_value bounds are logically sound."""
		if not self.parameters:
			return
			
		for row in self.parameters:
			if row.min_value > row.max_value:
				frappe.throw(f"Parameter <b>{row.parameter}</b> has a Minimum Value ({row.min_value}) greater than its Maximum Value ({row.max_value}).")
			
			if row.nominal_value is not None:
				if not (row.min_value <= row.nominal_value <= row.max_value):
					frappe.msgprint(f"⚠️ Warning: Nominal Value ({row.nominal_value}) for Parameter <b>{row.parameter}</b> is outside the specified limits ({row.min_value} - {row.max_value}).")

