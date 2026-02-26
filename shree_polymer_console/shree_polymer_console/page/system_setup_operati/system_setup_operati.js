frappe.pages['system-setup-operati'].on_page_load = function (wrapper) {
    var page = frappe.ui.make_app_page({
        parent: wrapper,
        title: 'System Setup Operations',
        single_column: true
    });

    frappe.call({
        method: "shree_polymer_console.shree_polymer_console.page.system_setup_operati.system_setup_operati.get_html",
        callback: function (r) {
            $(page.main).html(r.message);

            $('#btn-deploy-configs').on('click', function () {
                frappe.confirm('Are you sure you want to deploy all System Configurations from code? This will replace manual UI edits.', function () {
                    let log = $('#setup-output');
                    log.append('> Initiating deployment in background...<br>');

                    $('#btn-deploy-configs').prop('disabled', true).html('<i class="fa fa-spinner fa-spin"></i> Deploying...');

                    frappe.call({
                        method: "shree_polymer_console.shree_polymer_console.create_setup.reinitialize_system_configs",
                        callback: function (res) {
                            let result = res.message || res;
                            if (result && result.status === 'Success') {
                                log.append('<span style="color: #00ff00;">> Success: ' + result.message + '</span><br>');
                                frappe.show_alert({ message: "Deployed Successfully.", indicator: 'green' });
                            } else {
                                log.append('<span style="color: #ff4444;">> Error: ' + (result ? result.message : JSON.stringify(res)) + '</span><br>');
                                frappe.show_alert({ message: "Deployment Failed.", indicator: 'red' });
                            }
                            $('#btn-deploy-configs').prop('disabled', false).html('<i class="fa fa-play-circle"></i> Run Master Seeders');
                        },
                        error: function (err) {
                            log.append('<span style="color: #ff4444;">> Critical Error calling API.</span><br>');
                            $('#btn-deploy-configs').prop('disabled', false).html('<i class="fa fa-play-circle"></i> Run Master Seeders');
                        }
                    });
                });
            });
        }
    });
}
