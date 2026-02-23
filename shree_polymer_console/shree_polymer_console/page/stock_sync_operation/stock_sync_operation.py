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
    
    # Get last full sync status
    full_sync = frappe.db.get_list(
        "Stock Sync Log",
        filters={"sync_type": "Full Snapshot"},
        fields=["sync_timestamp", "status"],
        order_by="creation DESC",
        limit_page_length=1
    )
    
    # Get last delta sync status
    delta_sync = frappe.db.get_list(
        "Stock Sync Log",
        filters={"sync_type": "Delta Updates"},
        fields=["sync_timestamp", "status"],
        order_by="creation DESC",
        limit_page_length=1
    )
    
    settings = frappe.get_single("Console Device Settings")
    
    return {
        "total_records": f"{total_records:,}",
        "last_full": _format_log_display(full_sync),
        "last_delta": _format_log_display(delta_sync),
        "ops_connection": settings.connection_status or "Unknown"
    }

def _format_log_display(log_entry):
    if not log_entry:
        return "<span class='text-muted'>Never</span>"
    entry = log_entry[0]
    time_str = format_datetime(entry.sync_timestamp, "medium")
    color = "success" if entry.status == "Success" else ("warning" if entry.status == "Warning" else "danger")
    return f"{time_str} <span class='indicator-right {color}'>{entry.status}</span>"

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
