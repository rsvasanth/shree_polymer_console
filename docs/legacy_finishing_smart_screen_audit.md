# Legacy Finishing / Smart Screen Audit

This note captures the observed legacy business flow behind the Smart Screen finishing process on `spp15.local`.

The goal is to port the flow into Console without copying the old implementation shape. Console should own the operator workflow and process payload. Ops should only execute the final ERPNext-native document effects when that ownership is intentionally moved.

## Confirmed Legacy Flow

The audited flow after MPE is:

```text
MPE -> Deflashing/Product conversion -> Sub Lot -> Resource Tagging -> Final Visual -> Finished Stock
```

In item terms:

```text
Compound item -> T item -> P item -> P sub-lot batch -> F item
```

The key finishing conversion is:

```text
Consume P item from store
Produce F item good quantity into store
Produce F item rejected quantity into rejection warehouse
```

## Real Chain Audited

Primary example from `spp15.local`:

| Step | Document | Meaning |
| --- | --- | --- |
| MPE | `MLDPE-28888` | Moulding production entry |
| MPE Stock Entry | `MPE-2026-01674` | Produces `T3403`, batch `T26B25Y12` |
| MPE Work Order | `MFG-WO-2026-05580` | Moulding work order for `T3403` |
| Deflashing Stock Entry | `DFE-2026-02524` | Converts `T3403` to `P3403` |
| Sub Lot Process | `SUBLOT-26B25Y12-183088` | Creates finishing sub-lot |
| Sub Lot Entry | `40r3brvkpn` | Stores sub-lot batch reference |
| Sub Lot Repack | `MAT-STE-2026-21233` | Repack from parent `P` batch to child `P` batch |
| Finishing Work Order | `MFG-WO-2026-16789` | Work order to produce `F3403` |
| Final Visual | `SPP-INSP-21708` | Final visual inspection and rejection capture |
| Final Manufacture | `MAT-STE-2026-21234` | Converts `P3403` to `F3403` good/rejected split |

## Evidence Details

### MPE

`MPE-2026-01674`:

| Item | Movement | Qty | Batch |
| --- | --- | ---: | --- |
| `C_60AC02` | consumed from `Sheeting Warehouse - SPP INDIA` | `19.369` | `C_60AC02/26/02/25/003` |
| `T3403` | produced into `U2-Store - SPP INDIA` | `18.900` | `T26B25Y12` |

### Deflashing / Product Conversion

`DFE-2026-02524`:

| Item | Movement | Qty | Batch |
| --- | --- | ---: | --- |
| `T3403` | consumed from `DF434: Suba A - SPP INDIA` | `18.293` | `T26B25Y12` |
| `P3403` | produced into `U2-Store - SPP INDIA` | `3532` | `P26B25Y12` |
| `SCRAP` | produced into `U2-Scrap - SPP INDIA` | `2.750` | blank |

### Sub Lot Repack

`MAT-STE-2026-21233`:

| Item | Movement | Qty | Batch |
| --- | --- | ---: | --- |
| `P3403` | consumed from `U2-Store - SPP INDIA` | `3074` | `P26B25Y12` |
| `P3403` | produced into `U2-Store - SPP INDIA` | `3074` | `P26B25Y12-1` |

### Finishing Work Order

`MFG-WO-2026-16789`:

| Field | Value |
| --- | --- |
| Production Item | `F3403` |
| BOM | `BOM-F3403-002` |
| Qty | `3074` |
| Source Warehouse | `U2-Store - SPP INDIA` |
| FG Warehouse | `U2-Store - SPP INDIA` |
| Status | `Completed` |

BOM `BOM-F3403-002` consumes `P3403` and includes operations:

- `Post Curing`
- `Final Visual Inspection`

### Resource Tagging / Job Cards

For `MFG-WO-2026-16789`:

| Job Card | Operation | Status | Qty |
| --- | --- | --- | ---: |
| `PO-JOB332622` | `Post Curing` | `Completed` | `3074` |
| `PO-JOB332623` | `Final Visual Inspection` | `Completed` | `3074` |

Resource tag:

| Document | Operation | Operator | Batch |
| --- | --- | --- | --- |
| `LRST-2026-17334` | `Post Curing` | `HR-EMP-00341` | `P26B25Y12-1` |

### Final Visual

`SPP-INSP-21708`:

| Field | Value |
| --- | --- |
| Inspection Type | `Final Visual Inspection` |
| Product Ref | `P3403` |
| Batch | `P26B25Y12-1` |
| Inspected Qty | `3074` |
| Rejected Qty | `73` |
| Good Qty | `3001` |

Rejection rows:

| Defect | Qty |
| --- | ---: |
| `DIPRESSION-(DP)` | `7` |
| `SURFACE DEFECT-(SD)` | `24` |
| `MOULD DAMAGE` | `5` |
| `BEND` | `6` |
| `CUTMARK-(CU)` | `14` |
| `FLOW-(FL)` | `17` |

### Final Manufacture

`MAT-STE-2026-21234`:

| Item | Movement | Qty | Batch |
| --- | --- | ---: | --- |
| `P3403` | consumed from `U2-Store - SPP INDIA` | `3074` | `P26B25Y12-1` |
| `F3403` | produced into `U2-Store - SPP INDIA` | `3001` | `F26B25Y12-1` |
| `F3403` | produced into `U2 Rejection - SPP INDIA` | `73` | `F26B25Y12-1` |

## Wider Sample Confirmation

Recent records show the same pattern:

| Sub Lot Process | P Item | F Item | Sub-Lot Batch | Work Order Qty |
| --- | --- | --- | --- | ---: |
| `SUBLOT-26B25Y12-183088` | `P3403` | `F3403` | `P26B25Y12-1` | `3074` |
| `SUBLOT-26d03x01-183083` | `P5113` | `F5113` | `P26D03X01-2` | `1484` |
| `SUBLOT-26d03x01-183081` | `P5113` | `F5113` | `P26D03X01-1` | `1076` |
| `SUBLOT-26e04w01-183079` | `P5027` | `F5027` | `P26E04W01-3` | `820` |
| `SUBLOT-26e11y07-183076` | `P5039` | `F5039` | `P26E11Y07-5` | `1504` |
| `SUBLOT-26e09y11-183070` | `P5042` | `F5042` | `P26E09Y11-3` | `1621` |
| `SUBLOT-26E05Z06-183061` | `P4012` | `F4012` | `P26E05Z06-2` | `1533` |
| `SUBLOT-26e08v02-183058` | `P5083` | `F5083` | `P26E08V02-3` | `2218` |

Each sampled final manufacture entry consumed the `P` item and produced the corresponding `F` item with:

```text
good_qty + rejected_qty = inspected/sub_lot_qty
```

## Legacy Volume

Observed submitted records:

| Record Type | Count |
| --- | ---: |
| `Sub Lot Process` | `23242` |
| `Sub Lot Process` with Work Order | `22893` |
| `SPP Inspection Entry` Final Visual | `21707` |
| `SPP Lot Resource Tagging` ID Trimming | `16680` |
| `SPP Lot Resource Tagging` OD Trimming | `16072` |
| `SPP Lot Resource Tagging` Post Curing | `13232` |

## Porting Contract For Console

Console should model this as a process chain, not as a copy of the Smart Screen implementation:

1. Validate available `P` stock/batch for sub-lot processing.
2. Create a sub-lot intent from parent `P` batch to child `P` batch.
3. Assign operation resources from the BOM operations.
4. Capture final visual inspection defects and rejected quantity.
5. Submit a final payload that consumes `P` and produces `F`.
6. Verify ERP effects:
   - child `P` batch exists
   - finishing Work Order exists and completed
   - required Job Cards completed
   - `SPP Inspection Entry` submitted
   - final manufacture Stock Entry created
   - good `F` stock in store
   - rejected `F` stock in rejection warehouse

## Ownership Recommendation

For the new Console-centric design:

| Layer | Responsibility |
| --- | --- |
| Console | Operator UI, scans, process chain, transaction log, payload preview |
| Legacy Bridge | Legacy record mapping and audit comparison |
| Ops | ERPNext document execution only where needed |
| Smart Screen | Legacy reference until fully replaced |

Avoid copying the old Smart Screen shape directly. It mixes UI, fallback stock adjustments, Work Order creation, Job Card mutation, inspection, and stock entry creation in several paths. The port should extract the business rule and implement one clean transaction path.

