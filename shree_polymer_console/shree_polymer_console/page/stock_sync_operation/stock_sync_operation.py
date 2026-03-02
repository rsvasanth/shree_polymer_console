import frappe
import os
from frappe.utils import format_datetime

@frappe.whitelist()
def get_html():
    """Returns the HTML for the page template"""
    template_path = os.path.join(
        frappe.get_app_path("shree_polymer_console"),
        "shree_polymer_console",
        "page",
        "stock_sync_operation",
        "stock_sync_operation.html"
    )
    with open(template_path, "r") as f:
        return f.read()

@frappe.whitelist()
def get_dashboard_stats():
    """Fetch metrics for the top dashboard"""
    total_records = frappe.db.count("Console Stock Cache")
    
    # Get last full sync status (Console Sync Log)
    full_sync = frappe.db.get_list(
        "Console Sync Log",
        filters={"sync_type": "Full Stock Sync"},
        fields=["sync_time", "status", "items_synced", "duration"],
        order_by="creation DESC",
        limit_page_length=1
    )
    
    # Get last delta sync status
    delta_sync = frappe.db.get_list(
        "Console Sync Log",
        filters={"sync_type": "Stock Deltas"},
        fields=["sync_time", "status", "items_synced", "duration"],
        order_by="creation DESC",
        limit_page_length=1
    )
    
    # Get last proactive sync
    proactive_sync = frappe.db.get_list(
        "Console Sync Log",
        filters={"sync_type": "Proactive Sync"},
        fields=["sync_time", "status", "items_synced"],
        order_by="creation DESC",
        limit_page_length=1
    )
    
    # Cursor position from Console Sync Configuration
    last_event_id = frappe.db.get_single_value("Console Sync Configuration", "last_synced_event_id") or 0

    # Pending events in queue (events on Ops after our cursor)
    pending_events = None
    try:
        from shree_polymer_console.shree_polymer_console.stock_sync import call_ops_api
        events = call_ops_api(
            "shree_polymer_ops.sync_api.get_stock_deltas",
            last_event_id=last_event_id
        )
        pending_events = len(events) if events else 0
    except Exception:
        pending_events = None

    settings = frappe.get_single("Console Device Settings")
    
    return {
        "total_records": f"{total_records:,}",
        "last_full": _format_log_display(full_sync),
        "last_delta": _format_log_display(delta_sync),
        "last_proactive": _format_log_display(proactive_sync),
        "ops_connection": settings.connection_status or "Unknown",
        "last_event_id": last_event_id,
        "pending_events": pending_events if pending_events is not None else "—",
    }

def _format_log_display(log_entry):
    if not log_entry:
        return "<span class='text-muted'>Never</span>"
    entry = log_entry[0]
    time_str = format_datetime(entry.sync_time, "medium")
    color = "success" if entry.status == "Success" else ("warning" if entry.status == "Warning" else "danger")
    items = entry.get("items_synced") or 0
    return f"{time_str} &nbsp;<span class='indicator-right {color}'>{entry.status}</span>&nbsp;<span class='text-muted'>({items:,} records)</span>"

@frappe.whitelist()
def get_warehouses():
    """Fetch the list of relevant warehouses from Ops site"""
    try:
        from shree_polymer_console.shree_polymer_console.stock_sync import call_ops_api
        warehouses = call_ops_api("shree_polymer_ops.sync_api.get_relevant_warehouses")
        return warehouses or []
    except Exception as e:
        frappe.log_error(f"Failed to fetch warehouses from Ops: {str(e)}")
        return []

@frappe.whitelist()
def reset_event_cursor():
    """Reset the last_synced_event_id to 0, forcing next delta sync to re-pull all events."""
    frappe.only_for("System Manager")
    frappe.db.set_single_value("Console Sync Configuration", "last_synced_event_id", 0)
    frappe.db.commit()
    return {"status": "success", "message": "Event cursor reset to 0. Next delta sync will re-pull all events."}

@frappe.whitelist()
def trigger_background_sync(method_path, params=None):
    """Enqueues a manual sync job in the background to prevent UI freezing."""
    # Ensure only authorized methods are called
    allowed_methods = [
        "shree_polymer_console.shree_polymer_console.stock_sync.sync_stock_snapshot",
        "shree_polymer_console.shree_polymer_console.stock_sync.sync_stock_deltas",
        "shree_polymer_console.shree_polymer_console.sync_handler.sync_master_data"
    ]
    
    if method_path not in allowed_methods:
        frappe.throw("Unauthorized method.")
        
    kwargs = {}
    if params:
        import json
        try:
            kwargs = json.loads(params)
        except Exception:
            frappe.throw("Invalid parameters format.")

    # Enqueue in the long queue
    job = frappe.enqueue(
        method_path,
        queue="long",
        timeout=1500,
        trigger_type="Manual (Desk)",
        **kwargs
    )
    
    # Immediately notify the frontend that we started
    msg_suffix = f" with {len(kwargs.get('warehouse_filters', []))} filters" if kwargs.get('warehouse_filters') else ""
    frappe.publish_realtime("stock_sync_progress", {
        "message": f"Background job queued: {method_path.split('.')[-1]}{msg_suffix}",
        "status": "info",
        "job_id": job.id
    })
    
    return {"status": "success", "job_id": job.id}
