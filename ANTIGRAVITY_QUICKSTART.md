# SPP Console — Quickstart (1 page)

For the full brief see [ANTIGRAVITY_HANDOFF.md](./ANTIGRAVITY_HANDOFF.md).

## What this is

A 4-app Frappe migration. Three sites:

- **Console** (`sppconsole-dev.local`, Frappe v15 + React/Dash) — MES + business logic. Source of truth.
- **Ops** (`25spp.local`, ERPNext v15) — dumb recorder (Stock Entries, QIs). No process logic.
- **Legacy** (`spp15.local`, ERPNext v14) — replica until retirement.

Bridge app (`shree_polymer_legacy_bridge`) fans Console submissions out to Ops + Legacy. Frappe Cloud staging mirrors all three and is the authoritative E2E surface.

## Three-Layer rule

```
Dash → Console (writes state, emits Pending log)
        → Bridge (populator + dispatch)
            → Ops (eager, fail fast)
            → Legacy (cautious, tolerate failures)
        → apply_bridge_result(intent, target, status, payload)  # atomic aggregator
```

Process masters (`Console Item Clip Mapping`, `Console Sheeting Clip Mapping`, `Console Item Bin Mapping`) are **Console-native**, not mirrored from Ops. Anything in Ops that resembles process-master logic is dead code being retired.

## Branch / PR rules

- Default branch is **`develop`** on Console. Bug fixes go straight to `develop`. `feat/*` only for net-new features.
- Push and PR to **`iyyanarr/`**, NEVER `rsvasanth/` (even if `origin` shows otherwise).
- Built dash assets in `shree_polymer_console/public/dash/assets/` are **committed** — Frappe Cloud doesn't run `yarn build`.
- No `--no-verify`. No force-push. No git config edits.

## Test gate

> No code goes out without all tests passing first. Syntax/JSON validity is NOT a substitute.

```bash
cd /Users/alphaworkz/frappe-bench
bench --site sppconsole-dev.local run-tests --app shree_polymer_console
```

Staging-validated = closed.

## Console doctype shape

Standard parent fields: `process_code` (stamped in `before_insert`), `release_date`/`entry_date`, `operator_id` → `Console Employee`, `submitted_by` → `Console User`, warehouse → `Console Warehouse`, item → `Console Item`, child table, status fields populated by Bridge.

Standard hooks: `before_insert` (stamp process_code), `validate` (reject empty/dupe/retired children), `on_submit` (emit `Console Transaction Log Pending`), `apply_bridge_result` (intent-aware aggregator with side-effects on terminal state).

Two seeders updated together: `console_template_seeder.py` (Process Template) + `console_mapping_seeder.py` (Bridge field map).

## Gotchas

1. `Console User.autoname = field:username` (NOT email).
2. `Console Sheeting Clip.autoname = field:clip_name`.
3. `Console Inspection` requires `inspector_id`.
4. `get_available_employees` has a 3-gate filter chain — empty dropdowns are usually a data gap (sparse Console User.roles), not a code bug. Pass `fallback_to_active=1` to unblock operators.
5. Dash UI not updating on Frappe Cloud → check `build-dash.yml` GH Actions ran.

## Where things live

- App: `/Users/alphaworkz/frappe-bench/apps/shree_polymer_console/`
- Backlog (live source of truth): `/Users/alphaworkz/claude-obsidian/claude/SPP Console/_Backlog.md`
- Architecture pattern: `/Users/alphaworkz/claude-obsidian/claude/SPP Console/Patterns/Three-Layer Architecture.md`
- Legacy reference docs: `spp_process_docs/`
- Wave 2 plan: `spp_process_docs/console_porting/02_WAVE2.md`

## Pick-up order

1. Read `_Backlog.md` first.
2. Tier 1.5 (staging incidents) before Tier 1 (BCR blockers) before Tier 3 (Blanking DC + Blank Bin Inward — both unstarted) before Tier 2 (cleanup) before Tier 4 (far future).
3. Currently open: PR #5 (BCR Wave 2) and PR #6 (operator dropdown unblock — merge first, dedupes #5's shared commits).

## Communication

One question per turn, plain language. Push back on overcomplicated approaches. State the simpler option. Surface ambiguity before coding. Default to terse. Don't narrate internal deliberation.
