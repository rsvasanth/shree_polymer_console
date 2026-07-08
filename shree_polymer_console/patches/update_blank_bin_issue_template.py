import frappe


def execute():
    if frappe.db.exists("Console Process Template", "BLANK_BIN_ISSUE"):
        doc = frappe.get_doc("Console Process Template", "BLANK_BIN_ISSUE")
        doc.sync_strategy = "Both (Parallel)"
        doc.output_doctypes = "Console Blank Bin Issue"

        # Blank Bin Issue is a Console/legacy reservation marker. Ops should not
        # try to create the Console doctype; the later MPE flow performs the
        # native ERPNext stock movement.
        doc.set("actions", [row for row in doc.actions if row.action_id != "ops_blank_bin_issue"])

        legacy_action = next((row for row in doc.actions if row.action_id == "legacy_blank_bin_issue"), None)
        if not legacy_action:
            legacy_action = doc.append("actions", {})
        legacy_action.action_id = "legacy_blank_bin_issue"
        legacy_action.action_type = "call_method"
        legacy_action.target_doctype = "Legacy Sync Mapping"
        legacy_action.condition = "target_system == 'Legacy'"
        legacy_action.payload_template = '{"process_type": "BLANK_BIN_ISSUE", "reference_id": "{{reference_id}}"}'

        for idx, action in enumerate(doc.actions, start=1):
            action.idx = idx

        doc.save(ignore_permissions=True)

    from shree_polymer_console.shree_polymer_console.console_mapping_seeder import seed_blank_bin_issue_mapping

    seed_blank_bin_issue_mapping()
    _backfill_item_bin_mapping_item_to_produce()


def _backfill_item_bin_mapping_item_to_produce():
    if not frappe.db.has_column("Console Item Bin Mapping", "mat"):
        return

    mappings = frappe.get_all(
        "Console Item Bin Mapping",
        filters={"mat": ["in", ("", None)]},
        fields=["name", "blanking__bin", "spp_batch_number"],
    )
    for mapping in mappings:
        if not mapping.blanking__bin or not mapping.spp_batch_number:
            continue

        dc_row = frappe.db.sql(
            """
            SELECT row.item_to_produce, parent.reference_id
            FROM `tabConsole Blanking DC Item` row
            INNER JOIN `tabConsole Blanking DC Entry` parent ON parent.name = row.parent
            WHERE row.bin_code = %(bin_code)s
              AND row.spp_batch_number = %(spp_batch_number)s
            ORDER BY row.creation DESC
            LIMIT 1
            """,
            {
                "bin_code": mapping.blanking__bin,
                "spp_batch_number": mapping.spp_batch_number,
            },
            as_dict=True,
        )
        if not dc_row:
            continue

        updates = {"mat": dc_row[0].item_to_produce}
        if frappe.db.has_column("Console Item Bin Mapping", "reference_id") and dc_row[0].reference_id:
            updates["reference_id"] = dc_row[0].reference_id
        frappe.db.set_value("Console Item Bin Mapping", mapping.name, updates, update_modified=False)
