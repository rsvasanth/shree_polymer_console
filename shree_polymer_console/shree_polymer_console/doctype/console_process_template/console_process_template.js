// Copyright (c) 2026, Shree Polymer and contributors
// For license information, please see license.txt

frappe.ui.form.on("Console Process Template", {
    refresh(frm) {
        frm.add_custom_button(__("Import from JSON"), () => {
            frappe.prompt([
                {
                    label: __("JSON Data"),
                    fieldname: "json_data",
                    fieldtype: "Code",
                    options: "JSON",
                    reqd: 1
                }
            ], (values) => {
                frappe.call({
                    method: "shree_polymer_console.shree_polymer_console.doctype.console_process_template.console_process_template.import_template_from_json",
                    args: {
                        json_text: values.json_data
                    },
                    callback: (r) => {
                        if (!r.exc) {
                            frappe.show_alert({
                                message: r.message.message,
                                indicator: "green"
                            });
                            if (r.message.name) {
                                frappe.set_route("Form", "Console Process Template", r.message.name);
                            }
                        }
                    }
                });
            }, __("Import Template"), __("Import"));
        });
    },
});
