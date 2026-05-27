# Parallel Development Log

This log tracks work that is developed in parallel, stashed, restored, force-reset, or temporarily kept outside the main commit flow.

Use this file whenever a change is not immediately committed to `develop`, especially during UI redesigns, process porting, branch resets, or emergency fixes.

## Rules

- Before resetting, rebasing, force-pushing, or restoring a branch, record any uncommitted or stashed work here.
- If work is moved to a stash, record the stash name, affected files, and why it was stashed.
- If only part of a stash is restored, record which files were restored and which files were intentionally left out.
- Do not mix unrelated process/backend changes with UI-only restore work unless explicitly reviewed.
- Before pushing, verify this log if there are any stashes or untracked files.

## Active Parallel Work

### 2026-05-27 - Legacy Downstream Pipeline Audit

Status: Documented, not implemented.

Owner: Codex

Context:
- Factory provided the extended pipeline after Work Planning and MPE:
  - Blank Bin Issue
  - Line / Patrol Inspection
  - MPE
  - Lot Inspection
  - Deflash Dispatch
  - Deflash Receiving
  - Incoming Inspection
  - Dispatch to U1
  - U1 Receiving
  - Sub Lot Process
  - Lot Resource Tagging
  - Final Visual Inspection
  - Packing
- Factory clarified that U1 mostly handles the finishing/packing tail: Sub Lot, Lot Resource, Final Visual Inspection, and Packing.
- A legacy data audit was performed against `spp15.local` to ground the design in real submitted records.

Files added/updated:
- `docs/factory-pipeline-context.md`
- `docs/legacy-downstream-pipeline-audit.md`

Legacy sources sampled:
- `Inspection Entry`
- `Deflashing Despatch Entry`
- `Receive Deflashing Entry`
- `Deflashing Receipt Entry`
- `Despatch To U1 Entry`
- `Sub Lot Creation`
- `Lot Resource Tagging`
- `Packing`
- `Sub Lot Process`
- `Sub Lot Entry`
- `SPP Lot Resource Tagging`
- `SPP Inspection Entry`

Key findings:
- `Despatch To U1 Entry` moves from `U2-Store - SPP INDIA` to `Unit-1 Transit Store - SPP INDIA`.
- The sampled U1 receiving flow uses `Receive Deflashing Entry`, moving from `Unit-1 Transit Store - SPP INDIA` to `U1-Store - SPP INDIA`.
- Smart Screen `Sub Lot Process` creates sublot, work order, job cards, resource tags, and Final Visual Inspection records.
- Packing is a Repack flow that creates a packing barcode and consumes one or more source lots/sublots.

Decision:
- No code implementation yet.
- Use this audit as design input before porting U1/finishing processes into Console.
- Console should expose operator-friendly process names even if the legacy bridge maps to older legacy DocType names.

### 2026-05-27 - Stock Explorer / Management UI Restore

Status: Restored and pushed.

Context:
- A branch restore to `4e124f55265e5f95a078e0ff45fd3c6473b0d023` hid parallel UI work that had been saved in `stash@{0}`.
- The missing work affected the Transaction History UI, Settings UI, Stock Cache Explorer, Stock Explorer page routing, sidebar entry, and dashboard Stock Inquiry button.
- The work was recovered from `stash@{0}: On develop: temp-unrelated-before-process-ui-commit`.

Restored files:
- `dash/src/App.tsx`
- `dash/src/components/app-sidebar.tsx`
- `dash/src/components/dashboard/QuickActions.tsx`
- `dash/src/components/shared/StockCacheTable.tsx`
- `dash/src/pages/HistoryPage.tsx`
- `dash/src/pages/SettingsPage.tsx`
- `shree_polymer_console/shree_polymer_console/api.py`
- `shree_polymer_console/public/dash/index.html`
- `shree_polymer_console/www/dash.html`

Safety note:
- The stash version of `api.py` contained older backend content that would have removed newer process functions.
- `api.py` was restored back to the current branch version, then only the required stock cache API pieces were reapplied:
  - `mix_barcode as barcode` alias in `get_stock_cache_data`
  - `get_stock_cache_filters`

Verification:
- `bench build --app shree_polymer_console` passed.
- `sppconsole-staging.local` API `get_stock_cache_data` returned `7448` records.
- `sppconsole-staging.local` API `get_stock_cache_filters` returned warehouse and item group filter options.

Commit:
- `eed3cc5 fix(dash): restore stock explorer management UI`
- Pushed to `origin/develop`.

Remaining local/untracked items:
- `docs/legacy_finishing_smart_screen_audit.md` is still untracked and unrelated to this restore.

### 2026-05-27 - Blanking DC Bin Location Fix

Status: Fixed locally; pending commit/push.

Context:
- Cloud staging Transaction History showed Blanking DC failing on both legs.
- Legacy failure: `Asset BLB -00002 does not belong to the location U3 - Ambattur`.
- Ops failure: `Reference Document Type must be set first`.
- Legacy asset audit on `spp15.local` confirmed mixed current locations for one scanned bin set:
  - `BLB -00001` / `BLB 001` at `U3 - Ambattur`
  - `BLB -00002` / `BLB 002` at `U2 - Ambattur`
  - `BLB -00003` / `BLB 003` at `U2 - Ambattur`

Fix:
- Console now resolves scanned `BLB 002` style bin barcodes to ERPNext Asset names such as `BLB -00002`.
- Console now sends `reference_doctype` and `reference_name` metadata for Blanking DC payloads.
- Legacy Blanking DC asset movement now uses each Asset's actual current location instead of forcing every row to SPP Settings `from_location`.
- Legacy and Ops both skip asset movement rows where the bin is already at the target location.
- Ops `main` now also normalizes Asset Movement row source locations before native ERPNext validation.

Verification:
- `bench --site sppconsole-staging.local run-tests --app shree_polymer_console --module shree_polymer_console.tests.test_blanking_dc_entry` passed: 16 tests.
- `python3 -m py_compile` passed for Console API, Console BDC tests, Legacy Blanking DC controller, and Ops API.
- Legacy helper check on `spp15.local` produced only the required movement row: `BLB -00001` from `U3 - Ambattur` to `U2 - Ambattur`; bins already at `U2 - Ambattur` were skipped.
- Ops targeted helper check on `25spp.local` confirmed Asset Movement references are filled and row sources are rewritten from current Asset locations.

Known test note:
- The broader Ops `test_transaction_engine` suite still has existing unrelated failures on current `main`; the targeted Blanking DC helper behavior was verified separately.

## Template

### YYYY-MM-DD - Short Title

Status: Draft / Stashed / Restored / Committed / Pushed / Abandoned.

Context:
- What work is happening in parallel?
- Why is it not directly committed yet?

Files involved:
- `path/to/file`

Stash / branch / commit references:
- `stash@{n}`
- `branch-name`
- `commit-hash`

Verification:
- Commands run
- Site tested
- Result

Decision:
- What was restored, committed, pushed, or intentionally left out?
