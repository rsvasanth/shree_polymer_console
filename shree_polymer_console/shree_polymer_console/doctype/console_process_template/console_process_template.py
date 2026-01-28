import frappe
import json
from frappe import _
from frappe.model.document import Document

class ConsoleProcessTemplate(Document):
	pass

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
