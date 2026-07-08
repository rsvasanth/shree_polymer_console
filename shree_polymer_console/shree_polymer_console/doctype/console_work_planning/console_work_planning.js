// Copyright (c) 2026, Shree Polymer and contributors
// For license information, please see license.txt

frappe.ui.form.on("Console Work Plan Item", {
	print_label_btn(frm, cdt, cdn) {
		const row = locals[cdt][cdn];
		if (!row.job_card) {
			frappe.msgprint(__("Job Card is not yet created for this row."));
			return;
		}
		frappe.call({
			method: "shree_polymer_console.shree_polymer_console.api.render_jc_label",
			args: { work_plan: frm.doc.name, row_idx: row.idx },
			callback(r) {
				if (!r.message) {
					frappe.msgprint(__("Failed to render label."));
					return;
				}
				const w = window.open("", "_blank", "width=420,height=480");
				if (!w) {
					frappe.msgprint(__("Pop-up blocked. Allow pop-ups for this site."));
					return;
				}
				w.document.write(r.message);
				w.document.close();
				w.focus();
				setTimeout(() => w.print(), 250);
			}
		});
	}
});
