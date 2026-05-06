# BCR-1 — Sheeting writes `Console Item Clip Mapping` directly (Antigravity instructions)

> **Read [ANTIGRAVITY_HANDOFF.md](./ANTIGRAVITY_HANDOFF.md) first.** This file assumes you understand the Three-Layer architecture, branch rules, test gate, and Console doctype conventions documented there.

---

## 0. Goal in one sentence

Make Console the source of truth for `Console Item Clip Mapping` rows: write them at Sheeting submit time on Console itself, and stop relying on Ops echoing them back via `apply_clip_updates`.

This is **BCR-1** in [`/Users/alphaworkz/claude-obsidian/claude/SPP Console/_Backlog.md`](file:///Users/alphaworkz/claude-obsidian/claude/SPP%20Console/_Backlog.md). It is the top blocker for Bulk Clip Release end-to-end (BCR's `validate_clip_barcode` reads an empty table on dev today).

## 1. Context (verified in code as of commit `1a77a3f`)

Today's flow for clip mappings:

- Dash Sheeting submits with `tagged_clips: [{sheeting_clip, clip_no, qty}]` — see [dash/src/components/processes/SheetingProcessEntry.tsx:297-301](dash/src/components/processes/SheetingProcessEntry.tsx).
- Console writes `Console Sheeting Process` audit row at [shree_polymer_console/shree_polymer_console/api.py:2039](shree_polymer_console/shree_polymer_console/api.py) (`create_local_sheeting_process`) — but **ignores `tagged_clips`**.
- Mapping rows arrive **later** via `apply_clip_updates` ([api.py:1406](shree_polymer_console/shree_polymer_console/api.py) — duplicated at [api.py:3568](shree_polymer_console/shree_polymer_console/api.py)), keyed by `ops_reference`. Called from [api.py:1307](shree_polymer_console/shree_polymer_console/api.py) (post-success Bridge callback) and [api.py:3811](shree_polymer_console/shree_polymer_console/api.py).

Target flow:

```
Dash → Console submit_process
       ↓
       create_local_sheeting_process:
         • writes Console Sheeting Process              (today — keep)
         • writes Console Item Clip Mapping rows        ← NEW
       ↓
       Bridge fans out → Ops creates Stock Entry
       ↓
       apply_bridge_result(target='Ops', status='Success'):
         • backfills ops_reference on existing rows     ← repurposed
       ↓
       (Bulk Clip Release later marks them is_retired — separate Tier 1 work)
```

## 2. Constraints

- **No schema change.** `Console Item Clip Mapping` already has `compound`, `sheeting_clip`, `is_retired`, `spp_batch_number`, `qty`, `ops_reference`, `synced_at`. Use as-is.
- **Idempotent.** Replay (e.g. retry of the same `reference_id`) must not duplicate rows.
- **`ops_reference` is now a back-pointer**, not the source-of-truth key. Allowed to be `NULL` immediately after Console insert; filled later when Ops returns its Stock Entry name.
- **Do not retire `apply_clip_updates` in this PR.** It still serves other process codes. Removal is a separate gated PR (ARCH-2b in the backlog) once this lands in staging.
- **Don't touch CutBit.** CutBit has its own clip impact path (W1-C3 in backlog); copy the pattern there only after BCR-1 is validated.

## 3. Open questions — ask the user BEFORE writing code

These are non-obvious business rules. Don't guess.

**Q1.** Can the same `sheeting_clip` legitimately get tagged to two different `spp_batch_number` values within one Sheeting submission, or is the shop-floor rule one clip → one batch always?
- This decides the idempotency key:
  - One-clip-one-batch → key = `(sheeting_clip, spp_batch_number)` (or just `sheeting_clip` with `is_retired=0`).
  - Otherwise → key must include `reference_id`.

**Q2.** Should `is_cut_bit_item` clips also produce `Console Item Clip Mapping` rows, or only "real" sheeting clips? Today's `apply_clip_updates` does not distinguish — it mirrors whatever Ops returns.

Ask Q1 and Q2 plainly, one at a time, before step 1 of §4. Do not begin coding until both are answered.

## 4. Numbered work plan (with verify clauses)

> **Workflow rules** (from HANDOFF.md): work directly on `develop` for the Console app (this is a porting tweak, not a net-new feature). Push to `iyyanarr/`, never `rsvasanth/`. Never `--no-verify`. Run `bench run-tests` before push.

### Step 1 — Add the mapping-write helper

Add a private helper in [shree_polymer_console/shree_polymer_console/api.py](shree_polymer_console/shree_polymer_console/api.py) (place it next to `apply_clip_updates`):

```python
def _write_clip_mappings_for_sheeting(payload, reference_id):
    """Console-native: write Console Item Clip Mapping rows from a Sheeting payload.

    Idempotent on replay (uses the key decided in Q1).
    ops_reference left NULL — filled later by apply_bridge_result.
    """
    ...
```

- Read `tagged_clips` from `payload['context']['tagged_clips']` (verify the path against an actual Sheeting payload — see `payload_snapshot` field on a recent Console Sheeting Process row).
- For each tagged clip, upsert a row into `Console Item Clip Mapping` with `compound = produced_item`, `sheeting_clip`, `spp_batch_number = mix_barcode`, `qty`, `is_retired=0`, `synced_at=now`, `ops_reference=None`.
- Skip insert when an existing row matches the idempotency key from Q1.
- Honour the Q2 answer for filtering `is_cut_bit_item` clips.

**Verify:** unit test seeds a payload with N tagged_clips → asserts N mapping rows; second call with same payload → still N rows (no dupes).

### Step 2 — Wire it into `create_local_sheeting_process`

In [api.py:2039](shree_polymer_console/shree_polymer_console/api.py), after the existing `_safe_local_create("Console Sheeting Process", ...)` call returns successfully, invoke `_write_clip_mappings_for_sheeting(payload, reference_id)`. Wrap in try/except: log on failure, do not raise (audit trail must succeed even if mapping write fails). Use `frappe.log_error` with title `"create_local_sheeting_process.write_clip_mappings"`.

**Verify:** on `sppconsole-dev.local`, scan a Sheeting flow end-to-end → both the `Console Sheeting Process` row AND the `Console Item Clip Mapping` rows exist after the local-create step, before the Bridge callback returns.

### Step 3 — Repurpose the Ops callback path for `SHEETING_PROCESS`

In [api.py:1307](shree_polymer_console/shree_polymer_console/api.py) — where `apply_clip_updates(captured_msg.get("impacted_clips"))` runs after a successful Bridge call — add a branch:

- If `log.process_code == 'SHEETING_PROCESS'`: for each `m` in `impacted_clips`, **backfill `ops_reference`** onto the row matched by the Q1 key. Do **not** create rows. If no row matches, log a warning (this means Console-side write missed; investigate, don't paper over by inserting).
- Other process codes: keep calling `apply_clip_updates` unchanged.

**Verify:** new test — pre-seed a Console-native row with `ops_reference=NULL`, simulate Ops callback with `impacted_clips: [{name: "X-001", sheeting_clip: ...}]`, assert the row's `ops_reference` becomes `"X-001"` and no second row exists.

### Step 4 — Confirm `validate_clip_barcode` works against `ops_reference=NULL` rows

[api.py:1579](shree_polymer_console/shree_polymer_console/api.py) (`validate_clip_barcode`) should already work — it filters by `is_retired=0`, not by `ops_reference`. Read the SQL to confirm. If the query joins on `ops_reference` anywhere, fix it.

**Verify:** existing 5 `TestValidateClipBarcodeHelper` tests stay green; add a new test where the seeded mapping row has `ops_reference=NULL` and assert `validate_clip_barcode(barcode)` returns the row.

### Step 5 — Tests

Create / extend in [shree_polymer_console/shree_polymer_console/doctype/console_sheeting_process/test_console_sheeting_process.py](shree_polymer_console/shree_polymer_console/doctype/console_sheeting_process/test_console_sheeting_process.py):

1. `test_create_local_sheeting_process_writes_clip_mappings` — happy path.
2. `test_create_local_sheeting_process_is_idempotent_on_replay` — replay safety.
3. `test_apply_bridge_result_backfills_ops_reference_no_dupe` — Step 3 path.
4. `test_validate_clip_barcode_finds_console_native_row` — Step 4 path; can live in [console_bulk_clip_release/test_console_bulk_clip_release.py](shree_polymer_console/shree_polymer_console/doctype/console_bulk_clip_release/test_console_bulk_clip_release.py) under `TestValidateClipBarcodeHelper`.

**Fixture autonames to remember (will bite if you skip):**
- `Console Sheeting Clip` autoname is `field:clip_name` — set both `clip_name` and `barcode_text`.
- `Console User` autoname is `field:username` — NOT email.

**Verify:**
```bash
cd /Users/alphaworkz/frappe-bench
bench --site sppconsole-dev.local run-tests \
  --module shree_polymer_console.shree_polymer_console.doctype.console_sheeting_process.test_console_sheeting_process
bench --site sppconsole-dev.local run-tests \
  --module shree_polymer_console.shree_polymer_console.doctype.console_bulk_clip_release.test_console_bulk_clip_release
```
Both green. Then run the full app:
```bash
bench --site sppconsole-dev.local run-tests --app shree_polymer_console
```
Pre-existing failures (`TestConsoleInspection.test_create_compound_family_inspection_with_readings`, `test_partial_payload_bypasses_validate_via_local_cache_flag`) are documented test debt — confirm they are the only failures.

### Step 6 — Docs

- Update `_Backlog.md`: BCR-1 status `🔴 blocking → 🟢 fixed`, add the closing commit hash.
- Update Obsidian `Wave 1 — Mixing & Sheeting/02 Sheeting Process.md`: replace the "today's flow" architecture section with the new Console-native flow; keep the historical Ops-mirror flow under a "Before BCR-1" heading for posterity.
- Refresh graphify if convenient (`graphify update <repo>/` then `graphify merge-graphs`). Skip if it doesn't run cleanly — graph refresh is not a release gate.

**Verify:** `_Backlog.md` reads correctly, Obsidian note links resolve, no stale "Console Item Clip Mapping is mirrored from Ops" language anywhere.

### Step 7 — PR

Create the PR on `iyyanarr/shree_polymer_console`:

```
Title: feat(sheeting): write Console Item Clip Mapping directly on Console (BCR-1)

Body:
## Summary
- Sheeting now writes Console Item Clip Mapping rows at audit-trail time, not via Ops echo.
- ops_reference repurposed as back-pointer (filled by Ops callback), not source-of-truth.
- apply_clip_updates kept for non-SHEETING_PROCESS callers; full retirement is ARCH-2b.

## Why
Per Three-Layer Architecture, Console owns process state. The old flow gave Ops effective ownership of Console Item Clip Mapping via the impacted_clips echo; this flips it.

## Test plan
- [ ] bench run-tests --module ...console_sheeting_process clean
- [ ] bench run-tests --module ...console_bulk_clip_release clean
- [ ] sppconsole-dev.local: scan Sheeting flow → Console Item Clip Mapping rows exist immediately after submit
- [ ] Frappe Cloud staging: same flow on console.m.frappe.cloud
- [ ] BCR validate_clip_barcode now finds rows on dev (was returning empty before)

## Linked
Closes BCR-1 in _Backlog.md. Unblocks BCR-2..BCR-7.
```

**Verify:** PR opened against `iyyanarr`, GitHub Actions `build-dash.yml` ran (if dash bundle is part of the diff — for this BCR-1 change it should not be), CI green.

### Step 8 — (Gated) ARCH-2b retirement — DO NOT do in the same PR

After this PR has been merged AND validated on Frappe Cloud staging by the user, open a follow-up PR that:
- Deletes both `apply_clip_updates` definitions ([api.py:1406](shree_polymer_console/shree_polymer_console/api.py) and [api.py:3568](shree_polymer_console/shree_polymer_console/api.py)).
- Removes both call sites ([api.py:1307](shree_polymer_console/shree_polymer_console/api.py) and [api.py:3811](shree_polymer_console/shree_polymer_console/api.py)).
- Confirms no other call sites: `grep -rn "apply_clip_updates" shree_polymer_console/` returns zero hits.

**Do not start step 8 until the user explicitly confirms staging validation of BCR-1.**

## 5. Anti-goals

These are out of scope. Do not do them in this PR.

- Do not retire `apply_clip_updates` in this PR (that's ARCH-2b, gated).
- Do not touch CutBit Transfer's clip flow.
- Do not change `Console Item Clip Mapping` schema.
- Do not refactor `_safe_local_create` or the Bridge callback aggregator.
- Do not "fix" any unrelated tests, formatting, or imports while you're in the file.
- Do not create docs/notes the user didn't ask for.

## 6. Diff discipline check (before commit)

Every changed line must trace to one of:
- §4 step 1 (helper)
- §4 step 2 (call site)
- §4 step 3 (callback branching)
- §4 step 4 (only if `validate_clip_barcode` actually needs a fix)
- §4 step 5 (tests)
- §4 step 6 (`_Backlog.md` and Obsidian note)

If you can't justify a line, delete it.

## 7. If unsure

Stop and ask the user one plain question. Don't guess at field names, business rules, or "should I also fix X while I'm here." The cost of asking is one turn; the cost of guessing wrong is hours.
