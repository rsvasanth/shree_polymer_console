frappe.ui.form.on("Console Transaction Log", {
    refresh(frm) {
        // Add indicators based on status and mode
        if (frm.doc.status === "Success") {
            frm.set_df_property("status", "description",
                frm.doc.submission_mode === "Queued" ?
                    "<span class='indicator green'>Processed via Background Sync</span>" :
                    "<span class='indicator blue'>Processed Real-time</span>"
            );
        } else if (frm.doc.status === "Failed") {
            frm.set_df_property("status", "description", "<span class='indicator red'>Failed - See Error Details below</span>");
        } else if (frm.doc.status === "Pending") {
            frm.set_df_property("status", "description", "<span class='indicator orange'>Waiting for Network/Sync</span>");
        }

        // Add button to open remote log if exists
        if (frm.doc.site_url && frm.doc.remote_log_name) {
            frm.add_custom_button(__("View in Ops ERP"), () => {
                const url = `${frm.doc.site_url}/app/mes-transaction-log/${frm.doc.remote_log_name}`;
                window.open(url, "_blank");
            }, __("Remote Tracking"));
        }

        // Add button to open remote reference (Stock Entry / Job Card)
        if (frm.doc.site_url && frm.doc.remote_reference_doctype && frm.doc.remote_reference_name) {
            frm.add_custom_button(__("View {0}", [frm.doc.remote_reference_doctype]), () => {
                const slug = frm.doc.remote_reference_doctype.toLowerCase().replace(/ /g, "-");
                const url = `${frm.doc.site_url}/app/${slug}/${frm.doc.remote_reference_name}`;
                window.open(url, "_blank");
            }, __("Remote Tracking"));
        }
    }
});
