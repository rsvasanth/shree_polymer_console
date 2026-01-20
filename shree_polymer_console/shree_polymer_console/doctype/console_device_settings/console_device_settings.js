frappe.ui.form.on('Console Device Settings', {
    refresh: function (frm) {
        // Button is already added in DocType, we just need to handle it
        frm.add_custom_button(__('Sync Now'), function () {
            frappe.call({
                method: 'shree_polymer_console.shree_polymer_console.sync_handler.sync_master_data',
                callback: function (r) {
                    frappe.msgprint(__('Sync initiated successfully!'));
                }
            });
        }).addClass('btn-primary');
    },
    test_connection: function (frm) {
        frappe.call({
            method: 'shree_polymer_console.shree_polymer_console.sync_handler.handle_test_connection',
            callback: function (r) {
                if (r.message && r.message.status === 'success') {
                    frappe.show_alert({
                        message: __(r.message.message),
                        indicator: 'green'
                    });
                }
            }
        });
    }
});
