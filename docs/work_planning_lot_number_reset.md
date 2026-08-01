# Work Planning — Lot Number Pattern & Serial Reset

Two Work Planning settings control how lot numbers look and count. Both live in
**Console SPP Settings → Work Planning**.

## 1. Lot Number Pattern

**Console SPP Settings → Work Planning → Lot Number Pattern** lets an admin type
the exact format they want. It is a template with tokens:

| Token | Becomes | Example (2026-07-29, shift A, serial 3) |
|-------|---------|------------------------------------------|
| `{YYYY}` / `{YY}` | 4- / 2-digit year | `2026` / `26` |
| `{MM}` | month number | `07` |
| `{MONTH}` | month letter A–L | `G` |
| `{DD}` | day of month | `29` |
| `{SHIFT}` | shift series | `A` |
| `{SERIAL}` | running serial, no padding | `3` |
| `{SERIAL2}` / `{SERIAL3}` | serial zero-padded to 2 / 3 | `03` / `003` |

Anything that isn't a token — dashes, slashes, literal letters — is kept exactly
as typed. So `WP-{YY}{MM}{DD}/{SHIFT}{SERIAL3}` produces `WP-260729/A003`.

The **default** is `{YY}{MONTH}{DD}{SHIFT}{SERIAL2}`, which yields `26G29A03` —
identical to how lot numbers were built before this setting existed. Leave it
blank and you get that default.

## 2. Serial Reset

The `{SERIAL}` token is a running count. When it restarts at `1` is controlled
by the **Lot Number Serial Reset** setting.

Example: in `26G29A03`, the serial is **03** — the running count `01`, `02`,
`03`, …

## What the setting does

**Console SPP Settings → Work Planning → Lot Number Serial Reset** controls when
that serial count goes back to `1`:

| Option | The serial `01, 02, 03…` restarts… | Use when |
|--------|-------------------------------------|----------|
| **Per Shift** (default) | for each date **and** shift series | Each shift should number its own lots from 1. This is the original behaviour. |
| **Per Day** | once per day, shared across all shifts | One continuous count for the whole day, no matter the shift. |
| **Per Month** | on the 1st of each month | A single count that runs through the month. |
| **Never** | never — it keeps climbing forever | One ever-increasing count across all time. |

The default is **Per Shift**, which is exactly how lot numbers were generated
before this setting existed — so nothing changes until an admin picks a
different option.

## Continuity with the Legacy system

The very first lot of a new period doesn't blindly start at `01`. Console first
peeks at the Legacy **Moulding Serial No** records for the same period and starts
from where Legacy left off, so the two systems never mint the same number. The
reset period you choose above also scopes this Legacy peek — e.g. **Per Day**
continues from Legacy's highest number for that whole day.

## Where it lives in code

- Setting fields: `Console SPP Settings.work_planning_lot_pattern`,
  `Console SPP Settings.work_planning_lot_reset`
- Generator: `shree_polymer_console.shree_polymer_console.api.get_console_lot_number`
- Pattern rendering: `_format_lot_number(pattern, date, shift_series, serial)`
- Reset-period logic: `_work_planning_lot_scope(reset_mode, date, shift_series)`
- Both unit-tested in `tests/test_work_planning_lot_scope.py`
