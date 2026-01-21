# Shree Polymer Console: Setup & Synchronization Guide

This document provides a comprehensive overview of the initial configuration and the underlying mechanisms for device registration and real-time data synchronization between the **Console** (Shopfloor) and **Ops** (ERPNext) applications.

## 1. Initial Setup & Configuration

To set up a new Console instance, follow these steps:

### A. Environment Preparation
1.  Ensure the `shree_polymer_console` app is installed on your Frappe bench.
2.  Build the frontend dashboard:
    ```bash
    cd apps/shree_polymer_console/dash
    yarn build
    ```

### B. Console Device Settings
Access the **Console Device Settings** DocType in the Console app and configure the following:

| Field | Description | Example |
| :--- | :--- | :--- |
| **Ops Site URL** | The URL of your ERPNext (Ops) instance. | `https://sppmaster.frappe.cloud` |
| **API Key** | Generated from the User profile on the Ops site. | `7f4ed33b6a3b89c` |
| **API Secret** | Generated alongside the API Key on the Ops site. | `••••••••••••••••` |
| **Device Identifier** | A unique ID for this specific terminal. | `MIX-01` |
| **Display Name** | Human-readable name for the station. | `Primary Mixing Unit` |

## 2. Device Registration Flow

The registration process authenticates the Console with the Ops site and establishes the webhook communication channel.

```mermaid
sequenceDiagram
    participant C as Console (MES)
    participant O as Ops (ERPNext)
    
    C->>C: Generate Instance ID & Webhook Secret
    C->>O: POST /api/method/shree_polymer_ops.sync_api.register_console
    Note over C,O: Includes Console URL & Webhook Secret
    O->>O: Create/Update "Console Registry" entry
    O-->>C: Returns Success
    C->>C: Update status to "Registered"
```

1.  **Handshake**: When you click "Register with Ops", the Console sends its `instance_id`, its own public `console_url`, and a randomly generated `webhook_secret`.
2.  **Authentication**: The request is authenticated using the API Key/Secret provided in settings.
3.  **Registry**: The Ops site saves this information in the **Console Registry** DocType. This registry is used by Ops to know where to send real-time updates.

## 3. Synchronization Mechanisms

The system uses a hybrid approach: **Master Data Sync** for structural data and **Real-time Webhooks** for updates.

### A. Master Data Sync (Pull)
- **Manual**: Triggered via "Sync Now" button.
- **Background**: Runs hourly via a scheduled job.
- **Data Covered**: Items, BOMs, Warehouses, Users, and Employees.
- **Cache**: Data is pulled from Ops via `get_console_bootstrap_data` and cached locally in `Console *` DocTypes.

### B. Real-time Sync (Push via Webhooks)
This mechanism ensures that changes on the Ops site (e.g., a new BOM or a modified Item) are reflected on the Console almost immediately.

1.  **Server Hooks**: The Ops app listens for `on_update` and `on_trash` events on master DocTypes.
2.  **Notification Queue**: Changes are enqueued to prevent slowing down ERPNext transactions.
3.  **Broadcasting**: The `notify_consoles` function iterates through all active consoles in the **Console Registry**.
4.  **Verification**: 
    - Ops sends a POST to the Console's `trigger_realtime_sync` endpoint.
    - It includes an `X-Webhook-Secret` header.
    - The Console compares this header with its locally stored secret.
5.  **Trigger**: If the secret matches, the Console enqueues a sync job to pull the specific changes or refresh its cache.

## 4. Troubleshooting Staging Issues

If you encounter errors (`401 Unauthorized`, `CSRFTokenError`):
1.  **Domain Mismatch**: Ensure `App.tsx` is configured for dynamic resolution. In production, the app uses `window.frappe.boot.sitename` (if available) or `window.location.hostname` to determine the site context, rather than hardcoded `.local` domains.
2.  **Secret Mismatch**: If you re-install the Console, you MUST re-register with Ops to update the `webhook_secret` in the registry.
3.  **API Key/Secret**: Verify that the API Key/Secret on the Ops site belongs to a user with `System Manager` or `Stock Manager` roles.
