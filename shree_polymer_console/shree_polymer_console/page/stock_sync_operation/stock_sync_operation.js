let active_sync_job_id = null;

frappe.pages['stock-sync-operation'].on_page_load = function (wrapper) {
    var page = frappe.ui.make_app_page({
        parent: wrapper,
        title: 'Stock Sync Operations',
        single_column: true
    });

    // Load HTML template
    frappe.call({
        method: "shree_polymer_console.shree_polymer_console.page.stock_sync_operation.stock_sync_operation.get_html",
        callback: function (r) {
            $(page.main).html(r.message);
            bind_events(page);
            refresh_stats();
        }
    });

    // Setup Realtime Socket Listener for Live Console
    frappe.realtime.on('stock_sync_progress', function (data) {
        // JOB SCOPING: If we have an active job started by the user on this page,
        // ignore logs from other concurrent jobs (like the 30-min auto sync).
        if (active_sync_job_id && data.job_id && data.job_id !== active_sync_job_id) {
            return;
        }

        let console_div = $('#live-console');
        let current_html = console_div.html();

        // Append new message
        let color = data.status === 'error' ? '#ff4444' : (data.status === 'success' ? '#00ff00' : '#ffff00');
        console_div.html(current_html + `<span style="color: ${color}">> ${data.message}</span><br>`);

        // Auto-scroll to bottom
        console_div.scrollTop(console_div[0].scrollHeight);

        // Update Progress Bar if provided
        if (data.progress !== undefined && data.total !== undefined) {
            let percentage = Math.round((data.progress / data.total) * 100);
            $('#sync-progress-bar').css('width', percentage + '%');
            $('#sync-progress-text').text(`${percentage}% (${data.progress}/${data.total})`);

            if (percentage === 100) {
                $('#sync-progress-bar').removeClass('progress-bar-striped active').addClass('progress-bar-success');
                active_sync_job_id = null; // Clear lock on completion
                setTimeout(refresh_stats, 2000); // Refresh stats after completion
            }
        }
    });
}

function bind_events(page) {
    $('#btn-trigger-full').on('click', function () {
        trigger_sync("Full Snapshot", "shree_polymer_console.shree_polymer_console.stock_sync.sync_stock_snapshot");
    });

    $('#btn-trigger-selective').on('click', function () {
        show_selective_sync_dialog();
    });

    $('#btn-trigger-delta').on('click', function () {
        trigger_sync("Delta Sync", "shree_polymer_console.shree_polymer_console.stock_sync.sync_stock_deltas");
    });

    $('#btn-trigger-master').on('click', function () {
        trigger_sync("Master Data", "shree_polymer_console.shree_polymer_console.sync_handler.sync_master_data");
    });

    $('#btn-refresh-stats').on('click', function () {
        $('#live-console').html('> Refreshing stats...<br>');
        refresh_stats();
    });

    $('#btn-reset-cursor').on('click', function () {
        frappe.confirm(
            'This will reset the event cursor to <b>0</b>. The next Delta Sync will re-pull all events from the beginning.<br><br>Only use this if the delta sync is stuck or producing incorrect results.',
            function () {
                frappe.call({
                    method: "shree_polymer_console.shree_polymer_console.page.stock_sync_operation.stock_sync_operation.reset_event_cursor",
                    callback: function (r) {
                        if (r.message && r.message.status === 'success') {
                            frappe.show_alert({ message: r.message.message, indicator: 'orange' });
                            setTimeout(refresh_stats, 500);
                        }
                    }
                });
            }
        );
    });
}

function show_selective_sync_dialog() {
    frappe.call({
        method: "shree_polymer_console.shree_polymer_console.page.stock_sync_operation.stock_sync_operation.get_warehouses",
        callback: function (r) {
            let warehouses = r.message || [];
            if (!warehouses.length) {
                frappe.msgprint("No warehouses found to sync.");
                return;
            }

            let d = new frappe.ui.Dialog({
                title: 'Select Warehouses to Sync',
                fields: [
                    {
                        label: 'Warehouses',
                        fieldname: 'warehouses',
                        fieldtype: 'MultiSelect',
                        options: warehouses.map(w => { return { label: w, value: w } }),
                        reqd: 1,
                        description: 'Select one or more warehouses to sync entire batch stock.'
                    }
                ],
                primary_action_label: 'Sync Selected',
                primary_action(values) {
                    let selected = values.warehouses.split(',').map(v => v.trim()).filter(v => v);
                    d.hide();
                    trigger_sync("Selective Sync", "shree_polymer_console.shree_polymer_console.stock_sync.sync_stock_snapshot", {
                        warehouse_filters: selected
                    });
                }
            });
            d.show();
        }
    });
}

function trigger_sync(sync_name, method_path, params = null) {
    let confirm_msg = params ? `Are you sure you want to trigger a manual <b>${sync_name}</b> for ${params.warehouse_filters.length} warehouses?` : `Are you sure you want to trigger a manual <b>${sync_name}</b> in the background?`;

    frappe.confirm(confirm_msg, function () {

        // Reset UI
        $('#live-console').html(`> Initiating manual ${sync_name}...<br>`);
        $('#sync-progress-bar').css('width', '5%').removeClass('progress-bar-success').addClass('progress-bar-striped active');
        $('#sync-progress-text').text('Starting...');

        frappe.call({
            method: "shree_polymer_console.shree_polymer_console.page.stock_sync_operation.stock_sync_operation.trigger_background_sync",
            args: {
                method_path: method_path,
                params: params ? JSON.stringify(params) : null
            },
            callback: function (r) {
                if (r.message && r.message.status === 'success') {
                    active_sync_job_id = r.message.job_id;
                    frappe.show_alert({ message: `${sync_name} queued in background (Job: ${active_sync_job_id.substring(0, 8)}).`, indicator: 'green' });
                }
            }
        });
    });
}

function refresh_stats() {
    frappe.call({
        method: "shree_polymer_console.shree_polymer_console.page.stock_sync_operation.stock_sync_operation.get_dashboard_stats",
        callback: function (r) {
            if (r.message) {
                let stats = r.message;
                $('#stat-total-records').text(stats.total_records || 0);
                $('#stat-last-full').html(stats.last_full || "<span class='text-muted'>Never</span>");
                $('#stat-last-delta').html(stats.last_delta || "<span class='text-muted'>Never</span>");
                $('#stat-last-proactive').html(stats.last_proactive || "<span class='text-muted'>Never</span>");
                $('#stat-event-cursor').text(stats.last_event_id !== undefined ? `#${stats.last_event_id}` : '—');

                // Color pending events: green=0, yellow=low, red=high
                let pending = stats.pending_events;
                let pending_color = pending === 0 ? 'text-success' : (pending > 500 ? 'text-danger' : 'text-warning');
                $('#stat-pending-events').html(`<span class='${pending_color}'>${pending}</span>`);

                let conn_color = stats.ops_connection === 'Online' ? 'text-success' : 'text-danger';
                $('#stat-connection-status').html(`<span class='${conn_color}'>${stats.ops_connection || 'Unknown'}</span>`);
            }
        }
    });
}
