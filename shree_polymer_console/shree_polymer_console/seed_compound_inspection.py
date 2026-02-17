"""
Seed Script: COMPOUND_INSPECTION Process Template
===================================================
Creates or updates the Console Process Template for Compound Inspection,
including steps (UI inputs) and payload actions (Ops-side document actions).

Usage:
    bench --site <sitename> execute \
        shree_polymer_console.shree_polymer_console.seed_compound_inspection.seed_compound_inspection_template
"""
import frappe
import json


def seed_compound_inspection_template():
	"""Create or update the COMPOUND_INSPECTION Console Process Template."""
	print("\n" + "=" * 60)
	print("  SEEDING: COMPOUND_INSPECTION Process Template")
	print("=" * 60)

	process_code = "COMPOUND_INSPECTION"
	template_name = "Compound Inspection"

	# ── Check / Create Template ──────────────────────────────────────────
	if frappe.db.exists("Console Process Template", process_code):
		doc = frappe.get_doc("Console Process Template", process_code)
		print(f"  📋 Updating existing template: {process_code}")
	else:
		doc = frappe.new_doc("Console Process Template")
		doc.process_code = process_code
		print(f"  📋 Creating new template: {process_code}")

	# ── Template Header ──────────────────────────────────────────────────
	doc.template_name = template_name
	doc.description = (
		"Quality inspection for manufactured compound batches. "
		"Validates maturation aging, captures QC measurements "
		"(dynamic parameters from QI Template), handles supervisor overrides, "
		"and creates a Quality Inspection record on the Ops site."
	)
	doc.icon = "flask-conical"
	doc.is_active = 1
	doc.component_name = "CompoundInspectionEntry"
	doc.company = "SPP"

	# ── Steps (UI Input Definitions) ─────────────────────────────────────
	doc.set("steps", [])

	steps_data = [
		{
			"idx": 1,
			"label": "Scan Compound Barcode",
			"method": "validate_compound_barcode",
			"validations": json.dumps({
				"required": True,
				"api": "shree_polymer_console.shree_polymer_console.api.validate_compound_barcode"
			}),
			"is_primary_input": 1,
			"output_mapping": "compound_ref,batch_no,qty,stock_id,dc_receipt_id,parameters,qc_template,item_aging",
			"settings": json.dumps({
				"input_type": "barcode",
				"placeholder": "Scan compound barcode..."
			})
		},
		{
			"idx": 2,
			"label": "Operator ID",
			"method": "validate_employee",
			"validations": json.dumps({
				"required": True,
				"api": "shree_polymer_console.shree_polymer_console.api.validate_employee"
			}),
			"is_primary_input": 0,
			"output_mapping": "operator_id,operator_name",
			"settings": json.dumps({
				"input_type": "barcode",
				"placeholder": "Scan operator Employee ID..."
			})
		},
		{
			"idx": 3,
			"label": "Aging Check",
			"method": "check_compound_aging",
			"validations": json.dumps({
				"api": "shree_polymer_console.shree_polymer_console.api.check_compound_aging",
				"auto_trigger": True,
				"depends_on": "scan_compound"
			}),
			"is_primary_input": 0,
			"output_mapping": "no_enough_aging,aging_remaining,aging_status",
			"settings": json.dumps({
				"auto_execute": True,
				"display_only": True
			})
		},
		{
			"idx": 4,
			"label": "Maturation Approver",
			"method": "validate_employee",
			"validations": json.dumps({
				"required_when": "no_enough_aging == 1",
				"api": "shree_polymer_console.shree_polymer_console.api.validate_employee",
				"role_required": "Maturation Approver"
			}),
			"is_primary_input": 0,
			"output_mapping": "approver_id,approver_name",
			"settings": json.dumps({
				"input_type": "barcode",
				"conditional": True,
				"visible_when": "no_enough_aging == 1",
				"placeholder": "Scan Maturation Approver ID..."
			})
		},
		{
			"idx": 5,
			"label": "QC Measurements",
			"method": None,
			"validations": json.dumps({
				"required": True,
				"dynamic_parameters": True,
				"source": "parameters",
				"validate_against": "min_value,max_value"
			}),
			"is_primary_input": 0,
			"output_mapping": "parameter_readings",
			"settings": json.dumps({
				"input_type": "dynamic_numeric",
				"render_from": "parameters",
				"step": 0.01
			})
		},
		{
			"idx": 6,
			"label": "Quality Approver",
			"method": "validate_employee",
			"validations": json.dumps({
				"required_when": "any_qc_failed == true",
				"api": "shree_polymer_console.shree_polymer_console.api.validate_employee",
				"role_required": "Quality Approver"
			}),
			"is_primary_input": 0,
			"output_mapping": "quality_approver_id,quality_approver_name",
			"settings": json.dumps({
				"input_type": "barcode",
				"conditional": True,
				"visible_when": "any_qc_failed == true",
				"placeholder": "Scan Quality Approver ID..."
			})
		},
		{
			"idx": 7,
			"label": "Quality Approver Readings",
			"method": None,
			"validations": json.dumps({
				"required_when": "quality_approver_id != ''",
				"dynamic_parameters": True,
				"source": "parameters"
			}),
			"is_primary_input": 0,
			"output_mapping": "q_parameter_readings",
			"settings": json.dumps({
				"input_type": "dynamic_numeric",
				"conditional": True,
				"visible_when": "quality_approver_id != ''",
				"render_from": "parameters",
				"step": 0.01
			})
		},
		{
			"idx": 8,
			"label": "Posting Date",
			"method": "get_current_date",
			"validations": json.dumps({"editable": True}),
			"is_primary_input": 0,
			"output_mapping": "posting_date",
			"settings": json.dumps({
				"default": "today",
				"auto_capture": True,
				"input_type": "date"
			})
		},
		{
			"idx": 9,
			"label": "Posting Time",
			"method": "get_current_time",
			"validations": json.dumps({"editable": True}),
			"is_primary_input": 0,
			"output_mapping": "posting_time",
			"settings": json.dumps({
				"default": "now",
				"auto_capture": True,
				"input_type": "time"
			})
		},
		{
			"idx": 10,
			"label": "Remarks",
			"method": None,
			"validations": None,
			"is_primary_input": 0,
			"output_mapping": "m_remarks",
			"settings": json.dumps({
				"input_type": "textarea",
				"placeholder": "Optional remarks..."
			})
		},
	]

	for step in steps_data:
		row = doc.append("steps", {})
		for field, value in step.items():
			if hasattr(row.meta, "has_field") and row.meta.has_field(field):
				row.set(field, value)
			elif field == "idx":
				row.idx = value

	# ── Payload Actions (Ops-side Document Actions) ──────────────────────
	doc.set("actions", [])

	actions_data = [
		{
			"idx": 1,
			"action_id": "submit_stock_entry",
			"action_type": "submit_doc",
			"target_doctype": "Stock Entry",
			"payload_template": json.dumps({
				"name": "{{compound_inspection_data.stock_id}}",
				"__submit": 1,
				"docstatus": 1
			}, indent=2),
			"depends_on": None,
			"error_handling": "Halt"
		},
		{
			"idx": 2,
			"action_id": "create_quality_inspection",
			"action_type": "create_doc",
			"target_doctype": "Quality Inspection",
			"payload_template": json.dumps({
				"inspection_type": "In Process",
				"reference_type": "Stock Entry",
				"reference_name": "{{compound_inspection_data.stock_id}}",
				"report_date": "{{compound_inspection_data.posting_date}}",
				"item_code": "{{compound_inspection_data.compound_ref}}",
				"item_name": "{{compound_inspection_data.compound_ref}}",
				"sample_size": 1,
				"inspected_by": "{{compound_inspection_data.operator_name}}",
				"quality_inspection_template": "{{compound_inspection_data.qc_template}}",
				"batch_no": "{{compound_inspection_data.batch_no}}",
				"readings": "{{compound_inspection_data.parameter_readings}}",
				"status": "{{compound_inspection_data.inspection_status}}",
				"__maturation_data": {
					"no_enough_aging": "{{compound_inspection_data.no_enough_aging}}",
					"approver_id": "{{compound_inspection_data.approver_id}}",
					"approver_name": "{{compound_inspection_data.approver_name}}"
				},
				"__quality_approver_data": {
					"quality_approver_id": "{{compound_inspection_data.quality_approver_id}}",
					"quality_approver_name": "{{compound_inspection_data.quality_approver_name}}",
					"q_readings": "{{compound_inspection_data.q_parameter_readings}}"
				},
				"remarks": "{{compound_inspection_data.m_remarks}}",
				"__submit": 1,
				"docstatus": 1
			}, indent=2),
			"depends_on": "submit_stock_entry",
			"error_handling": "Halt"
		},
	]

	for action in actions_data:
		row = doc.append("actions", {})
		for field, value in action.items():
			if hasattr(row.meta, "has_field") and row.meta.has_field(field):
				row.set(field, value)
			elif field == "idx":
				row.idx = value

	doc.save(ignore_permissions=True)
	frappe.db.commit()

	# ── Verify ───────────────────────────────────────────────────────────
	steps_count = len(doc.steps)
	actions_count = len(doc.actions)
	print(f"\n  ✅ Template '{process_code}' saved successfully")
	print(f"     Steps:   {steps_count}")
	print(f"     Actions: {actions_count}")
	print(f"     Component: {doc.component_name}")
	print(f"     Active: {'Yes' if doc.is_active else 'No'}")

	# Print action chain
	print("\n  📦 Action Chain:")
	for a in doc.actions:
		dep = f" (depends_on: {a.depends_on})" if a.depends_on else ""
		print(f"     {a.idx}. [{a.action_type}] {a.action_id} → {a.target_doctype}{dep}")

	print("\n" + "=" * 60)
	print("  SEEDING COMPLETE")
	print("=" * 60 + "\n")


if __name__ == "__main__":
	seed_compound_inspection_template()
