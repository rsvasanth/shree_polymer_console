import frappe

def run():
    mapping = frappe.get_doc("Legacy Sync Mapping", "MIXING_PROCESS")
    found = False
    for m in mapping.field_mappings:
        if m.legacy_field == "bridge_mix_barcode":
            print(f"FOUND: console_field={m.console_field} -> legacy_field={m.legacy_field}")
            found = True
    if not found:
        print("NOT FOUND: bridge_mix_barcode is missing in the database")
