# Factory Pipeline Context

This document captures factory-provided process knowledge for the SPP manufacturing pipeline.

It is a working context note. Do not treat this as implementation authority until each process is verified against:

- legacy records and screenshots
- Console Process Template configuration
- Console transaction logs
- Ops native ERPNext document logs
- stock/cache movement before and after submission
- factory UAT confirmation

## Current Known Pipeline

The current confirmed pipeline from factory feedback is:

1. Mixing processes
2. Compound Inspection
3. Compound Deviation, when inspection is rejected or requires deviation handling
4. Sheeting Process
5. Cut Bit Transfer, where applicable
6. Blanking DC
7. Blank Bin Inward
8. Work Planning
9. Blank Bin Issue
10. Line Inspection
11. Patrol Inspection
12. Moulding Production Entry
13. Lot Inspection
14. Deflash Dispatch Entry
15. Deflash Receiving Entry
16. Incoming Inspection
17. Factory split / transfer decision
18. Dispatch to U1
19. U1 Receiving Entry
20. Sub Lot Process
21. Lot Resource Tagging
22. Final Visual Inspection
23. Packing

## Process Chain Notes

### Work Planning To MPE

After Work Planning:

- Blank Bin Issue issues prepared blank bins against the planned job/lot.
- Line Inspection and Patrol Inspection are part of the inspection cycle before or around moulding execution.
- Moulding Production Entry records actual production for the lot.
- Lot Inspection follows MPE and becomes the next quality gate.

Open points:

- Confirm whether Line Inspection and Patrol Inspection happen before MPE, during MPE, after MPE, or can happen independently.
- Confirm whether Line/Patrol Inspection produce native ERPNext Quality Inspection records, Console-only records, or legacy-only records.
- Confirm whether MPE can submit if Line/Patrol Inspection is missing.

### Post-MPE / Deflashing Flow

After Lot Inspection:

- Deflash Dispatch Entry sends material out for deflashing.
- Deflash Receiving Entry receives material back from deflashing.
- Incoming Inspection checks returned deflashed material.

Open points:

- Confirm whether deflashing is always vendor/outside movement or can be internal.
- Confirm source and target warehouses for each deflash movement.
- Confirm whether rejected incoming inspection moves to deviation/rework/scrap.

### Two-Factory Split

After Incoming Inspection, the process can split by factory path:

- Dispatch to U1
- U1 Receiving Entry
- Sub Lot Process
- Lot Resource Tagging
- Final Visual Inspection
- Packing

Current factory understanding:

- U1 mostly owns the downstream finishing/packing tail:
  - Sub Lot Process
  - Lot Resource Tagging
  - Final Visual Inspection
  - Packing
- U1 should not be treated as a full duplicate of the upstream manufacturing flow unless factory feedback later confirms otherwise.
- Console design should therefore support U1 as a receiving + finishing factory context after dispatch from the upstream factory.

Open points:

- Confirm what decides the split between factories.
- Confirm whether U1 receives through ERPNext Stock Entry, Delivery Note, Material Transfer, or custom legacy record.
- Confirm if Sub Lot Process and Lot Resource Tagging belong fully in Console, legacy bridge, Ops, or smart screen migration scope.
- Confirm if Final Visual Inspection is the same flow previously explored from Smart Screen.

## Ownership Principles To Validate

- Console should own operator workflow, scan sequence, transaction audit, and process identity.
- Ops should only receive native ERPNext documents where possible.
- Legacy bridge should preserve existing business behavior during migration.
- Smart Screen flows must be audited before porting, especially Sub Lot Process, Lot Resource Tagging, and Final Visual Inspection.

## Immediate Next Mapping Work

1. Map each process to existing legacy DocType / Smart Screen screen / Console component.
2. Mark whether each process is already ported, partially ported, or missing.
3. For each process, identify:
   - input barcode or lot identity
   - source warehouse
   - target warehouse
   - native ERPNext document expected in Ops
   - legacy document expected
   - Console local document expected
   - stock cache update rule
   - required Cypress test
4. Build real-data tests in pipeline order.

## Current Risk

The pipeline is longer than the initially active Console porting scope. The stages after MPE need careful audit before implementation so that Console does not duplicate old complexity or create hidden side effects in Ops.

## Legacy Data Audit Update - 2026-05-27

See `docs/legacy-downstream-pipeline-audit.md` for real submitted legacy samples from `spp15.local`.

Key findings:

- `Despatch To U1 Entry` is an explicit U2 to U1 transfer gate.
- Dispatch to U1 moves stock from `U2-Store - SPP INDIA` to `Unit-1 Transit Store - SPP INDIA`.
- The sampled U1 receiving flow uses `Receive Deflashing Entry` records with `dd_number` pointing to a DPU/Despatch-to-U1 reference.
- U1 receiving moves stock from `Unit-1 Transit Store - SPP INDIA` to `U1-Store - SPP INDIA`.
- Smart Screen `Sub Lot Process` is not only a UI page; on submit it can create:
  - `Sub Lot Entry`
  - Work Order
  - Job Cards
  - `SPP Lot Resource Tagging`
  - `SPP Inspection Entry` for Final Visual Inspection
- Packing is a Repack process that consumes one or more source lots/sublots and produces a packed item/batch with a generated packing barcode.

Design implication:

- Console should model `Dispatch To U1` and `U1 Receiving Entry` as explicit transfer gates.
- Console should treat U1 as a downstream finishing/packing factory context.
- Legacy bridge naming may differ from operator-facing Console naming. For example, Console can call the process `U1 Receiving Entry` even if the legacy target remains `Receive Deflashing Entry`.
