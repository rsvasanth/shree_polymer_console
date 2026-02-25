# Compound Inspection — UI Data Flow

> **Component:** `CompoundInspectionEntry.tsx`  
> **Process Code:** `COMPOUND_INSPECTION`  
> **Sync Strategy:** Both (Parallel) → Legacy Bridge + Ops ERP

---

## Overview

```
Operator Scan ──► Barcode Scan ──► Weights/Cavity ──► Aging Check
                                                            │
                                               ┌────────────┴─────────────┐
                                         Aging OK                  Aging Insufficient
                                               │                          │
                                           Continue            Maturation Approver Scan
                                               │                          │
                                               └──────────────────────────┘
                                                            │
                                                     QC Readings Entry
                                                            │
                                               ┌────────────┴─────────────┐
                                          All in Range             Any Out of Range
                                               │                          │
                                        status=Accepted       Quality Approver Scan
                                               │              status=Rejected
                                               └──────────────────────────┘
                                                            │
                                                  Submit ──► Dual-site sync
```

---

## Step-by-Step State Transitions

### Step 1 — Operator Scan

| Trigger | API | State Updated | Gating Effect |
|---------|-----|---------------|---------------|
| Enter / Button click on Employee ID | `validate_operator_role` | `operatorName` | Barcode input **disabled** until this succeeds |

```
Input: { employee_id, required_role: "Lab Assistant" }
Success → operatorName = result.employee_name  (green badge)
Failure → error banner shown, operatorName stays empty
```

---

### Step 2 — Compound Barcode Scan

| Trigger | API | State Updated |
|---------|-----|---------------|
| Enter / Button click on barcode | `validate_compound_barcode` | `compoundInfo`, `readings[]` |

```
Input: { barcode }
Success → compoundInfo = {
  item_code, compound_ref, batch_no, qty,
  stock_id, dc_receipt_id, warehouse, qc_template,
  parameters: [{ specification, min_value, max_value, unit }]
}
→ QC readings array built dynamically from parameters
→ checkAging() fired immediately (no user action needed)
```

**QC Readings Built:**
```ts
parameters.map(p => ({
  specification: p.specification,
  observed: '',           // empty until user types
  min_value: p.min_value,
  max_value: p.max_value,
  legacy_key: "hardness_observed" | "sg_observed" | ...
  oor_key:    "no_enough_hardness" | "oor_sg" | ...
}))
```

---

### Step 3 — Aging Check (Automatic)

| Trigger | API | State Updated |
|---------|-----|---------------|
| After barcode success | `check_compound_aging` | `noEnoughAging`, `agingChecked` |

```
Input: { compound_ref }
Result: { no_enough_aging: 0 | 1 }

─── if no_enough_aging = 1 ──────────────────────────────────────────────
  → Orange alert banner shown
  → Maturation Approver card rendered
  → Cannot submit without approverName
─── if no_enough_aging = 0 ──────────────────────────────────────────────
  → Proceed directly to QC entry
```

---

### Step 4 — Sample Weight + Cavity No.

| Field | Validation | Derived Value |
|-------|-----------|---------------|
| `sampleWeight` | 0 < x ≤ 100 g | `transferQty = max(0, batch_qty − sample_weight)` |
| `cavityNo` | integer > 0 | — |

Transfer Qty is displayed live (read-only) and included in the payload for the Ops Material Transfer step.

---

### Step 5 — Maturation Approver *(conditional)*

**Shown only when:** `agingChecked && noEnoughAging === true`

```
Input: { employee_id, required_role: "Lab Assistant" }
Success → approverName shown (green badge)
Submit blocked if noEnoughAging && !approverName
```

---

### Step 6 — QC Readings Entry

Each reading shows a live **OUT / OK badge** computed per keystroke:

```ts
isOOR(observed, min_value, max_value):
  → parseFloat(observed) < min_value  →  OUT (red)
  → parseFloat(observed) > max_value  →  OUT (red)
  → within range                      →  OK  (green)
  → empty string                      →  no badge
```

**Derived Status Badge** (shown in QC card header):

| Condition | Status |
|-----------|--------|
| All readings filled + none OOR | `Accepted` (green) |
| Any OOR + quality approver present | `Rejected` (red) |
| Any OOR + no quality approver yet | *(no badge)* |
| Not all readings filled | *(no badge)* |

---

### Step 7 — Quality Approver *(conditional)*

**Shown only when:** `anyOOR === true` (any reading out of range)

```
Input: { employee_id, required_role: "Quality Inspector" }
Success → qualityApproverName shown (green badge)
Submit blocked if anyOOR && !qualityApproverName
```

---

## Payload Structure

```ts
{
  reference_id: timestamp,

  metadata: {
    process_type: "COMPOUND_INSPECTION",
    process_code: "COMPOUND_INSPECTION",
    entry_role: "Lab Assistant",
  },

  config: {
    source_warehouse: compoundInfo.warehouse,
    operation: "Compound Testing",
  },

  // ── Legacy Bridge → Compound Inspection doctype ──
  compound_inspection_data: {
    posting_date, scan_compound, item_code, compound_ref,
    batch_no, dc_receipt_id, sample_weight, cavity_no,
    batch_qty, transfer_qty, qc_template,
    operator_id, operator_name,
    no_enough_aging, approver_id, approver_name,
    quality_approver_id, quality_approver_name,
    status,                          // "Accepted" | "Rejected"
    hardness_observed, no_enough_hardness,
    sg_observed,       no_enough_sg,
    ts2_observed,      no_enough_ts2,
    tc_90_observed,    no_enough_tc90,
  },

  // ── Ops ERP → Quality Inspection ──
  quality_inspection_data: {
    item_code, batch_no, status,
    readings: [{ specification, observed, min, max, status }]
  },

  // ── Ops ERP → Stock Entry (Material Transfer) ──
  // Included ONLY when status === "Accepted"
  stock_entry_data: {
    purpose: "Material Transfer",
    items: [{ item_code, qty: transfer_qty, batch_no,
              s_warehouse: "Compound Testing - SPP INDIA",
              t_warehouse: "U3-Store - SPP INDIA" }]
  } | null,
}
```

---

## Submission Sequence

```
handleSubmit()
  │
  ├─ Client-side validation:
  │   ✗ No operatorName       → error banner
  │   ✗ No compoundInfo       → error banner
  │   ✗ sampleWeight invalid  → error banner
  │   ✗ cavityNo ≤ 0          → error banner
  │   ✗ aging + no approver   → error banner
  │   ✗ any reading empty     → error banner
  │   ✗ OOR + no QA approver  → error banner
  │
  ├─ POST initialize_submission({ payload })
  │     → Creates "Pending" Console Transaction Logs (one per target)
  │     → Returns: { target_logs: [{log_name, target}], reference_id }
  │
  ├─ Show Result Modal (status: "Processing")
  │
  └─ Promise.all(target_logs.map(logInfo =>
        POST execute_submission_step({ log_name, target_info })
        → Each target runs concurrently
        → UI updates each badge independently as results arrive
     ))
        │
        ├─ Legacy: Creates CM-INSP-XXXXX in legacy system
        └─ Ops:    Creates Quality Inspection
                   + Stock Entry (only if Accepted)

Final status:
  All Success       → "Success"  (green)
  Some Success      → "Partial Success"  (orange)
  All Failed        → "Failed"  (red)
```

---

## Conditional Rendering Summary

| Section | Condition | Guard for Submit |
|---------|-----------|-----------------|
| Barcode input | `operatorName` is set | — |
| Compound details + body | `compoundInfo !== null` | — |
| Aging alert | `agingChecked && noEnoughAging` | — |
| Maturation Approver card | `agingChecked && noEnoughAging` | ✅ `approverName` required |
| QC OUT badge | `isOOR(observed, min, max)` | — |
| Quality Approver card | `anyOOR === true` | ✅ `qualityApproverName` required |
| Submit button enabled | `!isSubmitting && compoundInfo && operatorName` | — |

---

## API Endpoints Used

| Method | Endpoint | When Called |
|--------|----------|-------------|
| POST | `validate_operator_role` | Operator scan + Maturation approver + Quality approver |
| POST | `validate_compound_barcode` | Compound barcode scan |
| POST | `check_compound_aging` | Auto after barcode success |
| POST | `initialize_submission` | Submit button click |
| POST | `execute_submission_step` | One call per target (concurrent) |

---

## File Locations

| File | Purpose |
|------|---------|
| `dash/src/components/processes/CompoundInspectionEntry.tsx` | Main UI component |
| `dash/src/__tests__/CompoundInspectionEntry.test.tsx` | 26 unit tests (Vitest + RTL) |
| `dash/src/lib/processRegistry.tsx` | Routes `COMPOUND_INSPECTION` → component |
| `shree_polymer_console/api.py` | `validate_compound_barcode`, `check_compound_aging`, `get_active_processes` |
| `shree_polymer_console/seed_compound_inspection.py` | Seeds template + legacy mapping |
| `shree_polymer_legacy_bridge/sync_api.py` | Idempotency + CM-INSP creation |
| `shree_polymer_ops/api.py` | `TransactionEngine` with conditional action support |
