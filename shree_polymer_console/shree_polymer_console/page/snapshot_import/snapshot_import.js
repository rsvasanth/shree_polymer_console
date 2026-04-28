frappe.pages['snapshot-import'].on_page_load = function (wrapper) {
    const page = frappe.ui.make_app_page({
        parent: wrapper,
        title: 'Console Snapshot Import',
        single_column: true,
    });

    const $body = $(page.body);
    $body.html(`
		<div class="container-fluid px-4 py-3" style="max-width:720px;">

			<!-- Header -->
			<div class="card shadow-sm mb-4">
				<div class="card-body">
					<h5 class="card-title mb-1">
						<i class="fa fa-upload text-success me-2"></i>
						Offline Stock Snapshot Import
					</h5>
					<p class="text-muted small mb-0">
						Import a stock snapshot exported from the Ops site.
						Use this when the full HTTP sync returns 503 errors (Frappe Cloud timeout).
					</p>
				</div>
			</div>

			<!-- Mode selector -->
			<div class="card shadow-sm mb-4">
				<div class="card-header fw-bold">Import Mode</div>
				<div class="card-body">
					<div class="btn-group w-100" role="group">
						<input type="radio" class="btn-check" name="import-mode" id="mode-file" value="file" checked>
						<label class="btn btn-outline-primary" for="mode-file">
							<i class="fa fa-file me-1"></i> Upload File
						</label>
						<input type="radio" class="btn-check" name="import-mode" id="mode-pull" value="pull">
						<label class="btn btn-outline-primary" for="mode-pull">
							<i class="fa fa-cloud-download me-1"></i> Pull from Ops
						</label>
					</div>
				</div>
			</div>

			<!-- File upload section -->
			<div id="section-file" class="card shadow-sm mb-4">
				<div class="card-header fw-bold">Upload Snapshot File</div>
				<div class="card-body">
					<div class="mb-3">
						<label class="form-label small text-muted">Select .json.gz snapshot file</label>
						<input type="file" id="snapshot-file-input" class="form-control" accept=".gz,.json.gz">
					</div>
					<div id="file-info" class="alert alert-info small d-none"></div>
					<button id="btn-import-file" class="btn btn-success" disabled>
						<i class="fa fa-upload me-1"></i> Import from File
					</button>
				</div>
			</div>

			<!-- Pull from Ops section -->
			<div id="section-pull" class="card shadow-sm mb-4 d-none">
				<div class="card-header fw-bold">Pull Directly from Ops Site</div>
				<div class="card-body">
					<div class="mb-3">
						<label class="form-label small text-muted">Ops Site URL</label>
						<input type="text" id="ops-url-input" class="form-control" placeholder="https://newspp.m.frappe.cloud">
						<div class="form-text">Leave blank to use saved URL from Console Device Settings</div>
					</div>
					<button id="btn-pull" class="btn btn-primary">
						<i class="fa fa-cloud-download me-1"></i> Pull &amp; Import
					</button>
				</div>
			</div>

			<!-- Progress / Status -->
			<div id="progress-card" class="card shadow-sm mb-4 d-none">
				<div class="card-body">
					<div class="d-flex align-items-center gap-3 mb-2">
						<div class="spinner-border spinner-border-sm text-success" role="status" id="import-spinner"></div>
						<span id="progress-msg" class="small text-muted">Importing…</span>
					</div>
					<div class="progress" style="height:6px;">
						<div id="progress-bar" class="progress-bar progress-bar-striped progress-bar-animated bg-success" style="width:100%"></div>
					</div>
				</div>
			</div>

			<!-- Result -->
			<div id="result-card" class="card shadow-sm mb-4 d-none">
				<div class="card-header fw-bold" id="result-header">Result</div>
				<div class="card-body">
					<table class="table table-sm mb-0">
						<tbody>
							<tr><td class="text-muted">Records imported</td><td id="r-inserted">—</td></tr>
							<tr><td class="text-muted">Skipped</td><td id="r-skipped">—</td></tr>
							<tr><td class="text-muted">Errors</td><td id="r-errors">—</td></tr>
							<tr><td class="text-muted">Source site</td><td id="r-site">—</td></tr>
							<tr><td class="text-muted">Exported at</td><td id="r-ts">—</td></tr>
							<tr><td class="text-muted">Delta cursor reset</td><td>✅ Yes (set to 0)</td></tr>
						</tbody>
					</table>
				</div>
			</div>

			<!-- Instructions -->
			<div class="card shadow-sm border-secondary">
				<div class="card-header fw-bold text-secondary">How to use</div>
				<div class="card-body small">
					<ol class="mb-0 ps-3">
						<li>On the Ops site (<strong>snapshot-export</strong> page), generate and download the <code>.json.gz</code> file.</li>
						<li>Transfer the file to this machine (USB / SCP / email).</li>
						<li>Select <strong>Upload File</strong>, choose the file, and click Import.</li>
						<li>Or use <strong>Pull from Ops</strong> if the Ops site URL is reachable (will skip the file step).</li>
						<li>After import, the delta sync cursor is reset — next sync picks up new events automatically.</li>
					</ol>
				</div>
			</div>

		</div>
	`);

    // ── Mode toggle ───────────────────────────────────────────────────────────
    $('input[name="import-mode"]').on('change', function () {
        const mode = $(this).val();
        $('#section-file').toggleClass('d-none', mode !== 'file');
        $('#section-pull').toggleClass('d-none', mode !== 'pull');
        $('#result-card, #progress-card').addClass('d-none');
    });

    // ── File selected ─────────────────────────────────────────────────────────
    $('#snapshot-file-input').on('change', function () {
        const file = this.files[0];
        if (!file) {
            $('#btn-import-file').prop('disabled', true);
            $('#file-info').addClass('d-none');
            return;
        }
        const sizeKb = (file.size / 1024).toFixed(1);
        $('#file-info').removeClass('d-none').text(
            `Selected: ${file.name}  (${sizeKb} KB)`
        );
        $('#btn-import-file').prop('disabled', false);
    });

    // ── Import from file ──────────────────────────────────────────────────────
    $('#btn-import-file').on('click', function () {
        const file = document.getElementById('snapshot-file-input').files[0];
        if (!file) return;

        showProgress('Uploading and importing snapshot…');

        const formData = new FormData();
        formData.append('snapshot_file', file);

        fetch('/api/method/shree_polymer_console.snapshot_import.import_web_snapshot', {
            method: 'POST',
            headers: {
                'X-Frappe-CSRF-Token': frappe.csrf_token,
            },
            body: formData,
        })
            .then(r => r.json())
            .then(data => {
                hideProgress();
                if (data.message) {
                    showResult(data.message);
                } else if (data.exc) {
                    showError(data.exc);
                }
            })
            .catch(err => {
                hideProgress();
                showError(String(err));
            });
    });

    // ── Pull from Ops ─────────────────────────────────────────────────────────
    $('#btn-pull').on('click', function () {
        const ops_url = $('#ops-url-input').val().trim();
        showProgress('Connecting to Ops site and pulling snapshot…');

        frappe.call({
            method: 'shree_polymer_console.snapshot_import.pull_from_ops',
            args: { ops_url: ops_url || null },
            callback: function (r) {
                hideProgress();
                if (r.message) {
                    showResult(r.message);
                }
            },
            error: function (err) {
                hideProgress();
                showError(err.responseText || 'Unknown error');
            }
        });
    });

    // ── Helpers ───────────────────────────────────────────────────────────────
    function showProgress(msg) {
        $('#result-card').addClass('d-none');
        $('#progress-msg').text(msg);
        $('#progress-card').removeClass('d-none');
        $('#btn-import-file, #btn-pull').prop('disabled', true);
    }

    function hideProgress() {
        $('#progress-card').addClass('d-none');
        $('#btn-import-file').prop('disabled', !document.getElementById('snapshot-file-input').files[0]);
        $('#btn-pull').prop('disabled', false);
    }

    function showResult(data) {
        if (typeof data === 'string') {
            try { data = JSON.parse(data); } catch (_) { }
        }
        const isOk = data.status === 'success' || (data.errors === 0 || data.errors === '0');
        $('#result-header')
            .attr('class', `card-header fw-bold ${isOk ? 'text-success' : 'text-warning'}`)
            .html(`<i class="fa fa-${isOk ? 'check-circle' : 'exclamation-triangle'} me-1"></i> ${isOk ? 'Import Complete' : 'Import Finished with Issues'}`);

        $('#r-inserted').text((data.inserted || 0).toLocaleString());
        $('#r-skipped').text((data.skipped || 0).toLocaleString());
        $('#r-errors').text((data.errors || 0).toLocaleString());
        $('#r-site').text(data.source_site || '—');
        $('#r-ts').text(data.exported_at || '—');
        $('#result-card').removeClass('d-none');

        frappe.show_alert({
            message: `Snapshot imported: ${(data.inserted || 0).toLocaleString()} records`,
            indicator: isOk ? 'green' : 'orange'
        }, 6);
    }

    function showError(msg) {
        $('#result-header')
            .attr('class', 'card-header fw-bold text-danger')
            .html('<i class="fa fa-times-circle me-1"></i> Import Failed');
        $('#r-inserted, #r-skipped, #r-errors, #r-site, #r-ts').text('—');
        $('#result-card').removeClass('d-none');

        frappe.msgprint({
            title: 'Import Error',
            indicator: 'red',
            message: `<pre style="font-size:12px;white-space:pre-wrap;">${frappe.utils.escape_html(msg)}</pre>`
        });
    }
};
