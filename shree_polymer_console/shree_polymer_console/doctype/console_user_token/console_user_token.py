# Copyright (c) 2026, Shree Polymer Products and contributors
# For license information, please see license.txt

import frappe
from frappe.model.document import Document


class ConsoleUserToken(Document):
	def before_save(self):
		# Auto-populate ERP site URL from device settings
		if not self.erp_site_url:
			settings = frappe.get_single("Console Device Settings")
			self.erp_site_url = settings.ops_site_url
