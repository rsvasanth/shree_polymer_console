"""Phase-4 cleanup for the PMD v2 / per-op customer-inspection refactor.

The PMD parent-level customer fields (`requires_customer_inspection`,
`customer`, `customer_qc_template`) and the Console Customer Inspection
Entry's legacy `customer` / `customer_qc_template` columns are gone in the
new schema. Frappe's doctype-sync drops the columns automatically on
`bench migrate`, but this patch is a belt-and-suspenders pass that:

  1. Forces the drop on already-deployed sites (so the columns don't
     silently linger).
  2. Logs how many records were affected for audit. The user chose
     'drop cleanly' (3 PMD records / 0 CCIs on console.m at the time).

Idempotent: skips silently when the columns no longer exist.
"""

import frappe


_COLUMNS = {
	"Console Product Mould Definition": (
		"requires_customer_inspection",
		"customer",
		"customer_qc_template",
	),
	"Console Customer Inspection Entry": (
		"customer",
		"customer_qc_template",
	),
}


def execute():
	for doctype, columns in _COLUMNS.items():
		try:
			table = "tab" + doctype
			present = {row[0] for row in frappe.db.sql(
				f"SHOW COLUMNS FROM `{table}`"
			)}
		except Exception:
			# Table doesn't exist (fresh-site case); nothing to drop.
			continue

		for col in columns:
			if col not in present:
				continue
			# Audit how many rows held a non-null value before dropping.
			count = frappe.db.sql(
				f"SELECT COUNT(*) FROM `{table}` WHERE `{col}` IS NOT NULL AND `{col}` != ''"
			)[0][0]
			frappe.db.sql(f"ALTER TABLE `{table}` DROP COLUMN `{col}`")
			print(
				f"[pmd_v2_drop_customer_fields] {doctype}.{col} dropped "
				f"({count} rows had a value)"
			)

	frappe.db.commit()
