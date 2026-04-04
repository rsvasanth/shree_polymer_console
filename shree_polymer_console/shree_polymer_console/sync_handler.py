"""
Master Data Sync Handler for Shree Polymer Console
Handles pulling data from Ops App via HTTP API.
Compatible with Multi-DNS and Remote Staging sites.
"""

import frappe
import json
import hashlib
import time
from frappe.utils import now, get_url, flt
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
        #url = f"{url}/api/method/shree_polymer_ops.sync_api.ping"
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
		
		# Find the minimum last_sync_time. If any config is None, we need to fetch everything.
		# If 'force' is True, we ignore all timestamps.
		min_last_sync = None
		if not force:
			all_recent = True
			for ts in sync_map.values():
				if ts is None:
					all_recent = False
					break
				if not min_last_sync or ts < min_last_sync:
					min_last_sync = ts
			
			if not all_recent:
				min_last_sync = None
				
		payload = {
			"doctypes": json.dumps(list(sync_map.keys())),
			"last_sync_time": min_last_sync
		}
		
		_log_progress(f"📡 [SYNC] Fetching updates from {settings.ops_site_url} (Since: {min_last_sync or 'Beginning - FULL SYNC'})...", "info")
		response = make_get_request(url, headers=headers, params=payload)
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
			"User": _sync_users,
			"Quality Parameter": _sync_quality_config_params,
			"Quality Inspection Template": _sync_quality_config_templates,
			"Quality Template Parameter": _sync_quality_config_template_params,
			"Batch": _sync_batches,
			"Mould Specification": lambda d: _sync_mould_specifications(
			d, data.get("blank_specifications", [])
			),
			"Item Bin Mapping": lambda data: _sync_item_bin_mapping(data),
			"Asset": lambda data: _sync_assets(data),
			"Blanking Bin": lambda data: _sync_blanking_bins(data),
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
def _sync_item_bin_mapping(records):
    print(f"- Item Bin Mapping ({len(records)})")

    for r in records:
        _upsert_doc("Console Item Bin Mapping", r.get("name"), {
            "ops_name": r.get("name"),
            "compound": r.get("compound"),
            "mat": r.get("mat"),
            "blanking_bin": r.get("blanking_bin"),
            "is_retired": r.get("is_retired"),
            "spp_batch_number": r.get("spp_batch_number"),
            "qty": r.get("qty"),
            "job_card": r.get("job_card"),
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

# Removed _update_config_timestamps as it is now integrated into sync_master_data to prevent conflicts
def _sync_mould_specifications(records, child_records):
    print(f"- Mould Specifications ({len(records)})")

    for r in records:
        _upsert_doc("Console Mould Specification", r["name"], {
            "ops_name": r["name"],
            "mould_ref": r.get("mould_ref"),
            "compound_code": r.get("compound_code"),
            "no_of_cavity_per_blank": r.get("no_of_cavity_per_blank"),
            "avg_blank_wtproduct_gms": r.get("avg_blank_wtproduct_gms"),
            "part_no": r.get("part_no"),
            "blank_length": r.get("blank_length"),
            "blank_width": r.get("blank_width"),
            "blank_thickness": r.get("blank_thickness")
        })

        # ✅ FIXED DELETE LOGIC
        parent_doc = frappe.db.get_value(
            "Console Mould Specification",
            {"ops_name": r["name"]},
            "name"
        )

        if parent_doc:
            frappe.db.delete("Console Blank Specification", {"parent": parent_doc})

    # ✅ INSERT CHILD
    for c in child_records:
        parent_doc = frappe.db.get_value(
            "Console Mould Specification",
            {"ops_name": c.get("parent")},
            "name"
        )

        if not parent_doc:
            continue

        frappe.get_doc({
            "doctype": "Console Blank Specification",
            "parent": parent_doc,
            "parenttype": "Console Mould Specification",
            "parentfield": "blank_specifications",
            "idx": c.get("idx"),

            "blank_type": c.get("blank_type"),
            "blank_width_mm": c.get("blank_width_mm"),
            "blank_thickness_mm": c.get("blank_thickness_mm"),
            "blank_length_mm": c.get("blank_length_mm"),
            "no_of_piece": c.get("no_of_piece"),
            "wtpiece_min_gms": c.get("wtpiece_min_gms"),
            "wtlift_min_gms": c.get("wtlift_min_gms"),
            "wtpiece_max_gms": c.get("wtpiece_max_gms"),
            "wtlift_max_gms": c.get("wtlift_max_gms"),
            "wtpiece_avg_gms": c.get("wtpiece_avg_gms"),
            "wtlift_avg_gms": c.get("wtlift_avg_gms")
        }).insert(ignore_permissions=True)
def _sync_item_bin_mappings(records):
    print(f"- Item Bin Mapping ({len(records)})")

    for r in records:
        _upsert_doc("Console Item Bin Mapping", r["name"], {
            "ops_name": r["name"],
            "compound": r.get("compound"),
            "mat": r.get("mat"),
            "blanking_bin": r.get("blanking_bin"),
            "is_retired": r.get("is_retired"),
            "spp_batch_number": r.get("spp_batch_number"),
            "qty": r.get("qty"),
            "job_card": r.get("job_card")
        })
def _sync_assets(records):
    print(f"- Assets ({len(records)})")

    for r in records:
        name = r.get("name")  # 🔥 OPS NAME

        if frappe.db.exists("Console Asset", name):
            doc = frappe.get_doc("Console Asset", name)
        else:
            doc = frappe.new_doc("Console Asset")
            doc.name = name  # 🔥 THIS MUST WORK NOW

        doc.asset_name = r.get("asset_name")
        doc.item_code = r.get("item_code")
        doc.location = r.get("location")
        doc.ops_name = name

        doc.save(ignore_permissions=True)
def _sync_blanking_bins(records):
    print(f"- Blanking Bins ({len(records)})")

    for r in records:
        name = r.get("bin_code") or r.get("name")

        if frappe.db.exists("Console Blanking Bin", name):
            doc = frappe.get_doc("Console Blanking Bin", name)
        else:
            doc = frappe.new_doc("Console Blanking Bin")
            doc.name = name

        doc.bin_code = r.get("bin_code")
        doc.bin_weight = r.get("bin_weight")
        doc.barcode_text = r.get("barcode_text")
        doc.ops_name = r.get("name")

        doc.save(ignore_permissions=True)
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
        if doc.sync_hash != sync_hash:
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
            if doc.sync_hash != sync_hash:
                doc.update(values)
                doc.save(ignore_permissions=True)
            return doc

def _calculate_hash(data_dict):
    clean_data = {k: v for k, v in data_dict.items() if k not in ["last_synced", "sync_hash", "is_active"]}
    data_str = json.dumps(clean_data, sort_keys=True).encode('utf-8')
    return hashlib.md5(data_str).hexdigest()
