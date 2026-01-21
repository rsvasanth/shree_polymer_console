"""
Script to create/update individual master DocTypes for Shree Polymer Console
Run via: bench --site smartscreen.local execute shree_polymer_console.create_masters.main
"""

import frappe

def create_doctype(dt_dict):
    if frappe.db.exists("DocType", dt_dict["name"]):
        doc = frappe.get_doc("DocType", dt_dict["name"])
        # Simple update: replace fields to match new definition
        doc.fields = []
        for f in dt_dict["fields"]:
            doc.append("fields", f)
        doc.save(ignore_permissions=True)
        print(f"✅ Updated {dt_dict['name']}")
        return
    
    doc = frappe.get_doc(dt_dict)
    doc.insert(ignore_permissions=True)
    print(f"✅ Created {dt_dict['name']}")

def main():
    module = "Shree Polymer Console"
    
    # Standard sync fields
    sync_fields = [
        {"fieldname": "sync_section", "fieldtype": "Section Break", "label": "Sync Details"},
        {"fieldname": "ops_name", "fieldtype": "Data", "label": "Original Name (Ops)", "unique": 1, "in_list_view": 1},
        {"fieldname": "last_synced", "fieldtype": "Datetime", "label": "Last Synced", "read_only": 1},
        {"fieldname": "sync_hash", "fieldtype": "Data", "label": "Sync Hash", "read_only": 1},
        {"fieldname": "is_active", "fieldtype": "Check", "label": "Is Active", "default": "1"}
    ]

    # 1. Console Item Group
    create_doctype({
        "doctype": "DocType",
        "name": "Console Item Group",
        "module": module,
        "naming_rule": "By fieldname",
        "autoname": "field:item_group_name",
        "fields": [
            {"fieldname": "item_group_name", "fieldtype": "Data", "label": "Item Group Name", "unique": 1, "in_list_view": 1},
            {"fieldname": "parent_item_group", "fieldtype": "Link", "label": "Parent Item Group", "options": "Console Item Group"},
            {"fieldname": "is_group", "fieldtype": "Check", "label": "Is Group"}
        ] + sync_fields
    })

    # 2. Console UOM
    create_doctype({
        "doctype": "DocType",
        "name": "Console UOM",
        "module": module,
        "naming_rule": "By fieldname",
        "autoname": "field:uom_name",
        "fields": [
            {"fieldname": "uom_name", "fieldtype": "Data", "label": "UOM Name", "unique": 1, "in_list_view": 1}
        ] + sync_fields
    })

    # 3. Console Warehouse
    create_doctype({
        "doctype": "DocType",
        "name": "Console Warehouse",
        "module": module,
        "naming_rule": "By fieldname",
        "autoname": "field:warehouse_name",
        "fields": [
            {"fieldname": "warehouse_name", "fieldtype": "Data", "label": "Warehouse Name", "unique": 1, "in_list_view": 1},
            {"fieldname": "parent_warehouse", "fieldtype": "Link", "label": "Parent Warehouse", "options": "Console Warehouse"},
            {"fieldname": "is_group", "fieldtype": "Check", "label": "Is Group"},
            {"fieldname": "warehouse_type", "fieldtype": "Data", "label": "Warehouse Type"} # Changed to Data for flexibility
        ] + sync_fields
    })

    # 4. Console Item
    create_doctype({
        "doctype": "DocType",
        "name": "Console Item",
        "module": module,
        "naming_rule": "By fieldname",
        "autoname": "field:item_code",
        "fields": [
            {"fieldname": "item_code", "fieldtype": "Data", "label": "Item Code", "unique": 1, "in_list_view": 1},
            {"fieldname": "item_name", "fieldtype": "Data", "label": "Item Name", "in_list_view": 1},
            {"fieldname": "item_group", "fieldtype": "Link", "label": "Item Group", "options": "Console Item Group"},
            {"fieldname": "stock_uom", "fieldtype": "Link", "label": "Stock UOM", "options": "Console UOM"},
            {"fieldname": "has_batch_no", "fieldtype": "Check", "label": "Has Batch No"},
            {"fieldname": "has_serial_no", "fieldtype": "Check", "label": "Has Serial No"},
            {"fieldname": "default_bom", "fieldtype": "Data", "label": "Default BOM (Name)"},
            {"fieldname": "default_warehouse", "fieldtype": "Link", "label": "Default Warehouse", "options": "Console Warehouse"}
        ] + sync_fields
    })

    # 5. Console Workstation
    create_doctype({
        "doctype": "DocType",
        "name": "Console Workstation",
        "module": module,
        "naming_rule": "By fieldname",
        "autoname": "field:workstation_name",
        "fields": [
            {"fieldname": "workstation_name", "fieldtype": "Data", "label": "Workstation Name", "unique": 1, "in_list_view": 1}
        ] + sync_fields
    })

    # 6. Console Operation
    create_doctype({
        "doctype": "DocType",
        "name": "Console Operation",
        "module": module,
        "naming_rule": "By fieldname",
        "autoname": "field:operation_name",
        "fields": [
            {"fieldname": "operation_name", "fieldtype": "Data", "label": "Operation Name", "unique": 1, "in_list_view": 1}
        ] + sync_fields
    })

    # 7. Console BOM
    create_doctype({
        "doctype": "DocType",
        "name": "Console BOM",
        "module": module,
        "fields": [
            {"fieldname": "item", "fieldtype": "Link", "label": "Item", "options": "Console Item", "in_list_view": 1},
            {"fieldname": "quantity", "fieldtype": "Float", "label": "Quantity", "default": "1.0"},
            {"fieldname": "uom", "fieldtype": "Link", "label": "UOM", "options": "Console UOM"},
            {"fieldname": "is_active_bom", "fieldtype": "Check", "label": "Is Active", "default": "1"}
        ] + sync_fields
    })

    # 8. Console Employee
    create_doctype({
        "doctype": "DocType",
        "name": "Console Employee",
        "module": module,
        "naming_rule": "By fieldname",
        "autoname": "field:employee_id",
        "fields": [
            {"fieldname": "employee_id", "fieldtype": "Data", "label": "Employee ID", "unique": 1, "in_list_view": 1},
            {"fieldname": "employee_name", "fieldtype": "Data", "label": "Employee Name", "in_list_view": 1},
            {"fieldname": "user_id", "fieldtype": "Data", "label": "User ID Reference"},
            {"fieldname": "role", "fieldtype": "Data", "label": "Role", "in_list_view": 1},
            {"fieldname": "status", "fieldtype": "Select", "label": "Status", "options": "Active\nInactive\nLeft"}
        ] + sync_fields
    })

    # 9. Console User
    create_doctype({
        "doctype": "DocType",
        "name": "Console User",
        "module": module,
        "naming_rule": "By fieldname",
        "autoname": "field:username",
        "fields": [
            {"fieldname": "username", "fieldtype": "Data", "label": "Username", "unique": 1, "in_list_view": 1},
            {"fieldname": "full_name", "fieldtype": "Data", "label": "Full Name", "in_list_view": 1},
            {"fieldname": "email", "fieldtype": "Data", "label": "Email"},
            {"fieldname": "user_image", "fieldtype": "Attach Image", "label": "User Image"},
            {"fieldname": "roles", "fieldtype": "Small Text", "label": "Roles (Comma separated)"},
            {"fieldname": "local_user", "fieldtype": "Link", "label": "Local User Reference", "options": "User"},
            {"fieldname": "employee_id", "fieldtype": "Link", "label": "Employee ID", "options": "Console Employee"}
        ] + sync_fields
    })

    print("\n✅ Done creating/updating individual masters.")

def generate_default_pin(username):
    """Placeholder for PIN generation."""
    import hashlib
    return hashlib.md5(username.encode()).hexdigest()[:4]

if __name__ == "__main__":
    main()
