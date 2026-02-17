"""
Staging Environment Setup Script
=================================
Run this after deploying to staging to initialize sync configurations
and trigger the first full master data sync.

Usage:
    bench --site <sitename> execute shree_polymer_console.shree_polymer_console.setup_staging.setup_staging_env
"""
import frappe


def setup_staging_env():
	"""One-time staging setup: seed configs, run initial sync, verify data."""
	print("\n" + "=" * 60)
	print("  STAGING ENVIRONMENT SETUP")
	print("=" * 60)

	# Step 1: Seed sync configurations
	print("\n📋 Step 1: Seeding sync configurations...")
	from shree_polymer_console.shree_polymer_console.seed_sync_configs import initialize_sync_configs
	initialize_sync_configs()

	# Step 1b: Seed Compound Inspection process template
	print("\n📋 Step 1b: Seeding Compound Inspection process template...")
	from shree_polymer_console.shree_polymer_console.seed_compound_inspection import seed_compound_inspection_template
	seed_compound_inspection_template()

	# Step 2: Verify Console Device Settings has Ops URL
	print("\n🔗 Step 2: Checking Ops site connection...")
	settings = frappe.get_single("Console Device Settings")
	ops_url = getattr(settings, "ops_site_url", None) or getattr(settings, "erp_url", None)
	if not ops_url:
		print("⚠️  WARNING: No Ops site URL configured in Console Device Settings.")
		print("   Please set the 'ops_site_url' field before running sync.")
		print("   Skipping initial sync.\n")
		return

	print(f"   Ops Site: {ops_url}")

	# Step 3: Run initial full sync
	print("\n🔄 Step 3: Running initial full master data sync...")
	try:
		from shree_polymer_console.shree_polymer_console.sync_handler import SyncHandler
		handler = SyncHandler()
		handler.sync_master_data()
		print("✅ Initial sync completed successfully.")
	except Exception as e:
		print(f"⚠️  Sync failed: {str(e)}")
		print("   You can retry manually with:")
		print(f"   bench --site {frappe.local.site} execute shree_polymer_console.shree_polymer_console.sync_handler.scheduled_master_sync")

	# Step 4: Verify key data counts
	print("\n📊 Step 4: Verifying synced data...")
	doctypes_to_check = [
		"Console Item",
		"Console Quality Parameter",
		"Console Quality Inspection Template",
	]
	for dt in doctypes_to_check:
		try:
			count = frappe.db.count(dt)
			aging_info = ""
			if dt == "Console Item":
				with_aging = frappe.db.count(dt, filters={"item_aging": [">", 0]})
				with_qi = frappe.db.count(dt, filters={"quality_inspection_template": ["!=", ""]})
				aging_info = f" (with aging: {with_aging}, with QI template: {with_qi})"
			print(f"   {dt}: {count}{aging_info}")
		except Exception:
			print(f"   {dt}: ⚠️ doctype not found (migrations may be needed)")

	print("\n" + "=" * 60)
	print("  SETUP COMPLETE")
	print("=" * 60 + "\n")


if __name__ == "__main__":
	setup_staging_env()
