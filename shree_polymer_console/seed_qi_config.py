import frappe
from frappe import _

def seed_quality_inspection_config():
    print("Starting Quality Inspection Seeding...")
    
    # 1. Define Standard Parameters
    # We ensure these exist as "Quality Inspection Parameter" doctypes
    parameters = [
        {"parameter": "HARDNESS", "description": "Shore A Hardness"},
        {"parameter": "specific gravity", "description": "Specific Gravity"},
        {"parameter": "Ts2", "description": "Scorch Time (Minutes)"},
        {"parameter": "TC 90", "description": "Cure Time (Minutes)"},
        {"parameter": "material colour", "description": "Visual Color Inspection"},
        {"parameter": "contamination", "description": "Visual Contamination Check"},
        {"parameter": "Mooney viscosity", "description": "Mooney Viscosity"}
    ]
    
    for p in parameters:
        if not frappe.db.exists("Quality Inspection Parameter", p["parameter"]):
            doc = frappe.get_doc({
                "doctype": "Quality Inspection Parameter",
                "parameter": p["parameter"],
                "description": p["description"]
            })
            doc.insert(ignore_permissions=True)
            print(f"Created Parameter: {p['parameter']}")

    # 2. Sample Template Data extracted from spp15.local
    # Format: Template Name -> List of Parameters with [Min, Max]
    template_definitions = {
        "C_6025 A": [
            ("HARDNESS", 58, 62),
            ("specific gravity", 1.03, 1.07),
            ("Ts2", 0.60, 4.0),
            ("TC 90", 4.0, 6.0)
        ],
        "C_7024": [
            ("HARDNESS", 68, 71),
            ("specific gravity", 1.21, 1.25),
            ("Ts2", 0.98, 5.0), # Example inferred range
            ("TC 90", 5.0, 8.0)
        ],
        "C_50EP01": [
            ("HARDNESS", 45, 55),
            ("specific gravity", 1.15, 1.25), # Example inferred
            ("Ts2", 1.0, 4.0),
            ("TC 90", 6.0, 10.0)
        ],
        "85H01": [
            ("HARDNESS", 83, 87),
            ("specific gravity", 1.28, 1.32),
            ("Ts2", 0.8, 2.5),
            ("TC 90", 4.5, 7.5)
        ]
    }

    # 3. Create Templates
    for t_name, readings in template_definitions.items():
        if not frappe.db.exists("Quality Inspection Template", t_name):
            template = frappe.get_doc({
                "doctype": "Quality Inspection Template",
                "quality_inspection_template_name": t_name,
                "item_quality_inspection_parameter": []
            })
            
            for spec, v_min, v_max in readings:
                template.append("item_quality_inspection_parameter", {
                    "specification": spec,
                    "min_value": v_min,
                    "max_value": v_max,
                    "numeric": 1
                })
            
            template.insert(ignore_permissions=True)
            print(f"Created Template: {t_name}")

    # 4. Map Items to Templates
    # Example mappings based on spp15.local analysis
    item_mappings = {
        "C_6025 A": "C_6025 A",
        "C_7024": "C_7024",
        "C_50EP01": "C_50EP01",
        "C_85H01": "85H01",
        "B_6025 A": "C_6025 A", # Mirroring production mapping where B_ items use C_ templates
    }

    for item_code, template_name in item_mappings.items():
        if frappe.db.exists("Item", item_code):
            frappe.db.set_value("Item", item_code, "quality_inspection_template", template_name)
            print(f"Linked Item {item_code} to Template {template_name}")

    frappe.db.commit()
    print("Seeding Complete.")

if __name__ == "__main__":
    seed_quality_inspection_config()
