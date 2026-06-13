// Copyright (c) 2026, Shree Polymer Products and contributors
// For license information, please see license.txt

frappe.ui.form.on("Console SPP Settings", {
    refresh_tolerances(frm) {
        frm.call({
            doc: frm.doc,
            method: "refresh_tolerances",
            freeze: true,
            freeze_message: __("Loading tolerances from process templates..."),
            callback: (r) => {
                frm.reload_doc();
                frappe.show_alert({
                    message: __("Loaded {0} process tolerance(s).", [r.message || 0]),
                    indicator: "green",
                });
            },
        });
    },
});
