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
                setTimeout(refresh_stats, 2000); // Refresh stats after completion
            }
        }
    });
}

function bind_events(page) {
    $('#btn-trigger-full').on('click', function () {
        trigger_sync("Full Snapshot", "shree_polymer_console.shree_polymer_console.stock_sync.sync_stock_snapshot");
    });

    $('#btn-trigger-delta').on('click', function () {
        trigger_sync("Delta Sync", "shree_polymer_console.shree_polymer_console.stock_sync.sync_stock_deltas");
    });

    $('#btn-trigger-master').on('click', function () {
        trigger_sync("Master Data", "shree_polymer_console.shree_polymer_console.sync_handler.sync_master_data");
    });
}

function trigger_sync(sync_name, method_path) {
    frappe.confirm(`Are you sure you want to trigger a manual <b>${sync_name}</b> in the background?`, function () {

        // Reset UI
        $('#live-console').html(`> Initiating manual ${sync_name}...<br>`);
        $('#sync-progress-bar').css('width', '5%').removeClass('progress-bar-success').addClass('progress-bar-striped active');
        $('#sync-progress-text').text('Starting...');

        frappe.call({
            method: "shree_polymer_console.shree_polymer_console.page.stock_sync_operation.stock_sync_operation.trigger_background_sync",
            args: { method_path: method_path },
            callback: function (r) {
                if (r.message) {
                    frappe.show_alert({ message: `${sync_name} queued in background. Watch the live console.`, indicator: 'green' });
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

                let conn_color = stats.ops_connection === 'Online' ? 'text-success' : 'text-danger';
                $('#stat-connection-status').html(`<span class='${conn_color}'>${stats.ops_connection || 'Unknown'}</span>`);
            }
        }
    });
}
