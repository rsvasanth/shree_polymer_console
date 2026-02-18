# Legacy Bridge Setup Guide

This guide describes how to connect the **Shree Polymer Console** to the **Legacy Site** (sppmaster.frappe.cloud / spp15.local).

---

## Architecture

Unlike the ERP site (newspp), the Legacy site **does NOT use OAuth**. It uses **API Key/Secret** for authentication because the communication is machine-to-machine.

```mermaid
graph LR
    Console[Console Site] -- API Key / Secret --> Bridge[Legacy Bridge App]
    Bridge -- Python SDK --> DB[(Legacy Database)]
```

---

## Step 1: Prepare the Legacy Site

> [!IMPORTANT]
> This is done on the **Legacy site** (e.g., `sppmaster.frappe.cloud`).

### 1.1 Install the app
Ensure the `shree_polymer_legacy_bridge` app is installed on the site.

```bash
bench --site <legacy-site> install-app shree_polymer_legacy_bridge
```

### 1.2 Generate API Keys for a User
1. Go to **User** list and open the user that the Console will use to push data (e.g., `Administrator`).
2. Scroll to the **API Access** section.
3. Click **Generate Keys**.
4. **Copy the API Key and API Secret immediately.** (The secret is only shown once).

---

## Step 2: Configure the Console Site

> [!IMPORTANT]
> This is done on the **Console site**.

### 2.1 Open Console Device Settings
Navigate to:
```
https://<console-site>/app/console-device-settings
```

### 2.2 Fill in the Legacy Bridge Section

| Field | Value |
|---|---|
| **Legacy Bridge URL** | `https://sppmaster.frappe.cloud` (or local IP) |
| **Legacy API Key** | *(paste from Step 1.2)* |
| **Legacy API Secret** | *(paste from Step 1.2)* |

### 2.3 Save
Click **Save**. The console is now configured to talk to the bridge.

---

## Step 3: Synchronize Configurations

Instead of manually creating DocTypes and Mappings on the legacy site, you can push them directly from the Console.

### 3.1 Manage Mappings on Console
1. Go to **Legacy Sync Mapping** list on the Console site.
2. Create mapping for your process (e.g., `MIXING_PROCESS`).
3. Define the `Legacy DocType` and `Field Mappings`.

### 3.2 Push Template to Legacy
1. Open the **Console Process Template** (e.g., `MIXING_PROCESS`).
2. Click the **Push to Legacy** button in the header.
3. This will automatically:
   - Create/Update the template metadata on the Legacy site.
   - Create/Update the **Legacy Sync Mapping** with all field rules.

---

## Step 4: Verify End-to-End Sync

### "401 Unauthorized"
**Cause**: The API Key or API Secret is incorrect.
**Fix**: Re-generate the keys on the Legacy site user and re-enter them in Console Device Settings.

### "Connection Refused" / "Timeout"
**Cause**: The Legacy site URL is unreachable from the Console server.
**Fix**: Ensure no firewalls are blocking communication and the URL is correct.

### Check Error Logs
- On the **Console site**: Check **Console Transaction Log** for detailed request/response history.
- On the **Legacy site**: Check **Legacy Bridge Log** to see if the payload reached the bridge and if transformation failed.
