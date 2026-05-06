# SPP Console — Antigravity Handoff

This is a complete project brief for picking up SPP Console work in Google Antigravity (or any other coding agent). It is self-contained: paste it as the system / project instruction file and the agent should be able to operate without prior session context.

---

## 0. One-paragraph context

Shree Polymer Industries runs a rubber-parts factory on three Frappe sites:

- **Legacy** (`spp15.local`, ERPNext v14) — original ERP, being retired.
- **Ops** (`25spp.local`, ERPNext v15) — the new ERPNext-native stock + QC system.
- **Console** (`sppconsole-dev.local`, Frappe v15 + React/Vite "Dash" frontend) — the MES/business-logic layer the operators actually use on the shop floor.

We are mid-migration: porting shop-floor processes from Legacy → Console while Ops absorbs the stock/QC side. There is a **Bridge** app (`shree_polymer_legacy_bridge`) that fans Console submissions out to Ops + Legacy. Frappe Cloud staging (`console.m.frappe.cloud`, `sppmaster.frappe.cloud`, `newspp.m.frappe.cloud`) deploys from `iyyanarr/develop` on each app and is treated as the authoritative E2E test surface.

---

## 1. The repos (4 inter-dependent Frappe apps)

| App | Purpose | GitHub fork in active use | Default branch |
|---|---|---|---|
| `shree_polymer_console` | Console MES + Dash React UI | **`iyyanarr/shree_polymer_console`** | `develop` |
| `shree_polymer_legacy_bridge` | Fan-out from Console → Ops + Legacy | `iyyanarr/shree_polymer_legacy_bridge` | `develop` |
| `shree_polymer_ops` | Ops ERPNext customisations | `iyyanarr/shree_polymer_ops` | `main` |
| `shree_polymer` (legacy) | Legacy ERPNext customisations | `iyyanarr/shree_polymer` | `master` |

**Branch rule (CRITICAL):** For `shree_polymer_console` always work on `develop` directly. Only use a `feat/*` branch for genuinely new features. All bug fixes / tweaks go straight to `develop`. Frappe Cloud deploys from `iyyanarr/develop`.

**PR target rule:** Push branches and open PRs against **`iyyanarr/`** (not `rsvasanth/`), even if `git remote -v` shows `rsvasanth` as `origin`. The team merges through the `iyyanarr` fork.

**Built assets:** `shree_polymer_console/public/dash/assets/` is committed. Frappe Cloud does NOT run `yarn build`. There is a GitHub Actions workflow (`build-dash.yml`) that auto-builds and commits assets on push, but verify it ran before assuming the deployed UI matches local.

---

## 2. The architecture (Three-Layer pattern — load-bearing)

This is the single most important mental model. Every porting decision flows from it.

```
┌─────────────────┐       ┌─────────────────┐       ┌─────────────────┐
│   Console       │──────▶│     Bridge      │──────▶│   Ops (v15)     │
│  (MES + Dash)   │       │   (fan-out)     │──────▶│  Legacy (v14)   │
│                 │       │                 │       │                 │
│ business logic  │       │  routing only   │       │  recorders only │
│ source of truth │       │  no logic       │       │                 │
└─────────────────┘       └─────────────────┘       └─────────────────┘
```

- **Console** owns process state (audit rows, retirement flags, mappings). It writes its own data first, then hands a payload to the Bridge.
- **Ops** is a "dumb" ERPNext-native recorder — Stock Entries, Quality Inspections. **No process master logic on Ops.** If a payload references masters (item, warehouse, employee), Ops just stores the references; it does not validate or look up business rules. Eager mode: Ops failures fail the user submission immediately.
- **Legacy** is a replica until retirement. Cautious mode: legacy failures are tolerated (logged, retried) so they don't block the operator.
- **Mould Specification** is a master-tier doctype that today lives Legacy → Console but should later move to Ops → Console (after legacy retires).
- **Process masters** like `Console Item Clip Mapping`, `Console Sheeting Clip Mapping`, `Console Item Bin Mapping` are **Console-native** — Console writes them directly, NOT mirrored from Ops. Anything in Ops that looks like process-master logic is dead code being retired (see Tier 2 backlog).

**Fan-out per process** (the `submit_process` → `apply_bridge_result` callback pattern):

1. Dash submits → Console controller `validate` + `on_submit` (writes Console state, emits `Console Transaction Log Pending`).
2. Bridge picks up the pending log, dispatches by `process_code` to a populator (e.g. `populate_sheeting_fields`), creates the Legacy doc, optionally calls Ops, returns a per-target result.
3. Console controller's `apply_bridge_result(intent, target, status, payload)` is the **atomic, intent-aware aggregator** — it merges results across targets, decides terminal state, and applies side-effects (e.g. retiring clip mappings on Legacy success).

---

## 3. Where things live on disk

Local bench root: `/Users/alphaworkz/frappe-bench/`

```
apps/
  shree_polymer_console/
    shree_polymer_console/             # Frappe app
      shree_polymer_console/
        api.py                          # giant whitelisted endpoint module
        console_template_seeder.py      # Console Process Template seeds
        console_mapping_seeder.py       # Bridge field-map seeds
        doctype/
          console_bulk_clip_release/    # parent + child + tests
          console_inspection/
          console_sheeting_process/
          console_cut_bit_transfer_entry/
          ... (one folder per Console doctype)
      patches/
        backfill_cavity_no_default.py   # (registered in patches.txt)
      tests/
        test_get_available_employees.py # cross-cutting helper tests
    dash/                                # React + Vite frontend
      src/components/processes/
        SheetingProcessEntry.tsx
        CutBitTransferEntry.tsx
        BulkClipReleaseEntry.tsx
        CompoundDeviationEntry.tsx
        ...
    public/dash/assets/                  # COMMITTED build artefacts
  shree_polymer_legacy_bridge/
    shree_polymer_legacy_bridge/
      sync_api.py                        # populators per process
  shree_polymer_ops/
    shree_polymer_ops/
      api.py                             # Ops-side endpoints (being trimmed)
  shree_polymer/                         # legacy app (mostly read-only reference)
```

Worktree currently in use: `/Users/alphaworkz/frappe-bench/apps/shree_polymer_console/dash/.claude/worktrees/strange-meitner-1393d6/` (branch `claude/strange-meitner-1393d6`). When working in Antigravity, you can either operate directly on the parent app at `apps/shree_polymer_console/` on `develop`, or create a fresh worktree.

**Reference docs (read-only, authoritative):**

- `spp_process_docs/` — legacy process documentation (each shop-floor process has a `*_Documentation.md`).
- `spp_process_docs/console_porting/02_WAVE2.md` — the Wave 2 implementation plan (Bulk Clip Release + Blanking DC + Blank Bin Inward target schemas).

**Permanent project journal (Obsidian vault):**

`/Users/alphaworkz/claude-obsidian/claude/SPP Console/` contains the working notes:

- `_Hub.md` — top-level index
- `_Backlog.md` — **read this first** — tiered list of every open item with status
- `Patterns/Three-Layer Architecture.md` — the canonical pattern doc
- `Patterns/Console Doctype Conventions.md` — std fields + hooks
- `Wave 1 — Mixing & Sheeting/02 Sheeting Process.md`
- `Wave 1 — Mixing & Sheeting/03 Cut Bit Transfer.md`
- `Wave 2 — Blanking Chain/_Wave 2 Overview.md`
- `Wave 2 — Blanking Chain/01 Bulk Clip Release.md`

**Obsidian logging is mandatory** for any non-trivial Console work — every legacy→Console port, every architectural decision, every staging incident gets a note. One process per branch, focused questions per process.

---

## 4. Three sites, how they're wired

| Site | App stack | Purpose | DB | Notes |
|---|---|---|---|---|
| `sppconsole-dev.local` | Frappe v15 + `shree_polymer_console` + Bridge | Console MES (the new system) | MariaDB | Dash served at `/dash`. Tests run here. |
| `25spp.local` | ERPNext v15 + `shree_polymer_ops` | Stock + QI recorder | MariaDB | Console submissions land here as Stock Entries. |
| `spp15.local` | ERPNext v14 + `shree_polymer` | Legacy (replica until retired) | MariaDB | Console submissions also fan out here via Bridge. |

End-to-end test = exercise a process on `sppconsole-dev.local` and verify side-effects appear on `25spp.local` (Stock Entry / QI) and `spp15.local` (legacy doc + retirement of related rows).

Frappe Cloud staging mirrors this triple: `console.m.frappe.cloud` ↔ `sppmaster.frappe.cloud` ↔ `newspp.m.frappe.cloud`. User does staging validation directly there.

---

## 5. Console doctype conventions

Every Console process doctype follows the same shape. When porting a new one, copy the pattern.

**Standard parent fields:**

- `process_code` (Data, read-only, stamped by `before_insert`) — discriminator like `'BULK_CLIP_RELEASE'`
- `release_date` / `entry_date` (Date, reqd)
- `operator_id` → `Console Employee` (link, reqd)
- `submitted_by` → `Console User` (link, set automatically)
- Warehouse fields → `Console Warehouse` (NEVER native `Warehouse`)
- Item fields → `Console Item` (NEVER native `Item`)
- A child table for the line items
- Status fields populated by the Bridge callback (e.g. `legacy_status`, `ops_status`, terminal `status`)

**Standard hooks (`*.py`):**

- `before_insert` → stamp `process_code`, default `submitted_by`.
- `validate` → reject empty / duplicate / retired children, recompute totals.
- `on_submit` → emit a `Console Transaction Log Pending` entry for Bridge fan-out.
- `apply_bridge_result(intent, target, status, payload)` → the intent-aware aggregator (see §2). Atomic per-target merge, plus side-effects on terminal state.

**Two seeder files MUST be updated together when adding a new process:**

- `console_template_seeder.py` — defines the Console Process Template (warehouses, steps, actions, Process Template-level conditions).
- `console_mapping_seeder.py` — defines the Bridge field-map (Console parent/child fields → legacy doc fields).

**Action shape on Process Template** (the Master Batch Mixing pattern is canonical):

```python
{
  "actions": [
    {"name": "ops_stock_entry", "target_system": "Ops",    "condition": "target_system=='Ops'"},
    {"name": "legacy_sync",     "target_system": "Legacy", "condition": "target_system=='Legacy'"},
  ]
}
```

Legacy synchronisation is mediated by `Legacy Sync Mapping` rows; never hand-build legacy payloads inline.

---

## 6. Gotchas (real ones from past sessions)

These have all bitten me. Encode them.

1. **`Console User.autoname = "field:username"`**, NOT email. Test fixtures must set `username` explicitly.
2. **`Console Sheeting Clip.autoname = "field:clip_name"`**. Set both `clip_name` and `barcode_text` in fixtures.
3. **`Console Inspection` requires `inspector_id`** (mandatory). Pre-existing test debt around this — see Backlog "Pre-existing test debt".
4. **`get_available_employees(required_role)`** has a 3-gate filter chain: `Console Employee.is_active=1` AND `user_id` linked AND that user's `roles` text-field contains the role. On staging there are 256 active employees but only 22 have `user_id` and only 6 carry the "Mill Operator" role — empty dropdowns are usually a data gap, not a code bug. As of `3ade2bc`, the helper logs a warning naming the failed gate and supports opt-in `fallback_to_active=1`.
5. **Built dash assets are committed.** If the dash UI doesn't update on Frappe Cloud, check whether the GH Actions workflow `build-dash.yml` ran and committed.
6. **Bridge `cavity_no=1` fallback** at `shree_polymer_legacy_bridge/sync_api.py:868` is now dead code — Console wires `cavity_no` end-to-end. Slated for removal on a separate Bridge branch (`feat/cavity-no-removal-fallback`).
7. **`Console Item Clip Mapping` is Console-native, not a mirror.** Any code that talks about syncing it from Ops is wrong. Console writes it directly when clips get tagged in Sheeting. Ops's version of this doctype is being retired.
8. **`apply_clip_updates(mappings)`** is duplicated at `api.py:1363` and `:3525` (called from `:1264` and `:3769`). Both are the OLD Ops→Console mirror flow. Retire after BCR-1 ships.

---

## 7. Current state — what's merged, what's open, what's TODO

### Merged

- ✅ `cavity_no` end-to-end Console wiring (PR #3)
- ✅ MBM/FBM warehouse seeder drift fix — flipped legacy_warehouse from `Compound - SPP` → `U3-Store - SPP INDIA` (PR #4)

### Open PRs on `iyyanarr/shree_polymer_console`

- 🟡 **PR #5** — Wave 2 Bulk Clip Release Console-side: `Console Bulk Clip Release` controller + `validate_clip_barcode` + 10 tests + cavity backfill patch
- 🟡 **PR #6** — `fix(api): unblock empty operator dropdown in Sheeting + Cut Bit Transfer` — diagnostic logging + opt-in `fallback_to_active=1` + Dash empty-state UX + 7 tests. Cherry-picked split from #5 so it can merge first.

### Tier 1 — Bulk Clip Release blockers (must close before BCR is end-to-end)

| # | Item | Status |
|---|---|---|
| BCR-1 | Console Sheeting Process writes `Console Item Clip Mapping` rows directly; retire `apply_clip_updates`. | 🔴 blocking |
| BCR-2 | Dash `BulkClipReleaseEntry.tsx` swaps `validate_clip_for_release` → `validate_clip_barcode`; capture `mapping_name` per row. | 🔴 blocking |
| BCR-3 | Reconcile `validate_clip_for_release` vs `validate_clip_barcode` (delete, alias, or deprecation window). | 🟡 design |
| BCR-4 | Console mapping seeder entry for `BULK_CLIP_RELEASE` (clip rows → legacy `clip_release_item`). | 🔴 blocking fan-out |
| BCR-5 | Bridge `populate_bulk_clip_release_fields` + dispatcher entry. | 🔴 blocking fan-out |
| BCR-6 | BCR Process Template's actions made real (Master-Batch-Mixing-style action pair). | 🔴 blocking fan-out |
| BCR-7 | E2E staging test on the Frappe Cloud triple. | 🔴 blocking acceptance |

### Tier 1.5 — Wave 1 staging incidents (reported 2026-05-05)

| # | Item | Status |
|---|---|---|
| W1-S0 | Empty operator dropdown across Sheeting + CutBit. | 🟢 fixed (PR #6) |
| W1-S1 | Sheeting: capture legacy-generated SPP batch onto Console audit row. Legacy `material_transfer.create_stock_entry` generates a new SPP batch via `generate_w_serial_no`; Console currently shows the input batch and Legacy shows the derived one — operator confusion. Fix is Console-side capture-back (parse Bridge response, write `output_batch_no` on the Console audit row). | 🔴 unfixed |
| W1-C1 | Cut Bit Transfer "nothing happens" — needs staging Error Log triage across 4 candidate failure modes. | 🔴 unfixed (broken) |
| W1-C2 | Cut Bit Transfer payload shape unification (Console submit vs Bridge populate vs Ops submit each reshape it differently). | 🟡 design-open, depends on C1 |
| W1-C3 | Cut Bit Transfer: move `is_retired` ownership to Console (Ops shouldn't write process state). | 🟡 wait for BCR-1 |

### Tier 2 — Architectural cleanup

| # | Item |
|---|---|
| ARCH-1 | Bridge cavity_no=1 fallback removal (separate Bridge repo PR). |
| ARCH-2 | Ops `Item Clip Mapping` retirement — 24+ refs in `shree_polymer_ops/api.py` + `_create_bulk_clip_mappings` + `api_backup.py`. Gated on BCR Tier 1. |
| ARCH-2b | Retire Console `apply_clip_updates` (api.py:1363 and :3525). Gated on BCR-1. |
| ARCH-3 | Ops `Sheeting Clip Mapping` retirement. |
| ARCH-4 | Ops `Item Bin Mapping` retirement (gated on Wave 3 Bin Issue work). |
| ARCH-5 | Mould Specification source migration (Legacy → Console becomes Ops → Console post-retirement). |

### Tier 3 — Wave 2 rest

- **W2-2 — Blanking DC Entry** — 🔴 entirely not started. No `console_blanking_dc_entry` doctype. Target schema in `spp_process_docs/console_porting/02_WAVE2.md § 2.2`. Legacy ref: `spp_process_docs/Blanking_DC_Entry_Documentation.md`.
- **W2-3 — Blank Bin Inward** — 🔴 entirely not started. No `console_blank_bin_inward_entry` doctype. Same plan + ref pattern.

### Tier 4 — Beyond Wave 2

| Wave | Goal |
|---|---|
| Wave 3 | Production Planning (Work Planning, Add-On Work Planning, Blank Bin Issue) |
| Wave 4 | Inspection Entry (Line / Patrol / Reinspection) |
| Wave 5 | Moulding Production Entry (the target — last in chain) |

### Pre-existing test debt (not introduced by recent work)

- `TestConsoleInspection.test_create_compound_family_inspection_with_readings` — `LinkValidationError: Could not find Item Code: _Test Item` (fixture seeding gap)
- `TestConsoleInspection.test_partial_payload_bypasses_validate_via_local_cache_flag` — `MandatoryError: inspector_id`
- Dash vitest suite — 18 failures from missing `useFrappeGetDoc` mock in `frappe-react-sdk` mock setup

---

## 8. Workflow rules (encode these)

### Branch / commit / PR

- `develop` is the default working branch on Console. Bug fixes and tweaks go straight to `develop`. Only branch (`feat/*`) for genuinely new features.
- Commit prefix style: `feat:`, `fix:`, `test:`, `refactor:`, `docs:`, `chore:`, `perf:`, `ci:`. Scope in parens optional, e.g. `feat(bcr): ...`.
- Push to `iyyanarr/<branch>`. Open PRs on `iyyanarr/`, never `rsvasanth/`.
- For PRs that touch test infrastructure or could regress, cherry-pick the fix into a separate branch + PR so it can merge first.
- No `--no-verify`. No force-push to `main`/`master`/`develop`. No git config edits.

### Test gate (CRITICAL)

> No code goes out without all tests passing first. Syntax checks and JSON-validity checks are NOT a substitute for `bench run-tests`.

Run before every push:

```bash
cd /Users/alphaworkz/frappe-bench
bench --site sppconsole-dev.local run-tests --app shree_polymer_console
```

Frappe Cloud staging is the authoritative E2E surface — "works in staging" is the only signal that closes a Tier 1 / 1.5 item.

### TDD

- Red → Green → Refactor → Verify ≥80% coverage on changed code.
- Use the `tdd-guide` agent on net-new features and bug fixes.
- Place doctype tests next to the doctype (`test_console_<thing>.py`); cross-cutting helper tests under `shree_polymer_console/tests/`.
- Fixture seeding must be idempotent and clean up in `tearDownClass`.

### Diff discipline

- Every changed line traces to the user's request. No drive-by formatting, no speculative error handling, no scope creep.
- Default to no comments. Only add a comment when the WHY is non-obvious (hidden constraint, subtle invariant, workaround for a specific bug).
- Never reference the current task or fix in code comments.

### Communication

- One question at a time. Plain language. The user is learning alongside — verbose multi-option lists overwhelm.
- Surface ambiguity before coding (list interpretations, ask).
- For multi-step work (3+ steps), state a numbered plan with explicit verify clauses per step before starting.
- Short responses by default; match length to task complexity.

### Risky actions

Always confirm before:
- Destructive ops (`rm -rf`, `git reset --hard`, dropping tables, deleting branches)
- Force pushing
- Anything visible to others (PR creates, merges, comments, Slack, etc.)

Authorisation is scoped — once-approved is not always-approved.

---

## 9. Useful commands

```bash
# Bench (run from /Users/alphaworkz/frappe-bench)
bench --site sppconsole-dev.local console
bench --site sppconsole-dev.local migrate
bench --site sppconsole-dev.local run-tests --app shree_polymer_console
bench --site sppconsole-dev.local run-tests --module shree_polymer_console.shree_polymer_console.doctype.console_bulk_clip_release.test_console_bulk_clip_release

# Dash (run from apps/shree_polymer_console/dash)
yarn dev          # local Vite dev server
yarn build        # produces public/dash/assets/* — must commit
yarn test         # vitest

# Git (worktree-aware)
git worktree list
git -C apps/shree_polymer_console fetch iyyanarr
git -C apps/shree_polymer_console push iyyanarr develop

# Graphify (project knowledge graph)
# CLI: per-symlink-target, then merge
graphify update <abs/path/to/repo>/
graphify merge-graphs
# Output: .graphify_spp_workspace/graphify-out/  (currently 4177 nodes / 6203 edges)
```

---

## 10. The "what next" decision tree

If picking up cold, in this order:

1. **Read** `/Users/alphaworkz/claude-obsidian/claude/SPP Console/_Backlog.md` — that's the live source of truth.
2. **Triage Tier 1.5** first (staging is broken there) — W1-C1 (Cut Bit broken) is the hottest. Needs staging Error Log access.
3. **Then Tier 1** (BCR blockers) — BCR-1 unblocks BCR-2 unblocks BCR-3..7 in roughly that order. ARCH-2 / ARCH-2b are gated on BCR-1 landing.
4. **Then Tier 3** — Blanking DC and Blank Bin Inward analysis pass + Obsidian notes (lean style: Console + Bridge + Ops only, NOT legacy native details — those live in `spp_process_docs/`). Note structure: front-end (Dash UX), Console controller, Console Process Template (seeder), Bridge handler, Ops side, brief Legacy summary with pointer.
5. **Then Tier 2 cleanup** when its gating Tier 1 items have shipped.
6. **Tier 4** is far-future; don't pre-design.

Per the most recent user question: **Blanking DC Entry and Blank Bin Inward are entirely unstarted.** No doctypes, no controllers, no Bridge handlers, no Dash UI. The Wave 2 plan in `spp_process_docs/console_porting/02_WAVE2.md` and the legacy reference docs are the input material when work begins.

---

## 11. Memory / preferences (the user)

- **Role:** Solo product/engineering on the SPP Console migration. Learning alongside — one question per turn, plain language.
- **GitHub:** `rsvasanth` (origin remote, but PRs go to `iyyanarr`).
- **Email:** `iamfriday86@gmail.com`.
- **Test discipline:** Strict — tests must pass before push. Staging validation is the closing signal.
- **Doc discipline:** Obsidian logging is mandatory. One process per branch.
- **Communication:** Terse > verbose. Push back when an approach is overcomplicated. State the simpler option.
- **Pet peeves:** Drive-by refactors, multi-question dumps, opening PRs on the wrong fork, scope creep into adjacent code, "look-busy" planning docs without code.

---

## 12. Sanity checklist before reporting a task done

- [ ] All changed lines trace to the user's request.
- [ ] `bench run-tests` clean for the changed app.
- [ ] If Dash changed: `yarn build` ran; assets committed.
- [ ] Branch is `develop` (or a `feat/*` for net-new features).
- [ ] Pushed to `iyyanarr/` (not `rsvasanth/`).
- [ ] Backlog file updated (item moved from 🔴 → 🟢 with the closing commit hash).
- [ ] Obsidian note updated for the affected process / pattern.
- [ ] Staging-relevant items: noted what to verify on the FC triple.

---

## 13. If unsure

Ask. One question. Plain words. Don't guess at field names, business rules, or which fork to push to — the cost of asking is one turn; the cost of guessing wrong is hours of rework.
