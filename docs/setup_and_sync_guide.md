# Setup and Synchronization Guide

## 1. Initial Setup

After installing the apps, you need to sync the core data from the legacy ERP to the new console and ops engines.

### 1.1 Sync Item Master
```bash
bench --site smartscreen.local execute shree_polymer_custom_app.shree_polymer_custom_app.sync.sync_items
```

### 1.2 Sync BOMs
```bash
bench --site smartscreen.local execute shree_polymer_custom_app.shree_polymer_custom_app.sync.sync_boms
```

### 1.3 Sync Workstations
```bash
bench --site smartscreen.local execute shree_polymer_custom_app.shree_polymer_custom_app.sync.sync_workstations
```

### 1.4 Initial Stock Sync
This pulls the current stock ledger from Legacy ERP into the Console Cache:
```bash
bench --site smartscreen.local execute shree_polymer_console.shree_polymer_console.api.sync_stock_snapshot
```

## 2. Process Templates and Seeders (CRITICAL for Upgrades)

Whenever there are updates to the process flow templates (like adding `__submit: True` or changing the sequence of documents), you **must** run the seeder on the `smartscreen.local` site to update the live database configurations.

### 2.1 Run the Full Console Seeder
This updates all process templates, actions, and field mappings to the latest versions defined in code:
```bash
bench --site smartscreen.local execute shree_polymer_console.console_mapping_seeder.run_all_seeds
```

### 2.2 Run Specific Seeders (If applicable)
If you only need to update the Compound Inspection process specifically:
```bash
bench --site smartscreen.local execute shree_polymer_console.seeder_runner.run_compound_inspection_seed
```

## 3. Routine Operations

### 3.1 Regular Stock Sync
This should be set up as a scheduled background job, but can be run manually:
```bash
bench --site smartscreen.local execute shree_polymer_console.shree_polymer_console.api.sync_stock_snapshot
```
