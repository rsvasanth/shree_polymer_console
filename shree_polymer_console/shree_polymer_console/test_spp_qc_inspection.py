import frappe
from frappe.utils import flt

def run_tests():
	print("🧪 Starting Automated Test Suite for Console SPP QC Inspection (M2)...")

	# 1. Setup Mock Masters in Console
	print("🐾 Setting up mock master dependencies on sppconsole-dev.local...")
	
	# Inspector Employee
	if not frappe.db.exists("Console Employee", "EMP-001"):
		frappe.get_doc({
			"doctype": "Console Employee",
			"employee_id": "EMP-001",
			"employee_name": "Test Inspector",
			"status": "Active"
		}).insert(ignore_permissions=True)
		print("  - Seeded Inspector 'EMP-001'")
		
	# Operator Employee
	if not frappe.db.exists("Console Employee", "EMP-002"):
		frappe.get_doc({
			"doctype": "Console Employee",
			"employee_id": "EMP-002",
			"employee_name": "Test Operator",
			"status": "Active"
		}).insert(ignore_permissions=True)
		print("  - Seeded Operator 'EMP-002'")
		
	# Console Item
	if not frappe.db.exists("Console Item", "MLD-9174-A"):
		frappe.get_doc({
			"doctype": "Console Item",
			"item_code": "MLD-9174-A",
			"item_name": "Moulded Seal",
			"item_group": "Products",
			"stock_uom": "Nos"
		}).insert(ignore_permissions=True)
		print("  - Seeded Console Item 'MLD-9174-A'")
		
	# Console Asset (Mould)
	if not frappe.db.exists("Console Asset", "MOLD-TEST-01"):
		frappe.get_doc({
			"doctype": "Console Asset",
			"asset_name": "MOLD-TEST-01",
			"item_code": "MLD-9174-A"
		}).insert(ignore_permissions=True)
		print("  - Seeded Console Asset 'MOLD-TEST-01'")
		
	# Console Mould Spec
	if not frappe.db.exists("Console Mould Specification", "MOLD-TEST-01"):
		frappe.get_doc({
			"doctype": "Console Mould Specification",
			"naming_id": "MOLD-TEST-01",
			"mould_ref": "MOLD-TEST-01",
			"one_no_qty_equal_kgs": 0.050
		}).insert(ignore_permissions=True)
		print("  - Seeded Console Mould Specification 'MOLD-TEST-01'")

	# Ensure sync template exists (already synced in our M1 verification step)
	assert frappe.db.exists("Console SPP QC Template", "MLD-9174-A-QC"), "❌ Test Prerequisite Fail: Console SPP QC Template 'MLD-9174-A-QC' is missing."

	# 2. Test 1: Invalid Inspector ID throws error
	print("\n👉 Test 1: Invalid Inspector ID check...")
	try:
		doc = frappe.get_doc({
			"doctype": "Console SPP QC Inspection",
			"inspection_type": "Line",
			"lot_no": "LOT-9999",
			"item_code": "MLD-9174-A",
			"inspector": "INVALID-EMP",
			"posting_date": "2026-05-19",
			"posting_time": "12:00:00",
			"total_inspected_qty": 100,
			"total_accepted_qty": 90,
			"total_rejected_qty": 10,
			"readings": [{"parameter": "Hardness", "reading_value": 70}]
		})
		doc.insert(ignore_permissions=True)
		raise AssertionError("❌ Test 1 Failed: Expected exception for invalid inspector ID.")
	except frappe.ValidationError as e:
		print("✅ Test 1 Passed: Correctly caught invalid inspector.")

	# 3. Test 2: Strict QC Template Gate throws error for items without a template
	print("\n👉 Test 2: Strict QC Template Gate check...")
	# Create a mock item without a template
	if not frappe.db.exists("Console Item", "MLD-NO-TEMP"):
		frappe.get_doc({
			"doctype": "Console Item",
			"item_code": "MLD-NO-TEMP",
			"item_name": "No Template Item",
			"item_group": "Products",
			"stock_uom": "Nos"
		}).insert(ignore_permissions=True)
		
	try:
		doc = frappe.get_doc({
			"doctype": "Console SPP QC Inspection",
			"inspection_type": "Line",
			"lot_no": "LOT-9999",
			"item_code": "MLD-NO-TEMP",
			"inspector": "EMP-001",
			"posting_date": "2026-05-19",
			"posting_time": "12:00:00",
			"total_inspected_qty": 100,
			"total_accepted_qty": 90,
			"total_rejected_qty": 10,
			"readings": [{"parameter": "Hardness", "reading_value": 70}]
		})
		doc.insert(ignore_permissions=True)
		raise AssertionError("❌ Test 2 Failed: Expected exception for missing QC template.")
	except frappe.ValidationError as e:
		print("✅ Test 2 Passed: Correctly blocked inspection due to missing QC template.")

	# 4. Test 3: Quantity Math Validation checks (inspected != accepted + rejected)
	print("\n👉 Test 3: Inspected Qty vs sum of Accepted and Rejected check...")
	try:
		doc = frappe.get_doc({
			"doctype": "Console SPP QC Inspection",
			"inspection_type": "Line",
			"lot_no": "LOT-9999",
			"item_code": "MLD-9174-A",
			"inspector": "EMP-001",
			"posting_date": "2026-05-19",
			"posting_time": "12:00:00",
			"total_inspected_qty": 100,
			"total_accepted_qty": 80,  # 80 + 10 = 90 (inspected is 100!)
			"total_rejected_qty": 10,
			"readings": [{"parameter": "Hardness", "reading_value": 70}]
		})
		doc.insert(ignore_permissions=True)
		raise AssertionError("❌ Test 3 Failed: Expected exception for mismatched quantities.")
	except frappe.ValidationError as e:
		print("✅ Test 3 Passed: Correctly caught quantity math mismatch.")

	# 5. Test 4: Dynamic bounds check & reading_status pass/fail evaluation
	print("\n👉 Test 4: Dynamic parameter bounds check & reading_status evaluation...")
	doc = frappe.get_doc({
		"doctype": "Console SPP QC Inspection",
		"inspection_type": "Line",
		"lot_no": "LOT-9999",
		"item_code": "MLD-9174-A",
		"inspector": "EMP-001",
		"operator": "EMP-002",
		"mould_reference": "MOLD-TEST-01",
		"posting_date": "2026-05-19",
		"posting_time": "12:00:00",
		"total_inspected_qty": 100,
		"total_accepted_qty": 95,
		"total_rejected_qty": 5,
		"readings": [
			{"parameter": "Hardness", "reading_value": 68.0},          # Valid: Nominal 70, Range 65 - 75
			{"parameter": "Specific Gravity", "reading_value": 1.25}  # Invalid: Nominal 1.15, Range 1.10 - 1.20
		]
	})
	doc.insert(ignore_permissions=True)
	
	# Verify bound copy
	hardness_row = [r for r in doc.readings if r.parameter == "Hardness"][0]
	sg_row = [r for r in doc.readings if r.parameter == "Specific Gravity"][0]
	
	assert hardness_row.min_value == 65.0, "Hardness min bound wrong"
	assert hardness_row.max_value == 75.0, "Hardness max bound wrong"
	assert hardness_row.reading_status == "Pass", f"Hardness status should be Pass, got {hardness_row.reading_status}"
	
	assert sg_row.min_value == 1.10, "SG min bound wrong"
	assert sg_row.max_value == 1.20, "SG max bound wrong"
	assert sg_row.reading_status == "Fail", f"SG status should be Fail, got {sg_row.reading_status}"
	
	print("✅ Test 4 Passed: Boundary values copied and Pass/Fail evaluated perfectly!")

	# 6. Test 5: Piece weight conversion factor calculation (Nos to Kg)
	print("\n👉 Test 5: Piece weight conversion check (Nos to Kg)...")
	# 5 rejections * 0.050 kg/pc = 0.250 kg
	assert flt(doc.total_rejected_qty_kg) == 0.250, f"Piece weight calculation failed, expected 0.250, got {doc.total_rejected_qty_kg}"
	print("✅ Test 5 Passed: Moulding piece-weight rejection conversion is exact!")

	# 7. Test 6: Invalid child parameter throws validation error
	print("\n👉 Test 6: Invalid child parameter check...")
	try:
		doc2 = frappe.get_doc({
			"doctype": "Console SPP QC Inspection",
			"inspection_type": "Line",
			"lot_no": "LOT-9999",
			"item_code": "MLD-9174-A",
			"inspector": "EMP-001",
			"posting_date": "2026-05-19",
			"posting_time": "12:00:00",
			"total_inspected_qty": 100,
			"total_accepted_qty": 90,
			"total_rejected_qty": 10,
			"readings": [
				{"parameter": "InvalidParamName", "reading_value": 70}
			]
		})
		doc2.insert(ignore_permissions=True)
		raise AssertionError("❌ Test 6 Failed: Expected exception for undefined parameter.")
	except frappe.ValidationError as e:
		print("✅ Test 6 Passed: Correctly caught invalid parameter.")

	# Cleanup test documents
	frappe.delete_doc("Console SPP QC Inspection", doc.name, ignore_permissions=True)
	frappe.db.commit()
	print("\n✨ ALL TESTS COMPLETED SUCCESSFULLY! ✨\n")
