# Staging Configuration Guide

This document outlines the configuration required to link the Shree Polymer Console, Ops, and Legacy sites in the staging environment on Frappe Cloud.

## Site Mappings
| Environment | Role | URL |
| :--- | :--- | :--- |
| **Console** | Shopfloor Interface | [https://25spp.frappe.cloud](https://25spp.frappe.cloud) |
| **Ops (ERP)** | Primary ERP / Identity Provider | [https://newspp.m.frappe.cloud](https://newspp.m.frappe.cloud) |
| **Legacy** | Legacy Bridge / DCR Target | [https://sppmaster.frappe.cloud](https://sppmaster.frappe.cloud) |

---

## 1. OAuth Setup (User Authentication)
To allow operators to "Login with Frappe" on the Console using their Ops site credentials.

### A. Register OAuth Client on Ops Site
1. Log in to [newspp.m.frappe.cloud](https://newspp.m.frappe.cloud) as Administrator.
2. Search for **OAuth Client** and create a new one:
   - **App Name:** `Shree Polymer Console (Staging)`
   - **User:** `Administrator` (or a dedicated system user)
   - **Grant Type:** `Authorization Code`
   - **Response Type:** `Code`
   - **Redirect URIs:** (Use a single space to separate them)
     `https://25spp.frappe.cloud/api/method/shree_polymer_console.shree_polymer_console.oauth_client.oauth_callback https://25spp.frappe.cloud/api/method/frappe.integrations.oauth2_logins.login_via_frappe`
   - **Skip Authorization:** Checked (Optional, for seamless login)
3. Save and copy the **Client ID** and **Client Secret**.

### B. Configure Social Login Key on Console Site
1. Log in to [25spp.frappe.cloud](https://25spp.frappe.cloud).
2. Search for **Social Login Key**.
3. Create/Edit the entry for **Frappe**:
   - **Base URL:** `https://newspp.m.frappe.cloud`
   - **Client ID:** (Paste from Step A)
   - **Client Secret:** (Paste from Step A)
   - **Enable Social Login:** Checked
   - **Allow Conflicting Names:** Checked

---

## 2. API Credential Setup (Data Sync)
To allow the Console to push transactions to Legacy and Ops sites.

### A. Legacy Site Setup
1. Log in to [sppmaster.frappe.cloud](https://sppmaster.frappe.cloud).
2. Go to **User** -> **Administrator**.
3. Ensure an **API Key** and **API Secret** are generated. 
   > [!NOTE]
   > You can only see the API Secret once when it is generated.

### B. Ops Site Setup
1. Log in to [newspp.m.frappe.cloud](https://newspp.m.frappe.cloud).
2. Go to **User** -> **Administrator**.
3. Generate/Copy the **API Key** and **API Secret**.

### C. Console Device Settings
1. Log in to [25spp.frappe.cloud](https://25spp.frappe.cloud).
2. Search for **Console Device Settings**.
3. **Legacy Bridge Configuration:**
   - **Legacy Bridge URL:** `https://sppmaster.frappe.cloud`
   - **Legacy API Key:** (From Step 2A)
   - **Legacy API Secret:** (From Step 2A)
4. **Ops App Connection:**
   - **Ops Site URL:** `https://newspp.m.frappe.cloud`
   - **API Key:** (From Step 2B)
   - **API Secret:** (From Step 2B)
6. **OAuth Integration:**
    - **OAuth Client ID:** `c3nni76fu` (From Step 1A)
7. Save the settings.

---

## 3. Verification Steps
- **Login:** Visit `https://25spp.frappe.cloud/dash` and click "Login with Frappe". You should be redirected to the Ops site for authentication.
- **Sync:** Perform a test submission (e.g., Mixing Process) and check the **Console Transaction Log** to ensure the status is `Success` and `site_url` matches the target site.

---

## 4. Deployment Prerequisites
If you are still seeing "Mismatching redirect URI" or old behavior, ensure the following:

### A. Pull Latest Code
On the Console staging server, ensure the `shree_polymer_console` app is on the latest `develop` branch.
```bash
cd apps/shree_polymer_console
git pull origin develop
```

### B. Rebuild Frontend
The dash is a React application and must be rebuilt after code changes.
```bash
cd apps/shree_polymer_console/dash
npm install
npm run build
```

### C. Restart Services
Ensure the bench is restarted to pick up the Python logic changes.
```bash
bench restart
```
