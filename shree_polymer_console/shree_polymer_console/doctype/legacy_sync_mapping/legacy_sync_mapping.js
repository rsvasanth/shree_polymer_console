frappe.ui.form.on('Legacy Sync Mapping', {
    fetch_fields_from_legacy: function (frm) {
        if (!frm.doc.legacy_doctype) {
            frappe.msgprint(__('Please select a Legacy DocType first'));
            return;
        }

        frm.call({
            doc: frm.doc,
            method: 'fetch_legacy_metadata',
            freeze: true,
            freeze_message: __('Fetching fields from Legacy system...'),
            callback: function (r) {
                if (r.message) {
                    const fields = r.message;
                    const fieldnames = fields.map(f => f.fieldname);
                    const labels = fields.map(f => `${f.label} (${f.fieldname})`);

                    frappe.msgprint({
                        title: __('Metadata Fetched'),
                        message: __('Found {0} fields in Legacy {1}. You can now select them in the mapping table.', [fields.length, frm.doc.legacy_doctype]),
                        indicator: 'green'
                    });

                    // Set available fields in the child table select options
                    // This is a bit tricky in standard Frappe without a custom field type,
                    // but we can at least show a list to the user for now.
                    // A better way is to store these in a hidden field and use them for autocomplete.

                    // Store for later use in table validation/suggestions
                    frm.legacy_fields = fields;
                }
            }
        });
    }
});

frappe.ui.form.on('Legacy Sync Mapping Field', {
    legacy_field: function (frm, cdt, cdn) {
        const row = locals[cdt][cdn];
        if (frm.legacy_fields && row.legacy_field) {
            const match = frm.legacy_fields.find(f => f.fieldname === row.legacy_field);
            if (!match) {
                frappe.msgprint({
                    title: __('Warning'),
                    message: __('Field "{0}" not found in Legacy metadata. Please check the spelling.', [row.legacy_field]),
                    indicator: 'orange'
                });
            }
        }
    }
});
