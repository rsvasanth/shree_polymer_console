# Copyright (c) 2026, Shree Polymer Products and contributors
# License: MIT
"""Drop the three deprecated QC doctypes introduced in the wrong-shaped
ERPNext-QI-style scaffold (commit 88066b8) and replaced by the legacy-aligned
defect-counting design.

Deprecated doctypes:
  - Console SPP QC Parameter
  - Console SPP QC Template
  - Console SPP QC Template Parameter

The replacements (Console SPP Defect Type, Console SPP Inspection Template,
Console SPP Inspection Template Defect) live alongside; this patch only
removes the now-unused legacy-mismatch doctypes and their underlying tables.

Safe to run repeatedly — each step checks existence before acting.
"""

import frappe

DEPRECATED = [
	"Console SPP QC Template Parameter",  # child first
	"Console SPP QC Template",
	"Console SPP QC Parameter",
]


def execute():
	for doctype in DEPRECATED:
		if not frappe.db.exists("DocType", doctype):
			continue

		# Delete any records first so the doctype delete doesn't trip on FK constraints.
		try:
			frappe.db.delete(doctype)
		except Exception:
			# Table may already be gone; ignore.
			pass

		try:
			frappe.delete_doc("DocType", doctype, ignore_missing=True, force=True)
			frappe.db.commit()
		except Exception as e:
			frappe.log_error(
				title=f"drop_deprecated_qc_doctypes: failed to delete {doctype}",
				message=str(e),
			)

		# Drop the underlying table if it lingered.
		table = "tab" + doctype
		try:
			frappe.db.sql_ddl(f"DROP TABLE IF EXISTS `{table}`")
		except Exception:
			pass

	frappe.db.commit()
