"""
Master Data Sync Handler for Shree Polymer Console
Handles pulling data from Ops App via HTTP API.
Compatible with Multi-DNS and Remote Staging sites.
"""

import frappe
import json
import hashlib
import time
from frappe.utils import now, get_url, flt, cint
from frappe.integrations.utils import make_get_request, make_post_request

@frappe.whitelist()
def check_connection_health():
	"""
	Background job to check connectivity with Ops site.
	Updates 'connection_status' in Console Device Settings.
	"""
	settings = frappe.get_single("Console Device Settings")
	if not settings.ops_site_url:
		return
	
	url = f"{settings.ops_site_url}/api/method/shree_polymer_ops.sync_api.ping"
	headers = {}
	if settings.ops_api_key and settings.ops_api_secret:
		key = settings.get_password("ops_api_key")
		secret = settings.get_password("ops_api_secret")
		headers["Authorization"] = f"token {key}:{secret}"
	
	try:
		make_get_request(url, headers=headers)
		settings.connection_status = "Online"
		settings.last_health_check = now()
		settings.save()
		frappe.db.commit()
		print(f"✅ Connection with Ops is Online")
	except Exception as e:
		settings.connection_status = "Offline"
		settings.last_health_check = now()
		settings.save()
		frappe.db.commit()
		print(f"❌ Connection with Ops is Offline: {str(e)}")

@frappe.whitelist()
def scheduled_master_sync():
	"""
	Hourly background job to ensure data consistency.
	Pulls all master data if sync is enabled.
	"""
	settings = frappe.get_single("Console Device Settings")
	
	# Failsafe: Ensure Quality Inspection is in the sync configuration
	_ensure_qi_sync_config(settings)
	
	if settings.is_sync_enabled and settings.auto_sync_enabled:
		print("⏰ Running Scheduled Master Sync...")
		sync_master_data(is_background=True)

@frappe.whitelist(allow_guest=True)
def trigger_realtime_sync(doctype=None, docname=None, event=None):
	"""
	Webhook receiver for real-time updates from Ops site.
	Verifies HMAC-SHA256 signature (preferred) or falls back to legacy secret header.
	"""
	import hmac as _hmac

	settings = frappe.get_single("Console Device Settings")
	stored_secret = settings.get_password("webhook_secret")

	# --- Auth: prefer HMAC-SHA256 signature, fall back to legacy header ---
	hmac_header = frappe.request.headers.get("X-Hub-Signature-256")
	legacy_header = frappe.request.headers.get("X-Webhook-Secret")
	authenticated = False

	if hmac_header and hmac_header.startswith("sha256="):
		# Verify HMAC-SHA256 over the raw request body
		expected_sig = hmac_header[7:]  # strip "sha256=" prefix
		body = frappe.request.get_data(as_text=True)
		computed = _hmac.new(
			stored_secret.encode("utf-8"),
			body.encode("utf-8"),
			hashlib.sha256
		).hexdigest()
		authenticated = _hmac.compare_digest(computed, expected_sig)
	elif legacy_header:
		# Legacy: direct secret comparison (backward compat during migration)
		authenticated = (legacy_header == stored_secret)

	if not authenticated:
		frappe.local.response["http_status_code"] = 401
		return {"status": "error", "message": "Unauthorized: Invalid Webhook Signature"}

	print(f"🔔 Received Verified Real-time Trigger: {doctype} {docname} ({event})")
	
	try:
		# Log the reception
		frappe.get_doc({
			"doctype": "Stock Sync Log",
			"sync_type": "Real-time Trigger",
			"status": "Success",
			"sync_timestamp": frappe.utils.now(),
			"ops_site_url": settings.ops_site_url,
			"error_message": f"Received trigger for {doctype}: {docname} ({event})",
			"sync_mode": "Webhook"
		}).insert(ignore_permissions=True)
		frappe.db.commit()

		if doctype == "Stock Entry":
			print(f"📦 Real-time Stock Update received. Enqueueing Delta Sync...")
			frappe.enqueue(
				"shree_polymer_console.shree_polymer_console.stock_sync.sync_stock_deltas",
				now=frappe.flags.in_test
			)
		else:
			# Default: Trigger Master Data Sync for other doctypes
			print(f"📑 Real-time Master Update ({doctype}) received. Enqueueing Master Sync...")
			frappe.enqueue(
				"shree_polymer_console.shree_polymer_console.sync_handler.sync_master_data",
				now=frappe.flags.in_test
			)
	except Exception as e:
		print(f"❌ Failed to enqueue sync: {str(e)}")
		frappe.log_error(f"Failed to enqueue sync: {str(e)}", "Webhook Trigger Error")
		return {"status": "error", "message": str(e)}
	
	return {"status": "success"}

@frappe.whitelist()
def register_with_ops():
	"""
	Registers this console instance with the Ops site.
	"""
	settings = frappe.get_single("Console Device Settings")
	
	if not settings.ops_site_url:
		frappe.throw("Ops Site URL is not configured.")
	
	# Ensure we have an Instance ID and Webhook Secret
	import uuid
	if not settings.instance_id:
		settings.instance_id = f"console-{str(uuid.uuid4())[:8]}"
	
	if not settings.webhook_secret:
		settings.webhook_secret = str(uuid.uuid4())
	
	settings.save()
	frappe.db.commit()
	
	# Determine our own URL
	console_url = get_url()
	
	url = f"{settings.ops_site_url}/api/method/shree_polymer_ops.sync_api.register_console"
	
	headers = {}
	if settings.ops_api_key and settings.ops_api_secret:
		key = settings.get_password("ops_api_key")
		secret = settings.get_password("ops_api_secret")
		headers["Authorization"] = f"token {key}:{secret}"
	
	payload = {
		"instance_id": settings.instance_id,
		"console_url": console_url,
		"webhook_secret": settings.get_password("webhook_secret"),
		"console_name": settings.device_name or settings.instance_id
	}
	
	try:
		print(f"📡 Registering with Ops at {url}...")
		response = make_post_request(url, headers=headers, data=payload)
		
		settings.registration_status = "Registered"
		settings.save()
		frappe.db.commit()
		
		# --- Also register OAuth Client for per-user auth ---
		oauth_result = _register_oauth_client(settings, headers)
		oauth_msg = ""
		if oauth_result:
			oauth_msg = f" OAuth: {oauth_result.get('message', 'configured')}"
		
		return {"status": "success", "message": f"Console registered with Ops successfully!{oauth_msg}"}
	except Exception as e:
		settings.registration_status = "Failed"
		settings.save()
		frappe.db.commit()
		frappe.throw(f"Registration failed: {str(e)}")


def _register_oauth_client(settings, headers):
	"""
	Register an OAuth 2.0 Client on the ERP for per-user transaction auth.
	Called automatically during device registration.
	"""
	from frappe.utils import get_url
	from frappe.integrations.utils import make_post_request

	try:
		console_url = get_url()
		# 1. Custom callback for identity sync / token storage
		custom_callback = f"{console_url}/api/method/shree_polymer_console.shree_polymer_console.oauth_client.oauth_callback"
		# 2. Standard Frappe Social Login callback
		standard_callback = f"{console_url}/api/method/frappe.integrations.oauth2_logins.login_via_frappe"
		
		# Combine with space for Frappe's OAuth Client field
		redirect_uri = f"{custom_callback} {standard_callback}"
		
		client_name = f"MES Console - {settings.device_name or settings.instance_id}"

		url = f"{settings.ops_site_url}/api/method/shree_polymer_ops.sync_api.register_oauth_client"

		result = make_post_request(url, headers=headers, data={
			"client_name": client_name,
			"redirect_uri": redirect_uri,
			"instance_id": settings.instance_id,
		})

		# Unwrap Frappe response
		data = result.get("message", result) if isinstance(result, dict) else result

		if data.get("status") == "success":
			# Store OAuth credentials in device settings
			settings.oauth_client_id = data["client_id"]
			if data.get("client_secret"):
				settings.oauth_client_secret = data["client_secret"]
			settings.oauth_redirect_uri = custom_callback  # Store the primary one we use
			settings.oauth_status = "Configured"
			settings.save()
			frappe.db.commit()
			print(f"✅ OAuth Client registered: {data['client_id']}")
			return data
		else:
			print(f"⚠️ OAuth registration response: {data}")
			return None

	except Exception as e:
		# OAuth registration failure should NOT block device registration
		print(f"⚠️ OAuth registration failed (non-blocking): {str(e)}")
		frappe.log_error(title="OAuth Client Registration Failed", message=str(e))
		return None

@frappe.whitelist()
def handle_test_connection(url=None, api_key=None, api_secret=None):
    """
    Test connection to Ops site.
    Can be called with specific credentials (from UI before save) or defaults to saved settings.
    """
    try:
        settings = frappe.get_single("Console Device Settings")
        
        # Use provided args or fallback to settings
        url = url or settings.ops_site_url
        
        # Diagnostic logging (Safe version)
        # frappe.log_error(f"Test Connection Debug: Key={api_key}, Secret={'MASKED' if is_masked(api_secret) else 'PROVIDED'}")
        
        # Determine credentials
        # If API values from UI are masked (stars) or empty, fallback to saved settings
        is_masked = lambda v: v and all(c == "*" for c in v)
        
        target_key = api_key if (api_key and not is_masked(api_key)) else settings.get_password("ops_api_key", raise_exception=False)
        target_secret = api_secret if (api_secret and not is_masked(api_secret)) else settings.get_password("ops_api_secret", raise_exception=False)
        
        print(f"📡 Testing Connection to {url}/api/method/shree_polymer_ops.sync_api.get_console_bootstrap_data...")
        # print(f"Target Key: {target_key}")
        # print(f"Target Secret: {target_secret}")

        if not url:
            frappe.throw("Ops Site URL is required to test connection.")
        
        url = f"{url}/api/method/shree_polymer_ops.sync_api.get_console_bootstrap_data"
        
        headers = {}
        if target_key and target_secret:
            headers["Authorization"] = f"token {target_key}:{target_secret}"
        
        print(f"📡 Testing Connection to {url}...")
        try:
            # We don't need the data, just a 200 OK
            make_get_request(url, headers=headers)
            return {"status": "success", "message": "Connection established successfully!"}
        except Exception as e:
            # Fallback for local development
            if "404" in str(e) or "401" in str(e):
                print("Custom App endpoint failed during test, trying Ops App fallback...")
                url = f"{settings.ops_site_url}/api/method/shree_polymer_ops.sync_api.get_console_bootstrap_data"
                make_get_request(url, headers=headers)
                return {"status": "success", "message": "Connection established successfully (via Ops App fallback)!"}
            else:
                raise e
                
    except Exception as e:
        frappe.throw(f"Connection test failed: {str(e)}")

def _log_progress(msg, status="info", progress=None, total=None):
	print(msg)
	if progress is not None and total is not None:
		frappe.publish_realtime("stock_sync_progress", {"message": msg, "status": status, "progress": progress, "total": total})
	else:
		frappe.publish_realtime("stock_sync_progress", {"message": msg, "status": status})

@frappe.whitelist()
def sync_master_data(is_background=False, force=False):
	"""Main entry point for pulling master data via HTTP."""
	settings = frappe.get_single("Console Device Settings")
	
	# Failsafe: Ensure sync configurations exist
	_ensure_qi_sync_config(settings)
	settings = frappe.get_doc("Console Device Settings", "Console Device Settings")
	
	status_label = "Background" if is_background else ("Forced" if force else "Manual")
	_log_progress(f"🔄 Starting {status_label} Master Data Sync (Target: {settings.ops_site_url or 'Not Set'})", "info")
	
	if is_background:
		settings.background_sync_status = f"Syncing... ({now()})"
		settings.save()
		frappe.db.commit()

	if not settings.ops_site_url:
		msg = "Ops Site URL not configured."
		if is_background:
			settings.background_sync_status = f"Failed: {msg}"
			settings.save()
			frappe.db.commit()
		_log_progress(f"❌ Error: {msg}", "error")
		return

	# 1. Determine which doctypes to sync and their last sync times
	sync_configs = [d for d in settings.sync_configurations if d.is_enabled]
	sync_configs.sort(key=lambda x: x.sync_priority, reverse=True)
	
	if not sync_configs:
		_log_progress("ℹ️ No sync configurations are enabled.", "warning")
		return


	sync_map = {d.sync_doctype: str(d.last_synced_on) if d.last_synced_on else None for d in sync_configs}
	
	# 2. Fetch Data via HTTP (Consolidated Delta Pull)
	data = None
	try:
		url = f"{settings.ops_site_url}/api/method/shree_polymer_ops.sync_api.get_master_updates"
		
		headers = {}
		if settings.ops_api_key and settings.ops_api_secret:
			key = settings.get_password("ops_api_key", raise_exception=False)
			secret = settings.get_password("ops_api_secret", raise_exception=False)
			if key and secret:
				headers["Authorization"] = f"token {key}:{secret}"
		
		# Build a per-doctype sync map so each DocType is filtered by its own timestamp.
		# When force=True, all timestamps are cleared (full sync for every doctype).
		if force:
			safe_sync_map = {dt: None for dt in sync_map}
		else:
			safe_sync_map = {dt: (str(ts) if ts else None) for dt, ts in sync_map.items()}
		
		payload = {
			"sync_map": json.dumps(safe_sync_map)
		}
		
		_log_progress(f"📡 [SYNC] Fetching updates from {settings.ops_site_url}...", "info")
		response = make_get_request(url, headers=headers, data=payload)
		data = response
                
	except Exception as e:
		msg = f"Sync failed during fetch: {str(e)}"
		if is_background:
			settings.background_sync_status = f"Failed: {msg}"
			settings.save()
			frappe.db.commit()
		_log_progress(f"❌ [SYNC] {msg}", "error")
		frappe.log_error(msg[:140], "Master Sync Error")
		return

	if not data:
		_log_progress("ℹ️ [SYNC] No updates received.", "success")
		return

	# Frappe API responses are wrapped in a 'message' key
	if isinstance(data, dict) and "message" in data:
		data = data["message"]

	# 2. Process Data
	_log_progress("📦 [SYNC] Processing received master data...", "info")
	start_time = time.time()
	total_items = 0
	error_msg = None
    
	try:
		# Mapping of received key to processing function
		processor_map = {
			"Item Group": _sync_item_groups,
			"UOM": _sync_uoms,
			"Warehouse": _sync_warehouses,
			"Item": _sync_items,
			"Workstation": _sync_workstations,
			"Operation": _sync_operations,
			"BOM": lambda d: _sync_boms(d, data.get("bom_items", [])),
			"Employee": _sync_employees,
			"Deflashing Vendor": _sync_deflashing_vendors,
			"User": _sync_users,
			"Quality Parameter": _sync_quality_config_params,
			"Quality Inspection Template": _sync_quality_config_templates,
			"Quality Template Parameter": _sync_quality_config_template_params,
			"SPP Defect Type": _sync_spp_defect_types,
			"SPP Inspection Template": _sync_spp_inspection_templates,
			"SPP Inspection Template Defect": _sync_spp_inspection_template_defects,
			"Batch": _sync_batches,
			"Sheeting Clip": _sync_sheeting_clips,
			"Blanking Bin": _sync_blanking_bins,
			"Mould Specification": _sync_mould_specifications,
			"Product Mould Definition": _sync_product_mould_definitions,
			"SPP Material Receipt": _sync_spp_material_receipts,
			"Asset": _sync_assets,
			"Press Mould Specification": _sync_press_mould_specifications,
			"Quality Inspection": lambda d: _sync_quality_inspections(d, data.get("quality_inspection_readings", [])),
			"Shift Type": _sync_shift_types,
			"Work Plan Item Target": _sync_work_plan_item_targets
		}
		
		for config in sync_configs:
			key = config.sync_doctype
			records = data.get(key)
			if key in processor_map and records:
				processor_map[key](records)
				total_items += len(records)
				# Commit after each doctype to prevent massive transactions and potential conflicts
				frappe.db.commit()
		
		# Consolidate all settings updates and save once to prevent "Document Modified" conflicts
		# Re-fetch settings from DB to get latest modified timestamp and prevent "Document Modified" error
		# during long-running sync processes where background jobs might update connection status.
		server_time = data.get("server_time")
		frappe.db.commit() # Flush any pending DB changes before re-fetching
		settings = frappe.get_doc("Console Device Settings", "Console Device Settings")
		
		# 1. Update child sync configurations
		synced_doctypes = data.keys()
		update_time = server_time or now()
		for config in settings.sync_configurations:
			if config.sync_doctype in synced_doctypes:
				config.last_synced_on = update_time
		
		# 2. Update global sync status
		settings.last_sync_time = update_time
		if is_background:
			settings.background_sync_status = f"Success: {total_items} items synced ({now()})"
		
		settings.save(ignore_permissions=True)
		frappe.db.commit()
		_log_progress(f"✅ [SYNC] Master Sync Complete. Total items: {total_items}", "success")
		
	except Exception as e:
		frappe.db.rollback()
		error_msg = f"Sync processing error: {str(e)}"
		_log_progress(f"❌ [SYNC] {error_msg}", "error")
		if is_background:
			settings.background_sync_status = f"Failed: {error_msg}"
			settings.save()
			frappe.db.commit()
		frappe.log_error(title="Master Data Sync Error", message=error_msg)
	
	# 3. Log Sync
	_log_sync(
		sync_type="Master Data",
		trigger_type="Background" if is_background else "Manual",
		status="Success" if not error_msg else "Failed",
		items_synced=total_items,
		duration=time.time() - start_time,
		error_log=error_msg,
		details=f"Server Time: {data.get('server_time')}" if data else None
	)

def _log_sync(sync_type, trigger_type, status, items_synced=0, duration=0, error_log=None, details=None):
    """Creates a Console Sync Log entry."""
    try:
        log = frappe.get_doc({
            "doctype": "Console Sync Log",
            "sync_type": sync_type,
            "trigger_type": trigger_type,
            "status": status,
            "sync_time": now(),
            "items_synced": items_synced,
            "duration": flt(duration, 2),
            "error_log": error_log,
            "details": details
        })
        log.insert(ignore_permissions=True)
        frappe.db.commit()
    except Exception as e:
        print(f"⚠️ Failed to create sync log: {str(e)}")

def _sync_item_groups(item_groups):
    print(f"- Item Groups ({len(item_groups)})")
    for ig in item_groups:
        _upsert_doc("Console Item Group", ig["name"], {
            "ops_name": ig["name"],
            "item_group_name": ig["name"],
            "is_group": ig.get("is_group", 0)
        })
    for ig in item_groups:
        parent = ig.get("parent_item_group")
        if parent and parent != "All Item Groups":
            frappe.db.set_value("Console Item Group", ig["name"], "parent_item_group", parent)

def _sync_uoms(uoms):
    print(f"- UOMs ({len(uoms)})")
    for uom in uoms:
        _upsert_doc("Console UOM", uom["name"], {
            "ops_name": uom["name"],
            "uom_name": uom["name"]
        })

def _sync_warehouses(warehouses):
    print(f"- Warehouses ({len(warehouses)})")
    for wh in warehouses:
        _upsert_doc("Console Warehouse", wh["name"], {
            "ops_name": wh["name"],
            "warehouse_name": wh["name"],
            "is_group": wh.get("is_group", 0),
            "warehouse_type": wh.get("warehouse_type")
        })
    for wh in warehouses:
        parent = wh.get("parent_warehouse")
        if parent:
            frappe.db.set_value("Console Warehouse", wh["name"], "parent_warehouse", parent)

def _sync_items(items):
    print(f"- Items ({len(items)})")
    for item in items:
        _upsert_doc("Console Item", item["item_code"], {
            "ops_name": item["name"],
            "item_code": item["item_code"],
            "item_name": item["item_name"],
            "item_group": item.get("item_group"),
            "stock_uom": item.get("stock_uom"),
            "has_batch_no": item.get("has_batch_no", 0),
            "has_serial_no": item.get("has_serial_no", 0),
            "default_bom": item.get("default_bom"),
            "default_warehouse": item.get("default_warehouse"),
            "quality_inspection_template": item.get("quality_inspection_template"),
            "item_aging": flt(item.get("item_aging", 0))
        })

def _sync_workstations(workstations):
    print(f"- Workstations ({len(workstations)})")
    for ws in workstations:
        _upsert_doc("Console Workstation", ws["name"], {
            "ops_name": ws["name"],
            "workstation_name": ws["name"]
        })

def _sync_operations(operations):
    print(f"- Operations ({len(operations)})")
    for op in operations:
        _upsert_doc("Console Operation", op["name"], {
            "ops_name": op["name"],
            "operation_name": op["name"]
        })

def _sync_boms(boms, bom_items):
    print(f"- BOMs ({len(boms)})")
    for bom in boms:
        _upsert_doc("Console BOM", bom["name"], {
            "ops_name": bom["name"],
            "item": bom.get("item"),
            "quantity": bom.get("quantity", 1.0),
            "uom": bom.get("uom"),
            "workstation": bom.get("workstation"),
            "operation": bom.get("operation"),
            "is_active_bom": 1
        })
    
    print(f"- BOM Items ({len(bom_items)})")
    # Group items by parent for easier processing
    bom_map = {}
    for item in bom_items:
        parent = item.get("parent")
        if parent not in bom_map:
            bom_map[parent] = []
        bom_map[parent].append(item)
    
    for bom_name, items in bom_map.items():
        if not frappe.db.exists("Console BOM", bom_name):
            # Try matching by ops_name if name doesn't match
            bom_name = frappe.db.get_value("Console BOM", {"ops_name": bom_name}, "name")
            if not bom_name:
                continue
            
        # Clear existing items to ensure fresh sync
        frappe.db.delete("Console BOM Item", {"parent": bom_name})
        
        for idx, item in enumerate(items):
            frappe.get_doc({
                "doctype": "Console BOM Item",
                "parent": bom_name,
                "parenttype": "Console BOM",
                "parentfield": "bom_items",
                "idx": idx + 1,
                "item_code": item.get("item_code"),
                "qty": item.get("qty"),
                "uom": item.get("uom"),
                "is_active": 1
            }).insert(ignore_permissions=True)

def _sync_employees(employees):
    print(f"- Employees ({len(employees)})")
    for emp in employees:
        _upsert_doc("Console Employee", emp["name"], {
            "ops_name": emp["name"],
            "employee_id": emp["name"],
            "employee_name": emp["employee_name"],
            "user_id": emp.get("user_id"),
            "role": emp.get("designation"),
            "status": "Active"
        })

def _sync_deflashing_vendors(vendors):
    print(f"- Deflashing Vendors ({len(vendors)})")
    for v in vendors:
        # name == the DFxxx code (Console Deflashing Vendor autonames by `code`);
        # the same code is the Ops Supplier / inventory-dimension value.
        _upsert_doc("Console Deflashing Vendor", v["name"], {
            "code": v["name"],
            "vendor_name": v.get("supplier_name") or v["name"],
            "supplier": v["name"],
            "ops_name": v["name"],
        })

def _sync_users(users):
    print(f"- Users ({len(users)})")
    for user_data in users:
        try:
            user_id = user_data["name"]
            # 1. Create/Update the standard Frappe User
            if not frappe.db.exists("User", user_id):
                new_user = frappe.new_doc("User")
                new_user.email = user_id
                new_user.first_name = user_data.get("full_name") or user_id
                new_user.send_welcome_email = 0
                new_user.user_type = "System User"
                new_user.enabled = 1
                new_user.insert(ignore_permissions=True)
                from frappe.utils.password import update_password
                update_password(user_id, "ConsoleUser@2026!")
                print(f"   + Created system user: {user_id}")
            else:
                user_doc = frappe.get_doc("User", user_id)
                needs_save = False
                if user_doc.first_name != (user_data.get("full_name") or user_id):
                    user_doc.first_name = user_data.get("full_name") or user_id
                    needs_save = True
                if not user_doc.enabled:
                    user_doc.enabled = 1
                    needs_save = True
                if needs_save:
                    user_doc.save(ignore_permissions=True)
                    print(f"   ~ Updated system user: {user_id}")

            # 2. Password sync removed — password hashes are no longer exposed by the ERP API.
            #    Console users authenticate locally or via OAuth/API key.

            # 3. Sync Roles
            if user_data.get("roles"):
                user_doc = frappe.get_doc("User", user_id)
                existing_roles = [r.role for r in user_doc.roles]
                target_roles = user_data["roles"]
                
                # Role "Desk User" is often required for UI access in some Frappe versions
                if "Desk User" not in target_roles and frappe.db.exists("Role", "Desk User"):
                    target_roles.append("Desk User")

                added = 0
                for role in target_roles:
                    if role not in existing_roles and frappe.db.exists("Role", role):
                        user_doc.add_roles(role)
                        added += 1
                
                if added > 0:
                    user_doc.save(ignore_permissions=True)
                    print(f"   * Added {added} roles to {user_id}")

            # 4. Link & Update Console User DocType
            emp_id = frappe.db.get_value("Console Employee", {"user_id": user_id}, "name")
            _upsert_doc("Console User", user_id, {
                "ops_name": user_id,
                "username": user_id,
                "full_name": user_data["full_name"],
                "email": user_id,
                "roles": ", ".join(user_data.get("roles", [])),
                "local_user": user_id,
                "employee_id": emp_id
            })
        except Exception as user_err:
            print(f"   ❌ Error syncing user {user_data.get('name')}: {str(user_err)}")
            frappe.log_error(title="Console User Sync Error", message=f"User: {user_data.get('name')}\nError: {user_err}")

def _sync_batches(batches):
	print(f"- Batches ({len(batches)})")
	valid_batches = 0
	for b in batches:
		item_code = b.get("item_code")
		if not item_code:
			continue
			
		_upsert_doc("Console Batch", b["name"], {
			"ops_name": b["name"],
			"item_code": item_code,
			"batch_id": b.get("batch_id"),
			"expiry_date": b.get("expiry_date"),
			"manufacturing_date": b.get("manufacturing_date"),
			"spp_batch_no": b.get("spp_batch_no"),
			"barcode": b.get("barcode")
		})

def _sync_sheeting_clips(clips):
	print(f"- Sheeting Clips ({len(clips)})")
	for c in clips:
		clip_name = c.get("name")
		if not clip_name: continue
		
		_upsert_doc("Console Sheeting Clip", clip_name, {
			"clip_name": c.get("clip_name") or clip_name,
			"barcode_text": c.get("barcode_text") or clip_name
		})

def _sync_quality_inspections(qis, readings):
	print(f"- Quality Inspections ({len(qis)})")
	for qi in qis:
		_upsert_doc("Console Quality Inspection", qi["name"], {
			"qi_name": qi["name"],
			"ops_name": qi["name"],
			"item_code": qi["item_code"],
			"batch_no": qi["batch_no"],
			"qty": qi["sample_size"],
			"status": qi["status"],
			"creation_date": qi["creation"],
			"deviation_reason": qi["deviation_reason"],
			"reference_type": qi.get("reference_type"),
			"reference_name": qi.get("reference_name")
		})
	
	print(f"- QI Readings ({len(readings)})")
	# Group readings by parent
	qi_map = {}
	for r in readings:
		parent = r.get("parent")
		if parent not in qi_map:
			qi_map[parent] = []
		qi_map[parent].append(r)
	
	for qi_name, items in qi_map.items():
		if not frappe.db.exists("Console Quality Inspection", qi_name):
			continue
			
		# Clear existing readings
		frappe.db.delete("Console Quality Inspection Reading", {"parent": qi_name})
		
		for idx, item in enumerate(items):
			frappe.get_doc({
				"doctype": "Console Quality Inspection Reading",
				"parent": qi_name,
				"parenttype": "Console Quality Inspection",
				"parentfield": "readings",
				"idx": idx + 1,
				"specification": item.get("specification"),
				"min_value": item.get("min_value"),
				"max_value": item.get("max_value"),
				"reading_1": item.get("reading_1"),
				"status": item.get("status")
			}).insert(ignore_permissions=True)

def _sync_quality_config_params(params):
	print(f"- Quality Parameters ({len(params)})")
	for p in params:
		_upsert_doc("Console Quality Parameter", p["name"], {
			"parameter": p["name"],
			"description": p.get("description"),
			"parameter_group": p.get("parameter_group")
		})

def _sync_quality_config_templates(templates):
	print(f"- Quality Templates ({len(templates)})")
	for t in templates:
		_upsert_doc("Console Quality Inspection Template", t["name"], {
			"template_name": t["name"],
			"ops_name": t["name"]
		})

def _sync_quality_config_template_params(template_params):
	print(f"- Quality Template Parameters ({len(template_params)})")
	t_map = {}
	for tp in template_params:
		parent = tp.get("parent")
		if parent not in t_map:
			t_map[parent] = []
		t_map[parent].append(tp)
	
	for template_name, items in t_map.items():
		if not frappe.db.exists("Console Quality Inspection Template", template_name):
			continue
		
		try:
			# Clear existing to ensure fresh sync
			frappe.db.delete("Console Quality Inspection Template Parameter", {"parent": template_name})
			
			for idx, item in enumerate(items):
				spec = item.get("specification")
				if not spec:
					print(f"   ⚠️ Skipping row in {template_name}: Missing Specification")
					continue
				
				# Ensure specification master exists in Console
				if not frappe.db.exists("Console Quality Parameter", spec):
					print(f"   ⚠️ Skipping row in {template_name}: Parameter {spec} not found in masters")
					continue

				frappe.get_doc({
					"doctype": "Console Quality Inspection Template Parameter",
					"parent": template_name,
					"parenttype": "Console Quality Inspection Template",
					"parentfield": "parameters",
					"idx": idx + 1,
					"specification": spec,
					"numeric": item.get("numeric", 1),
					"min_value": flt(item.get("min_value", 0)),
					"max_value": flt(item.get("max_value", 0)),
					"value": item.get("value"),
					"acceptance_formula": item.get("acceptance_formula")
				}).insert(ignore_permissions=True)
		except Exception as e:
			print(f"   ❌ Error syncing parameters for {template_name}: {str(e)}")
			frappe.log_error(title="QI Template Parameters Sync Error", message=f"Template: {template_name}\nError: {str(e)}")


def _sync_spp_defect_types(defects):
	"""Mirror Ops SPP Defect Type → Console SPP Defect Type (read-only cache).

	Replaces the pre-realign _sync_spp_qc_parameters function which targeted
	the deprecated Console SPP QC Parameter doctype.
	"""
	print(f"- SPP Defect Types ({len(defects)})")
	for d in defects:
		_upsert_doc("Console SPP Defect Type", d["name"], {
			"defect_code": d["defect_code"],
			"defect_label": d["defect_label"],
			"defect_alias": d.get("defect_alias"),
			"defect_category": d.get("defect_category"),
			"is_active": cint(d.get("is_active", 1)),
			"description": d.get("description"),
			"ops_name": d["name"],
			"last_synced": now(),
		})


def _sync_spp_inspection_templates(templates):
	"""Mirror Ops SPP Inspection Template → Console SPP Inspection Template.

	Ops uses native Item links; Console mirrors to Console Item. If a
	template references an item not yet synced to Console, the link is
	written through as-is (will resolve once Item sync catches up).
	"""
	print(f"- SPP Inspection Templates ({len(templates)})")
	for t in templates:
		_upsert_doc("Console SPP Inspection Template", t["name"], {
			"template_name": t["template_name"],
			"inspection_type": t["inspection_type"],
			"item_code": t.get("item_code"),
			"is_active": cint(t.get("is_active", 1)),
			"is_default_for_inspection_type": cint(t.get("is_default_for_inspection_type", 0)),
			"id_target": flt(t.get("id_target") or 0),
			"id_tolerance": flt(t.get("id_tolerance") or 0),
			"od_target": flt(t.get("od_target") or 0),
			"od_tolerance": flt(t.get("od_tolerance") or 0),
			"hardness_target": t.get("hardness_target"),
			"thickness_target": flt(t.get("thickness_target") or 0),
			"ops_name": t["name"],
			"last_synced": now(),
		})


def _sync_spp_inspection_template_defects(template_defects):
	"""Sync child rows for SPP Inspection Template defects.

	Groups by parent template, clears existing children for that template,
	then re-inserts in the order received. Skips rows referencing a defect
	type not yet present in Console master (will get picked up on next sync).
	"""
	print(f"- SPP Inspection Template Defects ({len(template_defects)})")
	t_map = {}
	for td in template_defects:
		parent = td.get("parent")
		if not parent:
			continue
		t_map.setdefault(parent, []).append(td)

	for template_name, rows in t_map.items():
		if not frappe.db.exists("Console SPP Inspection Template", template_name):
			print(f"   ⚠️  Parent {template_name!r} not synced yet — skipping defect rows")
			continue

		try:
			frappe.db.delete(
				"Console SPP Inspection Template Defect",
				{"parent": template_name},
			)

			for idx, row in enumerate(sorted(rows, key=lambda r: r.get("display_order") or 0)):
				defect_code = row.get("defect_type")
				if not defect_code:
					continue
				if not frappe.db.exists("Console SPP Defect Type", defect_code):
					print(f"   ⚠️  Defect {defect_code!r} not in Console master — skipping for {template_name}")
					continue

				frappe.get_doc({
					"doctype": "Console SPP Inspection Template Defect",
					"parent": template_name,
					"parenttype": "Console SPP Inspection Template",
					"parentfield": "defects",
					"idx": idx + 1,
					"defect_type": defect_code,
					"defect_label": row.get("defect_label"),
					"display_order": cint(row.get("display_order") or 0),
				}).insert(ignore_permissions=True)
		except Exception as e:
			print(f"   ❌ Error syncing defects for {template_name}: {e}")
			frappe.log_error(
				title="SPP Inspection Template Defects Sync Error",
				message=f"Template: {template_name}\nError: {e}",
			)


def _sync_assets(assets):
	"""Upsert physical Asset records (Blanking Bins + Moulds) from Ops.

	Replaces the lazy-stub Console Asset rows that were created with empty
	bin_weight/location fields. Enables Console to validate BDE bin scans
	(tare weight, location) and emit Asset Movement source_location
	declaratively from Console Process Template actions.

	Naming contract:
	- `Console Asset.autoname = field:asset_name`, so the doc name follows
	  the Ops Asset.asset_name (e.g. "BLB-00330", "MLD-2006-A"). This is the
	  human-readable identifier the rest of Console scans against.
	- The original Ops Asset.name (e.g. "ACC-ASS-2021-00168") is stored
	  separately in `ops_name`. `_upsert_doc` uses this to rename existing
	  stub rows (created by the old lazy-stub path that used Ops name as
	  the Console Asset name) to the canonical asset_name-based key.
	"""
	print(f"- Assets ({len(assets)})")
	skipped_no_name = 0
	for a in assets:
		# Console Asset.autoname = field:asset_name, so a row without an
		# asset_name from Ops can't be keyed safely. Falling back to the Ops
		# autoname (ACC-ASS-XXXXX) would rename existing canonically-named
		# rows backwards (e.g. an MLD-* row created by Mould Specification
		# sync would get renamed to ACC-ASS-*).
		asset_name = a.get("asset_name")
		if not asset_name:
			skipped_no_name += 1
			continue
		_upsert_doc("Console Asset", asset_name, {
			"asset_name": asset_name,
			"item_code": a.get("item_code"),
			"item_name": a.get("item_name"),
			"barcode_text": a.get("barcode_text"),
			"bin_weight": flt(a.get("bin_weight") or 0),
			"location": a.get("location"),
			"status": a.get("status"),
			"company": a.get("company"),
			"asset_category": a.get("asset_category"),
			"ops_name": a["name"],
			"synced_at": now(),
		})
	if skipped_no_name:
		frappe.log_error(
			f"_sync_assets skipped {skipped_no_name} Ops Asset rows with empty asset_name",
			"_sync_assets",
		)


def _sync_blanking_bins(bins):
	print(f"- Blanking Bins ({len(bins)})")
	for b in bins:
		_upsert_doc("Console Blanking Bin", b["name"], {
			"barcode_text": b["bin_code"],
			"bin_weight": flt(b["bin_weight"]),
			"is_active": 1,
			"synced_at": now(),
			"ops_name": b["name"]
		})


def _sync_mould_specifications(specs):
	print(f"- Mould Specifications ({len(specs)})")
	for s in specs:
		_upsert_doc("Console Mould Specification", s["name"], {
			"naming_id": s["naming_id"],
			"mould_ref": s["mould_ref"],
			"compound_code": s["compound_code"],
			"spp_ref": s["spp_ref"],
			"mould_status": s["mould_status"],
			"noof_cavities": s.get("noof_cavities"),
			"cure_time": s.get("cure_time"),
			"no_of_piece": s["no_of_piece"],
			"no_of_cavity_per_blank": flt(s["no_of_cavity_per_blank"]),
			"shell_weight": flt(s["shell_weight"]),
			"pot_residue": flt(s["pot_residue"]),
			"avg_blank_wtproduct_gms": flt(s["avg_blank_wtproduct_gms"]),
			"wtpiece_avg_gms": flt(s["wtpiece_avg_gms"]),
			"wtlift_avg_gms": flt(s["wtlift_avg_gms"]),
			"ops_name": s["name"],
			"synced_at": now()
		})

		# Also ensure the mould exists as a Console Asset so it appears in dropdowns
		# Use spp_ref as item_code so moulds can be filtered by the production item they produce
		if s.get("mould_ref"):
			_upsert_doc("Console Asset", s["mould_ref"], {
				"asset_name": s["mould_ref"],
				"item_code": s.get("spp_ref"),  # spp_ref = production item this mould produces
				"item_name": s.get("asset_item_name"),
				"is_active": 1 if s.get("mould_status") == "ACTIVE" else 0,
				"ops_name": s["mould_ref"],
				"synced_at": now()
			})
		
		# Sync child table: Blank Specifications
		blank_specs = s.get("blank_specifications", [])
		if blank_specs:
			# Clear existing child rows
			frappe.db.delete("Console Mould Blank Specification", {"parent": s["name"]})
			for idx, row in enumerate(blank_specs):
				frappe.get_doc({
					"doctype": "Console Mould Blank Specification",
					"parent": s["name"],
					"parenttype": "Console Mould Specification",
					"parentfield": "blank_specifications",
					"idx": idx + 1,
					"blank_type": row.get("blank_type"),
					"blank_width_mm": flt(row.get("blank_width_mm")),
					"blank_length_mm": flt(row.get("blank_length_mm")),
					"blank_thickness_mm": flt(row.get("blank_thickness_mm")),
					"no_of_piece": flt(row.get("no_of_piece")),
					"wtpiece_min_gms": flt(row.get("wtpiece_min_gms")),
					"wtpiece_max_gms": flt(row.get("wtpiece_max_gms")),
					"wtpiece_avg_gms": flt(row.get("wtpiece_avg_gms")),
					"wtlift_min_gms": flt(row.get("wtlift_min_gms")),
					"wtlift_max_gms": flt(row.get("wtlift_max_gms")),
					"wtlift_avg_gms": flt(row.get("wtlift_avg_gms"))
				}).insert(ignore_permissions=True)

def _sync_product_mould_definitions(defs):
	"""Mirror Ops Product Mould Definition -> Console Product Mould Definition.

	Keyed by mould_ref (both sides autoincrement their names, so the stable
	business key is the mould). Replaces the operations + blank-spec children
	on each sync.

	The customer-inspection gate is PER OPERATION (carried on each child row:
	requires_customer_inspection + qc_template). Parent-level customer fields
	were removed.
	"""
	print(f"- Product Mould Definitions ({len(defs)})")
	for d in defs:
		mould_ref = d.get("mould_ref")
		if not mould_ref:
			continue

		values = {
			"mould_ref": mould_ref,
			"mould_item_name": d.get("mould_item_name"),
			"spp_ref": d.get("spp_ref"),
			"compound": d.get("compound"),
			"mould_status": d.get("mould_status"),
			"mould_type": d.get("mould_type"),
			"mould_size": d.get("mould_size"),
			"release_spray": d.get("release_spray"),
			"naming_id": d.get("naming_id"),
			"is_active": cint(d.get("is_active")),
			"noof_cavities": d.get("noof_cavities"),
			"cure_time": cint(d.get("cure_time")),
			"no_of_piece": d.get("no_of_piece"),
			"no_of_cavity_per_blank": flt(d.get("no_of_cavity_per_blank")),
			"pot_residue": flt(d.get("pot_residue")),
			"avg_blank_wtproduct_gms": flt(d.get("avg_blank_wtproduct_gms")),
			"avg_product_wt": flt(d.get("avg_product_wt")),
			"avg_mat_wt": flt(d.get("avg_mat_wt")),
			"one_no_qty_equal_kgs": flt(d.get("one_no_qty_equal_kgs")),
			"wtpiece_avg_gms": flt(d.get("wtpiece_avg_gms")),
			"wtlift_avg_gms": flt(d.get("wtlift_avg_gms")),
			"ops_name": d.get("name"),
		}

		existing = frappe.db.get_value(
			"Console Product Mould Definition", {"mould_ref": mould_ref}, "name"
		)
		if existing:
			doc = frappe.get_doc("Console Product Mould Definition", existing)
			doc.update(values)
		else:
			doc = frappe.get_doc({"doctype": "Console Product Mould Definition", **values})

		doc.last_synced = now()
		doc.sync_hash = _calculate_hash(values)

		# Replace finishing operations (ordered) — carries the per-op gate fields.
		doc.set("operations", [])
		for op in (d.get("operations") or []):
			doc.append("operations", {
				"operation": op.get("operation"),
				"is_mandatory": cint(op.get("is_mandatory")),
				"notes": op.get("notes"),
				"requires_customer_inspection": cint(op.get("requires_customer_inspection")),
				"qc_template": op.get("qc_template"),
			})

		# Replace blank/preform specifications
		doc.set("blank_specifications", [])
		for row in (d.get("blank_specifications") or []):
			doc.append("blank_specifications", {
				"blank_type": row.get("blank_type"),
				"blank_width_mm": flt(row.get("blank_width_mm")),
				"blank_length_mm": flt(row.get("blank_length_mm")),
				"blank_thickness_mm": flt(row.get("blank_thickness_mm")),
				"no_of_piece": flt(row.get("no_of_piece")),
				"wtpiece_min_gms": flt(row.get("wtpiece_min_gms")),
				"wtpiece_max_gms": flt(row.get("wtpiece_max_gms")),
				"wtpiece_avg_gms": flt(row.get("wtpiece_avg_gms")),
				"wtlift_min_gms": flt(row.get("wtlift_min_gms")),
				"wtlift_max_gms": flt(row.get("wtlift_max_gms")),
				"wtlift_avg_gms": flt(row.get("wtlift_avg_gms")),
			})

		# Replace Production Items (compound + shell raw materials)
		doc.set("production_items", [])
		for row in (d.get("production_items") or []):
			doc.append("production_items", {
				"item": row.get("item"),
				"item_group": row.get("item_group"),
			})

		# Replace Insert Specification (shell + other inserts, per-piece weight)
		doc.set("insert_specifications", [])
		for row in (d.get("insert_specifications") or []):
			doc.append("insert_specifications", {
				"item_code": row.get("item_code"),
				"item_group": row.get("item_group"),
				"weight": flt(row.get("weight")),
				"no_of_piece": cint(row.get("no_of_piece")),
			})

		# Replace Required Certifications
		doc.set("required_certifications", [])
		for row in (d.get("required_certifications") or []):
			doc.append("required_certifications", {
				"certification": row.get("certification"),
				"notes": row.get("notes"),
			})

		# Replace Fixture Ref (Asset names) + Allowed Work Stations
		doc.set("fixture_ref", [])
		for row in (d.get("fixture_ref") or []):
			doc.append("fixture_ref", {"fixture": row.get("fixture")})
		doc.set("allowed_workstations", [])
		for row in (d.get("allowed_workstations") or []):
			doc.append("allowed_workstations", {"workstation": row.get("workstation")})

		doc.flags.ignore_links = True
		# Trusted Ops mirror — skip Console-side business guards (F-BOM/terminal/
		# unique) so a single PMD can never abort the whole master sync.
		doc.flags.from_sync = True
		doc.save(ignore_permissions=True)


# Removed _update_config_timestamps as it is now integrated into sync_master_data to prevent conflicts

def _upsert_doc(doctype, name, values):
    sync_hash = _calculate_hash(values)
    values["sync_hash"] = sync_hash
    values["last_synced"] = now()
    values["is_active"] = 1

    # Idempotent approach: Try to get existing, update if needed. Fallback to insert.
    doc = None
    if frappe.db.exists(doctype, name):
        doc = frappe.get_doc(doctype, name)
    elif values.get("ops_name"):
        existing_name = frappe.db.get_value(doctype, {"ops_name": values["ops_name"]}, "name")
        if existing_name:
            if existing_name != name:
                print(f"⚠️ Renaming {doctype} from {existing_name} to {name} to match Ops")
                frappe.rename_doc(doctype, existing_name, name, force=1)
            doc = frappe.get_doc(doctype, name)

    if doc:
        if getattr(doc, 'sync_hash', None) != sync_hash:
            doc.update(values)
            doc.flags.ignore_links = True
            doc.save(ignore_permissions=True)
        return doc
    else:
        try:
            values["name"] = name
            doc = frappe.get_doc({"doctype": doctype, **values})
            doc.insert(ignore_permissions=True, ignore_links=True)
            return doc
        except frappe.DuplicateEntryError:
            # Race condition recovery: If it was created between check and insert, update it
            doc = frappe.get_doc(doctype, name)
            if getattr(doc, 'sync_hash', None) != sync_hash:
                doc.update(values)
                doc.save(ignore_permissions=True)
            return doc

def _calculate_hash(data_dict):
    clean_data = {k: v for k, v in data_dict.items() if k not in ["last_synced", "sync_hash", "is_active"]}
    data_str = json.dumps(clean_data, sort_keys=True).encode('utf-8')
    return hashlib.md5(data_str).hexdigest()

def _ensure_qi_sync_config(settings):
	"""Maintain Device Settings sync_configurations for QI + SPP QC masters.

	- Adds 'Quality Inspection' if missing.
	- Adds the new SPP QC masters (Defect Type / Inspection Template / *Defect)
	  if missing.
	- Removes deprecated 'SPP QC Parameter / Template / Template Parameter'
	  entries left over from the pre-realign sync config (their target
	  doctypes no longer exist on Console).
	"""
	deprecated = {"SPP QC Parameter", "SPP QC Template", "SPP QC Template Parameter"}
	to_keep = []
	removed = []
	for c in settings.sync_configurations:
		if c.sync_doctype in deprecated:
			removed.append(c.sync_doctype)
			continue
		to_keep.append(c)

	updated = False
	if removed:
		settings.sync_configurations = to_keep
		updated = True
		for dt in removed:
			print(f"🧹 [SYNC] Removed deprecated '{dt}' from Device Settings")

	existing = [c.sync_doctype for c in settings.sync_configurations]

	required = [
		("Quality Inspection", 0),
		("SPP Defect Type", 0),
		("SPP Inspection Template", 0),
		("SPP Inspection Template Defect", 0),
		("Blanking Bin", 28),
		("Work Plan Item Target", 30),
	]
	for dt, priority in required:
		row = next((c for c in settings.sync_configurations if c.sync_doctype == dt), None)
		if not row:
			settings.append("sync_configurations", {
				"sync_doctype": dt,
				"is_enabled": 1,
				"sync_priority": priority
			})
			updated = True
			print(f"✅ [SYNC] Auto-added '{dt}' to Device Settings")
		elif not row.is_enabled:
			row.is_enabled = 1
			updated = True
			print(f"✅ [SYNC] Re-enabled '{dt}' in Device Settings")

	if updated:
		settings.save(ignore_permissions=True)
		frappe.db.commit()

def _sync_shift_types(shift_types):
	print(f"- Shift Types ({len(shift_types)})")
	for s in shift_types:
		_upsert_doc("Console Shift Type", s["name"], {
			"ops_name": s["name"],
			"start_time": s.get("start_time"),
			"end_time": s.get("end_time"),
			"shift_series": s.get("shift_series"),
			"is_active": 1
		})

def _sync_press_mould_specifications(specs):
	print(f"- Press Mould Specifications ({len(specs)})")
	for s in specs:
		_upsert_doc("Console Press Mould Specification", s["name"], {
			"ops_name": s["name"],
			"press": s.get("press"),
			"mould": s.get("mould"),
			"bottom_plate_temp": s.get("bottom_plate_temp"),
			"top_plate_temp": s.get("top_plate_temp"),
			"low_pressure_setting": s.get("low_pressure_setting"),
			"high_pressure_setting": s.get("high_pressure_setting")
		})


def _sync_work_plan_item_targets(targets):
	"""
	Sync Work Plan Item Target records from Ops into the local
	Console Work Plan Item Target cache.
	Each record is keyed by its ops name (e.g. 'WPIT-0001').
	The Work Planning screen queries this cache to auto-fill Planned Qty.
	"""
	print(f"- Work Plan Item Targets ({len(targets)})")
	for t in targets:
		values = {
			"ops_name": t["name"],
			"item": t.get("item"),
			"target_qty": t.get("target_qty") or 0.0
		}
		# Ops currently stores these targets without their shift-length tag
		# (shift_type = the duration, e.g. "8:00:00"). Only overwrite when Ops
		# actually sends a value — otherwise preserve the locally-backfilled tag
		# so a re-sync doesn't blank out the Planned-Qty lookup key.
		if t.get("shift_type"):
			values["shift_type"] = t.get("shift_type")
		if t.get("shift_series"):
			values["shift_series"] = t.get("shift_series")
		_upsert_doc("Console Work Plan Item Target", t["name"], values)


def _sync_spp_material_receipts(receipts):
	"""Mirror Ops SPP Material Receipt -> Console SPP Material Receipt.

	Keyed by ops_name (the Ops doc name). Replaces child items on each sync.
	"""
	print(f"- SPP Material Receipts ({len(receipts)})")
	for r in receipts:
		ops_name = r.get("name")
		if not ops_name:
			continue

		values = {
			"ops_name": ops_name,
			"stock_entry": r.get("stock_entry"),
			"receipt_date": r.get("receipt_date"),
			"company": r.get("company"),
			"remarks": r.get("remarks"),
		}

		existing = frappe.db.get_value(
			"Console SPP Material Receipt", {"ops_name": ops_name}, "name"
		)
		if existing:
			doc = frappe.get_doc("Console SPP Material Receipt", existing)
			doc.update(values)
		else:
			doc = frappe.get_doc({"doctype": "Console SPP Material Receipt", **values})

		doc.set("items", [])
		for item in (r.get("items") or []):
			doc.append("items", {
				"item_code": item.get("item_code"),
				"item_name": item.get("item_name"),
				"batch_no": item.get("batch_no"),
				"mix_barcode": item.get("mix_barcode"),
				"spp_batch_no": item.get("spp_batch_no"),
				"product_mould_definition": item.get("product_mould_definition"),
				"one_no_qty_equal_kgs": flt(item.get("one_no_qty_equal_kgs")),
				"qty": flt(item.get("qty")),
				"uom": item.get("uom"),
				"warehouse": item.get("warehouse"),
			})

		doc.flags.ignore_links = True
		doc.save(ignore_permissions=True)
