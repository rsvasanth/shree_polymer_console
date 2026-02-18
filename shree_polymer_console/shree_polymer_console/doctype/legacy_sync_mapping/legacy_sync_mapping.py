# Copyright (c) 2026, Shree Polymer and contributors
# For license information, please see license.txt

import frappe
from frappe.model.document import Document


class LegacySyncMapping(Document):
	@frappe.whitelist()
	def fetch_legacy_metadata(self):
		"""
		Call the Legacy Bridge API to fetch field metadata for the selected DocType.
		This allows the Console to suggest valid fields for mapping.
		"""
		import requests
		from shree_polymer_console.shree_polymer_console.oauth_client import build_legacy_bridge_headers
		
		settings = frappe.get_single("Console Device Settings")
		if not settings.legacy_bridge_url:
			frappe.throw(_("Legacy Bridge URL not configured in Console Device Settings"))
			
		if not self.legacy_doctype:
			frappe.throw(_("Please select a Legacy DocType first"))
			
		headers, _ = build_legacy_bridge_headers()
		url = f"{settings.legacy_bridge_url}/api/method/shree_polymer_legacy_bridge.sync_api.get_doctype_metadata"
		
		try:
			response = requests.get(
				url,
				headers=headers,
				params={"doctype_name": self.legacy_doctype},
				timeout=15
			)
			
			if response.status_code != 200:
				frappe.throw(_("Error from Legacy Bridge: {0}").format(response.text))
				
			data = response.json().get("message", {})
			fields = data.get("fields", [])
			
			# Cache fields in a hidden field or return for JS to handle
			return fields
			
		except Exception as e:
			frappe.log_error("fetch_legacy_metadata", frappe.get_traceback())
			frappe.throw(_("Failed to fetch metadata: {0}").format(str(e)))
