@frappe.whitelist()
def apply_bridge_result(reference_id, target, status, remote_name=None, error=None):
    """
    Global entry point for Bridge callbacks. 
    Uses the Document API to update both the Transaction Log and the Parent Record.
    """
    # 1. Update the Transaction Log
    log_name = frappe.db.get_value("Console Transaction Log", {"reference_id": reference_id}, "name")
    if log_name:
        try:
            log = frappe.get_doc("Console Transaction Log", log_name)
            log.status = status
            if target and target != "Both":
                log.target_system = target
            log.remote_reference_name = remote_name
            log.error_message = error
            log.save(ignore_permissions=True)
        except Exception as e:
            frappe.log_error(f"apply_bridge_result: Log update failed for {reference_id}", str(e))

    # 2. Update the Parent Record
    parent_doctypes = [
        "Console Master Batch Mixing",
        "Console Final Batch Mixing",
        "Console Sheeting Process",
        "Console Cut Bit Transfer",
        "Console Compound Deviation",
        "Console Compound Inspection",
        "Console Blanking DC Entry",
        "Console Blank Bin Issue",
        "Console SPP QC Inspection",
        "Console Work Planning"
    ]
    
    found = False
    for dt in parent_doctypes:
        parent_name = frappe.db.get_value(dt, {"reference_id": reference_id}, "name")
        if parent_name:
            try:
                doc = frappe.get_doc(dt, parent_name)
                # The DocType method will handle the parent-specific sync logic and auto-submission
                if hasattr(doc, 'apply_bridge_result'):
                    doc.apply_bridge_result(target, status, remote_name, error)
                found = True
                break
            except Exception as e:
                frappe.log_error(f"apply_bridge_result: Parent update failed for {dt} {parent_name}", str(e))
                return {"status": "Failed", "message": str(e)}

    return {"status": "Success", "found": found}
