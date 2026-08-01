# Legacy Downstream Pipeline Audit

Date: 2026-05-27

Source site: `spp15.local`

Purpose: understand the real factory/legacy data pattern after Work Planning and MPE, especially the U1 finishing path.

## Environment Observed

`spp15.local` contains the legacy/downstream apps:

- `shree_polymer_custom_app`
- `smart_screens`
- `spp`
- `shree_polymer_legacy_bridge`

`25spp.local` is the Ops-style target site:

- `shree_polymer_ops`
- ERPNext/Frappe standard apps

## Submitted Record Volumes

Observed submitted counts on `spp15.local`:

| Legacy DocType | Submitted Count | Notes |
| --- | ---: | --- |
| Inspection Entry | 124207 | Line, Patrol, Lot, Incoming, legacy inspection family |
| Deflashing Despatch Entry | 19398 | Dispatch from store to deflashing vendor/location |
| Receive Deflashing Entry | 463 | Used for receiving U1 dispatch lots in sampled data |
| Deflashing Receipt Entry | 28766 | Lot-level deflashing receipt from vendor/location |
| Despatch To U1 Entry | 1585 | Explicit U2 to U1 transfer |
| Sub Lot Creation | 27910 | Older custom-app sublot record |
| Lot Resource Tagging | 63859 | Older custom-app resource/operation record |
| Packing | 13355 | Packing repack/output record |
| Sub Lot Process | 23242 | Smart Screen sublot process |
| Sub Lot Entry | 22885 | Smart Screen generated sublot entry |
| SPP Lot Resource Tagging | 46607 | Smart Screen resource/operation record |
| SPP Inspection Entry | 21707 | Smart Screen Final Visual Inspection records |

## Real Sample Chain

### Inspection Entry

Sample: `INSP-128301`

- Type: `Patrol Inspection`
- Lot: `26E16Z08`
- Item: `T4012 TI`
- Machine: `P18 : DESMA - INJUCTION MOULDING 250 TON`
- Total rejected qty: `3 Nos`
- Stock Entry reference: `RPI-2026-03759`
- Stock movement example:
  - Type: `Material Transfer`
  - Source: `U2-Store - SPP INDIA`
  - Target: `Moulding Rejection  - SPP INDIA`

Pattern:

- Line, Patrol, Lot, and Incoming inspection rejection quantities create material-transfer Stock Entries to moulding rejection.
- Legacy `Inspection Entry` validates duplicate inspection by lot/type, except Final Visual has special handling.

### Deflashing Despatch Entry

Sample: `DDE-19599`

- Vendor/location code: `DF039`
- Warehouse: `DF039:  SANTHANAKUMARI - SPP INDIA`
- Lot: `26E15U03`
- Item: `T5003`
- Source warehouse: `U2-Store - SPP INDIA`
- Target warehouse: deflashing vendor/location warehouse
- Qty: `5713 Nos` / `16.568 Kg`

Pattern:

- Deflashing dispatch moves lots from U2 store to a deflashing vendor/location warehouse.
- A child row carries lot number, SPP batch number, batch number, source warehouse, vendor warehouse, qty in Nos, and weight in Kg.

### Deflashing Receipt Entry

Sample: `DRE-29051`

- Vendor/location: `DF400: OPERATORS SPP - SPP INDIA`
- Lot: `26D06U03`
- Item: `T5053`
- Stock Entry reference: `DFE-2026-03806`
- Captures:
  - dispatched Nos
  - received Nos
  - difference Nos and percentage
  - expected scrap
  - actual scrap
  - scrap difference

Pattern:

- Deflashing receipt is not only a receive movement. It also records yield/scrap variance.
- Console design must preserve variance fields or explicitly defer them.

### Despatch To U1 Entry

Sample: `DPU-01635`

- Vehicle: `TN20DK9843`
- Vendor/source label: `U2-Store - SPP INDIA`
- Total lots: `17`
- Total qty: `97374 Nos` / `127.193 Kg`
- Stock Entry: `STE-2026-11754`
- Movement:
  - Type: `Material Transfer`
  - Source: `U2-Store - SPP INDIA`
  - Target: `Unit-1 Transit Store - SPP INDIA`

Pattern:

- Dispatch to U1 is an explicit transfer gate.
- It moves submitted/accepted lots from U2 store into a transit warehouse, not directly into U1 store.
- Stock Entry uses `add_to_transit = 1` in legacy code.

### U1 Receiving

Legacy sample: `Receive Deflashing Entry` record `RDPU-00478`

- Source document reference: `dd_number = dpu-01633-1`
- Receiving warehouse: `U1-Store - SPP INDIA`
- Total received lots: `25`
- Total qty: `167378 Nos` / `137.429754926 Kg`
- Child row sample:
  - Lot: `26E12Z03`
  - Item: `P5050`
  - Batch: `P26E12Z03`
  - Stock Entry: `MAT-STE-2026-20826`
- Movement:
  - Type: `Material Transfer`
  - Source: `Unit-1 Transit Store - SPP INDIA`
  - Target: `U1-Store - SPP INDIA`

Pattern:

- The same legacy DocType name `Receive Deflashing Entry` is used for the sampled U1 receiving flow from `Despatch To U1 Entry`.
- Console should probably name this operator process as `U1 Receiving Entry`, even if the legacy bridge maps it to `Receive Deflashing Entry`.

### Sub Lot Creation / Smart Screen Sub Lot Process

Legacy custom-app sample: `SUBL-2026-00201`

- Parent lot: `26D17X05`
- New sublot: `26D17X05-2`
- Item: `T5001`
- Batch: `T26D17X05`
- Warehouse: `U2-Store - SPP INDIA`
- Stock Entry: `MAT-STE-2026-20898`
- Type: Repack

Smart Screen sample: `SUBLOT-26B25Y12-183088`

- Parent SPP batch: `26B25Y12`
- Item: `P3403`
- Parent batch: `P26B25Y12`
- Available qty: `3522 Nos`
- Inspection/sublot qty: `3074 Nos`
- New sublot: `26B25Y12-1`
- New barcode/batch: `P26B25Y12-1`
- Warehouse: `U2-Store - SPP INDIA`
- Creates child operations, rejection rows, and reference docs.

Pattern:

- Sublot creation is a Repack operation.
- New batch pattern appends a numeric suffix to the parent batch/lot.
- Smart Screen `Sub Lot Process` creates:
  - `Sub Lot Entry`
  - Work Order
  - Job Cards
  - Lot Resource Tags
  - Final Visual Inspection when relevant

### Lot Resource Tagging

Legacy custom-app sample: `LRST-2025-08831`

- Operation: `Post Curing`
- Lot: `25D01Y14`
- Batch: `P25D01Y14`
- Warehouse: `U2-Store - SPP INDIA`
- Operator: `HR-EMP-00341`
- Job Card: `PO-JOB201646`
- Work Order: `MFG-WO-2025-12077`
- Stock Entry: `MAT-STE-2025-17351`

Smart Screen sample: `LRST-2026-17334`

- Operation: `Post Curing`
- SPP batch: `26B25Y12-1`
- Batch: `P26B25Y12-1`
- Warehouse: `U2-Store - SPP INDIA`
- Operator: `HR-EMP-00341`

Pattern:

- Lot Resource Tagging links operation, operator, work order/job card, lot/batch, and warehouse.
- Final Visual Inspection is treated specially: Smart Screen creates `SPP Inspection Entry` instead of a normal resource tag for that operation.

### Final Visual Inspection

Smart Screen sample: `SPP-INSP-21708`

- Inspection type: `Final Visual Inspection`
- Lot: `26B25Y12-1`
- Item: `P3403`
- Batch: `P26B25Y12-1`
- Warehouse: `U2-Store - SPP INDIA`
- Inspected qty: `3074 Nos`
- Rejected qty: `73 Nos`
- Defect rows: `FV Inspection Entry Item`

Pattern:

- Final Visual Inspection belongs to the Smart Screen finishing family.
- It is tied to sublot identity and uses Nos quantities.
- Rejection data can be created from `Sub Lot Process.rejection_items`.

### Packing

Sample: `PACKG-13490`

- Packed item: `NB12004`
- Warehouse: `U2-Store - SPP INDIA`
- Packing type: `Box`
- Total qty: `500 Nos` / `14.706 Kg`
- Stock Entry: `MAT-STE-2026-21195`
- Packing serial: `PCKG-SN-2026-02071`
- Barcode text: `260516-0020`
- Child source lots:
  - `26E02X11-2`
  - `26E07Y14-1`

Pattern:

- Packing is a Repack operation.
- It consumes one or more finished/sublot batches and produces a packed item/batch with a generated packing barcode.
- It can include balance lot rows.

## Design Implications For Console

### U1 Is A Finishing Factory Context

Factory feedback says U1 mostly handles:

- Sub Lot Process
- Lot Resource Tagging
- Final Visual Inspection
- Packing

Legacy data supports a transfer gate model:

1. `Despatch To U1 Entry`: U2 Store -> Unit-1 Transit Store
2. `U1 Receiving Entry`: Unit-1 Transit Store -> U1 Store
3. U1 finishing operations begin after receiving

### Recommended Console Process Names

Use operator-friendly Console names even if the legacy bridge maps to older DocTypes:

| Console Process | Legacy / Smart Screen Target |
| --- | --- |
| Deflash Dispatch Entry | `Deflashing Despatch Entry` |
| Deflash Receiving Entry | `Deflashing Receipt Entry` or return flow, needs exact route split |
| Dispatch To U1 | `Despatch To U1 Entry` |
| U1 Receiving Entry | sampled legacy `Receive Deflashing Entry` for DPU receive |
| Sub Lot Process | Smart Screen `Sub Lot Process` + `Sub Lot Entry` |
| Lot Resource Tagging | Smart Screen `SPP Lot Resource Tagging` |
| Final Visual Inspection | Smart Screen `SPP Inspection Entry` |
| Packing | legacy `Packing` |

### Stock Movement Summary

| Stage | Native Movement Observed |
| --- | --- |
| Line/Patrol/Lot Inspection rejection | Material Transfer to `Moulding Rejection - SPP INDIA` |
| Incoming Inspection rejection | Material Transfer to `Moulding Rejection - SPP INDIA` |
| Deflash Dispatch | Material Transfer from U2 Store to deflashing vendor/location |
| Deflash Receipt | Material Transfer back plus scrap/yield variance tracking |
| Dispatch To U1 | Material Transfer from U2 Store to `Unit-1 Transit Store` |
| U1 Receiving | Material Transfer from `Unit-1 Transit Store` to `U1-Store` |
| Sub Lot Process | Repack, parent batch to suffixed sublot batch |
| Packing | Repack, source lots to packed item/batch |

## Open Questions

- Confirm whether U1 receiving should remain bridged to `Receive Deflashing Entry` or get a new legacy bridge adapter with clearer naming.
- Confirm exact split between `Receive Deflashing Entry`, `Deflashing Receipt Entry`, and `Despatched Material Return Entry`.
- Confirm whether U1 finishing always uses `U1-Store - SPP INDIA`, or whether U2 can still run sublot/final visual/packing for some item families.
- Confirm whether Smart Screen `Sub Lot Process` should be ported as one Console process or split into:
  - Sub Lot Creation
  - Lot Resource Tagging
  - Final Visual Inspection
- Confirm whether packing must wait for Final Visual Inspection acceptance.
