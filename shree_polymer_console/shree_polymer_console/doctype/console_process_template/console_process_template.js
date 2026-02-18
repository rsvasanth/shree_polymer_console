// Copyright (c) 2026, Shree Polymer and contributors
// For license information, please see license.txt

frappe.ui.form.on("Console Process Template", {
    refresh(frm) {
        if (!frm.is_new()) {
            frm.add_custom_button(__("Push to Legacy"), () => {
                frappe.confirm(__("Are you sure you want to push this template and its mappings to the Legacy Bridge?"), () => {
                    frappe.call({
                        method: "shree_polymer_console.shree_polymer_console.doctype.console_process_template.console_process_template.push_template_to_legacy",
                        args: {
                            template_name: frm.doc.name
                        },
                        callback: (r) => {
                            if (!r.exc && r.message.status === "Success") {
                                frappe.show_alert({
                                    message: r.message.message,
                                    indicator: "green"
                                });
                            }
                        }
                    });
                });
            }).addClass("btn-primary");
        }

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
