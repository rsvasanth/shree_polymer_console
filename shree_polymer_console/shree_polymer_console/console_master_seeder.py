
import frappe
from frappe.utils import flt

def run():
    """Main entry point to create new master DocTypes"""
    create_console_mould_specification()
    apply_permissions()
    update_sync_configurations()
    frappe.db.commit()

def create_console_mould_specification():
    """Create Console Mould Specification and its child table"""
    if frappe.db.exists("DocType", "Console Mould Specification"):
        print("Console Mould Specification already exists")
    else:
        # 1. Child Table: Console Mould Blank Specification
        if not frappe.db.exists("DocType", "Console Mould Blank Specification"):
            blank_spec = frappe.get_doc({
                "doctype": "DocType",
                "name": "Console Mould Blank Specification",
                "module": "Shree Polymer Console",
                "istable": 1,
                "fields": [
                    {"fieldname": "blank_type", "fieldtype": "Data", "label": "Blank Type", "in_list_view": 1},
                    {"fieldname": "blank_width_mm", "fieldtype": "Float", "label": "Width (mm)", "in_list_view": 1},
                    {"fieldname": "blank_length_mm", "fieldtype": "Float", "label": "Length (mm)", "in_list_view": 1},
                    {"fieldname": "blank_thickness_mm", "fieldtype": "Float", "label": "Thickness (mm)", "in_list_view": 1},
                    {"fieldname": "no_of_piece", "fieldtype": "Float", "label": "No of Piece"},
                    {"fieldname": "wtpiece_min_gms", "fieldtype": "Float", "label": "Wt/Piece Min"},
                    {"fieldname": "wtpiece_max_gms", "fieldtype": "Float", "label": "Wt/Piece Max"},
                    {"fieldname": "wtpiece_avg_gms", "fieldtype": "Float", "label": "Wt/Piece Avg"},
                    {"fieldname": "wtlift_min_gms", "fieldtype": "Float", "label": "Wt/Lift Min"},
                    {"fieldname": "wtlift_max_gms", "fieldtype": "Float", "label": "Wt/Lift Max"},
                    {"fieldname": "wtlift_avg_gms", "fieldtype": "Float", "label": "Wt/Lift Avg"},
                ]
            })
            blank_spec.insert()
            print("✅ Created Console Mould Blank Specification")

        # 2. Main DocType: Console Mould Specification
        doc = frappe.get_doc({
            "doctype": "DocType",
            "name": "Console Mould Specification",
            "module": "Shree Polymer Console",
            "autoname": "field:naming_id",
            "track_changes": 1,
            "fields": [
                {"fieldname": "naming_id", "fieldtype": "Data", "label": "Naming ID", "unique": 1},
                {"fieldname": "mould_ref", "fieldtype": "Data", "label": "Mould Ref", "in_list_view": 1},
                {"fieldname": "compound_code", "fieldtype": "Data", "label": "Compound Code", "in_list_view": 1},
                {"fieldname": "spp_ref", "fieldtype": "Data", "label": "SPP Ref", "in_list_view": 1},
                {"fieldname": "mould_status", "fieldtype": "Data", "label": "Mould Status"},
                {"fieldname": "noof_cavities", "fieldtype": "Data", "label": "No of Cavities"},
                {"fieldname": "no_of_piece", "fieldtype": "Data", "label": "No of Piece"},
                {"fieldname": "no_of_cavity_per_blank", "fieldtype": "Float", "label": "Cavities per Blank"},
                {"fieldname": "shell_weight", "fieldtype": "Float", "label": "Shell Weight (Gms)"},
                {"fieldname": "pot_residue", "fieldtype": "Float", "label": "Pot Residue (Gms)"},
                {"fieldname": "avg_blank_wtproduct_gms", "fieldtype": "Float", "label": "Avg Blank Wt"},
                {"fieldname": "wtpiece_avg_gms", "fieldtype": "Float", "label": "Wt/Piece Avg"},
                {"fieldname": "wtlift_avg_gms", "fieldtype": "Float", "label": "Wt/Lift Avg"},
                {"fieldname": "ops_name", "fieldtype": "Data", "label": "Original Name (Ops)", "read_only": 1},
                {"fieldname": "synced_at", "fieldtype": "Datetime", "label": "Synced At", "read_only": 1},
                
                {"fieldname": "blank_specs_section", "fieldtype": "Section Break", "label": "Blank Specifications"},
                {"fieldname": "blank_specifications", "fieldtype": "Table", "label": "Blank Specifications", "options": "Console Mould Blank Specification"},
            ]
        })
        doc.insert()
        print("✅ Created Console Mould Specification")

def apply_permissions():
    """Apply permissions to newly created DocTypes"""
    for dt in ["Console Mould Specification", "Console Mould Blank Specification", "Console Blanking Bin"]:
        if frappe.db.exists("DocType", dt):
            doc = frappe.get_doc("DocType", dt)
            if not doc.permissions:
                doc.append("permissions", {
                    "role": "System Manager",
                    "read": 1, "write": 1, "create": 1, "delete": 1, "export": 1, "report": 1, "select": 1
                })
                doc.append("permissions", {
                    "role": "Administrator",
                    "read": 1, "write": 1, "create": 1, "delete": 1, "export": 1, "report": 1, "select": 1
                })
                doc.save()
                print(f"✅ Applied permissions to {dt}")

def update_sync_configurations():
    """Add new DocTypes to Console Device Settings sync list"""
    settings = frappe.get_doc("Console Device Settings", "Console Device Settings")
    existing = [c.sync_doctype for c in settings.sync_configurations]
    
    for dt in ["Blanking Bin", "Mould Specification", "Deflashing Vendor"]:
        if dt not in existing:
            settings.append("sync_configurations", {
                "sync_doctype": dt,
                "is_enabled": 1,
                "sync_priority": 5  # Medium priority
            })
            print(f"✅ Added {dt} to sync configurations")
    
    settings.save(ignore_permissions=True)
