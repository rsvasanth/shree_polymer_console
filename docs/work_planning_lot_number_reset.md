# Work Planning — Lot Number Serial Reset

## What a lot number looks like

Every Work Planning item gets a lot number shaped like:

```
{YY}{MonthLetter}{DD}{ShiftSeries}{Serial}
```

Example: `26G29A03` = year **26**, **G** = July, day **29**, shift series **A**,
serial **03**. The serial is the running count — `01`, `02`, `03`, …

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

- Setting field: `Console SPP Settings.work_planning_lot_reset`
- Generator: `shree_polymer_console.shree_polymer_console.api.get_console_lot_number`
- Reset-period logic: `_work_planning_lot_scope(reset_mode, date, shift_series)`
  (unit-tested in `tests/test_work_planning_lot_scope.py`)
