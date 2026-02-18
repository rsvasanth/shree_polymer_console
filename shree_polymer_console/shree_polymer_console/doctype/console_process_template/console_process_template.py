import frappe
import json
from frappe import _
from frappe.model.document import Document

class ConsoleProcessTemplate(Document):
	pass

@frappe.whitelist()
def push_template_to_legacy(template_name):
	"""
	Push the current template and its Legacy Sync Mapping to the Legacy site.
	"""
	import requests
	from shree_polymer_console.shree_polymer_console.oauth_client import build_legacy_bridge_headers
	
	try:
		doc = frappe.get_doc("Console Process Template", template_name)
		settings = frappe.get_single("Console Device Settings")
		
		if not settings.legacy_bridge_url:
			frappe.throw(_("Legacy Bridge URL not configured in Console Device Settings"))

		# 1. Prepare Template Data
		template_data = {
			"process_code": doc.process_code,
			"template_name": doc.template_name,
			"description": doc.description
		}

		# 2. Prepare Mapping Data (fetch from Console side since we just added it)
		mapping_data = None
		if frappe.db.exists("Legacy Sync Mapping", {"console_process_code": doc.process_code}):
			mapping = frappe.get_doc("Legacy Sync Mapping", {"console_process_code": doc.process_code})
			mapping_data = {
				"legacy_doctype": mapping.legacy_doctype,
				"is_active": mapping.is_active,
				"field_mappings": []
			}
			for row in mapping.field_mappings:
				mapping_data["field_mappings"].append({
					"console_field": row.console_field,
					"legacy_field": row.legacy_field,
					"is_child_table": row.is_child_table,
					"child_table_fieldname": row.child_table_fieldname,
					"default_value": row.default_value
				})

		# 3. Build Headers and Push
		headers, _ = build_legacy_bridge_headers()
		url = f"{settings.legacy_bridge_url}/api/method/shree_polymer_legacy_bridge.sync_api.sync_process_template"
		
		response = requests.post(
			url,
			headers=headers,
			json={
				"template_data": json.dumps(template_data),
				"mapping_data": json.dumps(mapping_data) if mapping_data else None
			},
			timeout=20
		)

		if response.status_code != 200:
			try:
				err_msg = response.json().get("message", {}).get("message") or response.text
			except:
				err_msg = response.text
			frappe.throw(_("Legacy site error: {0}").format(err_msg))

		res = response.json().get("message", {})
		if res.get("status") == "Success":
			return res
		else:
			frappe.throw(res.get("message") or _("Unknown error during sync"))

	except Exception as e:
		frappe.log_error("push_template_to_legacy", frappe.get_traceback())
		frappe.throw(_("Failed to push template: {0}").format(str(e)))


@frappe.whitelist()
def import_template_from_json(json_text):
	"""
	Import or update a Console Process Template from a JSON structure.
	"""
	try:
		data = json.loads(json_text)
		if "data" in data:
			template_data = data["data"]
		else:
			template_data = data

		process_code = template_data.get("process_code")
		if not process_code:
			frappe.throw(_("Missing 'process_code' in JSON data"))

		# Check if template exists
		name = frappe.db.get_value("Console Process Template", {"process_code": process_code}, "name")
		
		if name:
			doc = frappe.get_doc("Console Process Template", name)
		else:
			doc = frappe.new_doc("Console Process Template")
			doc.process_code = process_code

		# Update main fields
		exclude_fields = ["name", "owner", "creation", "modified", "modified_by", "docstatus", "idx", "steps", "actions", "doctype"]
		for field, value in template_data.items():
			if field not in exclude_fields and doc.meta.has_field(field):
				doc.set(field, value)

		# Update Steps
		if "steps" in template_data:
			doc.set("steps", [])
			for step_data in template_data["steps"]:
				step = doc.append("steps", {})
				for field, value in step_data.items():
					if field not in exclude_fields and step.meta.has_field(field):
						step.set(field, value)

		# Update Actions
		if "actions" in template_data:
			doc.set("actions", [])
			for action_data in template_data["actions"]:
				action = doc.append("actions", {})
				for field, value in action_data.items():
					if field not in exclude_fields and action.meta.has_field(field):
						action.set(field, value)

		doc.save(ignore_permissions=True)
		frappe.db.commit()

		return {
			"status": "Success",
			"message": _("Template '{0}' imported successfully").format(doc.process_code),
			"name": doc.name
		}

	except Exception as e:
		frappe.log_error("import_template_from_json", frappe.get_traceback())
		frappe.throw(_("Failed to import template: {0}").format(str(e)))
