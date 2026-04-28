> [!IMPORTANT]
> This guide applies **ONLY** to the connection between the Console and the **ERP Site (newspp)**.
> For the **Legacy Bridge** (sppmaster), please refer to [LEGACY_BRIDGE_SETUP.md](./LEGACY_BRIDGE_SETUP.md) which uses API Keys.

---

## Architecture Overview

```mermaid
sequenceDiagram
    participant U as Operator
    participant C as Console Site<br/>(25spp.frappe.cloud)
    participant E as ERP Site<br/>(newspp.m.frappe.cloud)

    Note over U,E: --- Flow 1: Social Login (Authentication) ---
    U->>C: Click "Login with Frappe"
    C->>E: Redirect → /api/method/frappe.integrations.oauth2.authorize
    E->>U: Show ERP login page
    U->>E: Enter credentials
    E->>C: Redirect → oauth2_logins.login_via_frappe (with auth code)
    C->>C: Create session, redirect to /dash

    Note over U,E: --- Flow 2: Token Acquisition (Post-Login) ---
    U->>C: Click "Connect to ERP" in /dash
    C->>E: Redirect → /api/method/frappe.integrations.oauth2.authorize
    E->>C: Redirect → oauth_client.oauth_callback (with auth code)
    C->>E: Exchange code for access_token + refresh_token
    C->>C: Store tokens in Console User Token
    C->>E: API calls with Bearer token (operator identity)
```

There are **two separate flows** that use the same OAuth Client:

| Flow | Purpose | Redirect URI |
|---|---|---|
| **Social Login** | Log the user into the Console site | `.../frappe.integrations.oauth2_logins.login_via_frappe` |
| **Token Acquisition** | Get a Bearer token for ERP API calls | `.../oauth_client.oauth_callback` |

---

## Step 1: Create OAuth Client on ERP Site

> [!IMPORTANT]
> This is done on the **ERP site** (e.g. `newspp.m.frappe.cloud`), NOT on the Console site.

### 1.1 Navigate to OAuth Client

```
https://<erp-site>/app/oauth-client/new
```

### 1.2 Fill in the fields

| Field | Value | Notes |
|---|---|---|
| **App Name** | `Shree Polymer Console` | Display name shown during authorization |
| **Skip Authorization** | ✅ Checked | Skips the "Authorize this app?" page (trusted internal app) |
| **Scopes** | `all`, `openid` | Required for API access + identity |
| **Default Redirect URI** | `https://<console-site>/api/method/frappe.integrations.oauth2_logins.login_via_frappe` | Primary redirect for Social Login |
| **Grant Type** | `Authorization Code` | Standard secure flow |
| **Response Type** | `Code` | Standard for Authorization Code flow |

### 1.3 Add Redirect URIs

In the **Redirect URIs** child table, add **both** URIs:

| # | Redirect URI |
|---|---|
| 1 | `https://<console-site>/api/method/frappe.integrations.oauth2_logins.login_via_frappe` |
| 2 | `https://<console-site>/api/method/shree_polymer_console.shree_polymer_console.oauth_client.oauth_callback` |

> [!CAUTION]
> Both URIs must be added. If either is missing:
> - Missing URI 1 → Desk "Login with Frappe" fails with "Mismatching redirect URI"
> - Missing URI 2 → React /dash ERP token connection fails

### 1.4 Save and note the credentials

After saving, you'll get:
- **Client ID** — a long alphanumeric string
- **Client Secret** — shown once, copy immediately

### Example (Staging)

```
ERP Site:     newspp.m.frappe.cloud
Console Site: 25spp.frappe.cloud

Redirect URI 1: https://25spp.frappe.cloud/api/method/frappe.integrations.oauth2_logins.login_via_frappe
Redirect URI 2: https://25spp.frappe.cloud/api/method/shree_polymer_console.shree_polymer_console.oauth_client.oauth_callback
```

---

## Step 2: Create Social Login Key on Console Site

> [!IMPORTANT]
> This is done on the **Console site** (e.g. `25spp.frappe.cloud`), NOT on the ERP site.

### 2.1 Navigate to Social Login Key

```
https://<console-site>/app/social-login-key/new
```

### 2.2 Fill in the fields

| Field | Value |
|---|---|
| **Social Login Provider** | `Custom` |
| **Provider Name** | `frappe` |
| **Enable Social Login** | ✅ Checked |
| **Client ID** | *(paste from Step 1.4)* |
| **Client Secret** | *(paste from Step 1.4)* |
| **Base URL** | `https://<erp-site>` (e.g. `https://newspp.m.frappe.cloud`) |
| **Authorize URL** | `/api/method/frappe.integrations.oauth2.authorize` |
| **Access Token URL** | `/api/method/frappe.integrations.oauth2.get_token` |
| **Redirect URL** | `/api/method/frappe.integrations.oauth2_logins.custom_login` |
| **API Endpoint** | `/api/method/frappe.integrations.oauth2.openid_profile` |
| **User ID Property** | `email` |
| **Auth URL Data** | See below |

### 2.3 Auth URL Data (JSON)

Paste this into the **Auth URL Data** field:

```json
{
    "response_type": "code",
    "scope": "all openid"
}
```

### 2.4 User Info Fields Mapping

In the **User ID Mapping** section:

| Key | Value |
|---|---|
| `email` | `email` |
| `first_name` | `given_name` |
| `last_name` | `family_name` |

### 2.5 Save

After saving, the "Login with Frappe" button will appear on the Console site's `/login` page.

---

## Step 3: Configure Console Device Settings

> [!IMPORTANT]
> This is done on the **Console site**. Navigate to:
> ```
> https://<console-site>/app/console-device-settings
> ```

### 3.1 Fill in the OAuth section

| Field | Value |
|---|---|
| **Ops Site URL** | `https://<erp-site>` (e.g. `https://newspp.m.frappe.cloud`) |
| **OAuth Client ID** | *(same Client ID from Step 1.4)* |
| **OAuth Client Secret** | *(same Client Secret from Step 1.4)* |
| **OAuth Redirect URI** | *(auto-generated, read-only)* |
| **OAuth Status** | Will change to `Configured` after first successful login |

### 3.2 Save

---

## Step 4: Verify Setup

### 4.1 Test Desk Social Login

1. Open the Console site login page: `https://<console-site>/login`
2. Click **"Login with Frappe"**
3. You should be redirected to the ERP login page
4. Enter your ERP credentials
5. You should be redirected back and logged into the Console desk

> [!TIP]
> If you see "Mismatching redirect URI", check that **Redirect URI 1** is registered on the ERP OAuth Client (Step 1.3).

### 4.2 Test React Dashboard Login

1. Open the Console React app: `https://<console-site>/dash`
2. Click **"Login with Frappe"**
3. Same flow as above — you should land on `/dash` after authentication

### 4.3 Test ERP Token Acquisition

1. After logging into `/dash`, use the **"Connect to ERP"** button (if available)
2. This triggers the token acquisition flow (Redirect URI 2)
3. Check `Console User Token` list: `https://<console-site>/app/console-user-token`
4. Verify a token exists with status **Active**

---

## Troubleshooting

### "Mismatching redirect URI" (400 error)

**Cause**: The `redirect_uri` sent in the OAuth request doesn't match any URI registered on the ERP's OAuth Client.

**Fix**: On the ERP site → OAuth Client → Redirect URIs table, ensure both URIs from Step 1.3 are listed. The URIs must match **exactly** (including `https://`, trailing slashes, etc.).

---

### "Login with Frappe" button not visible

**Cause**: Social Login Key not configured or not enabled.

**Fix**:
1. Go to `https://<console-site>/app/social-login-key`
2. Verify a key with Provider Name `frappe` exists
3. Ensure **Enable Social Login** is checked
4. Run `bench --site <console-site> clear-cache`

---

### User logged in but not redirected to /dash

**Cause**: The `redirect_to` parameter isn't being passed.

**Fix**: The React login form should redirect via:
```
/api/method/frappe.integrations.oauth2_logins.login_via_frappe?redirect_to=/dash
```

---

### "Invalid Client" error

**Cause**: Client ID doesn't match between Console Device Settings / Social Login Key and the ERP OAuth Client.

**Fix**: Triple-check the Client ID is identical on:
1. ERP site → OAuth Client → Client ID
2. Console site → Social Login Key → Client ID
3. Console site → Console Device Settings → OAuth Client ID

---

### Token exchange fails silently

**Cause**: Client Secret mismatch, or ERP site is unreachable from Console site.

**Fix**:
1. Verify Client Secret matches on both sides
2. Test connectivity: `curl https://<erp-site>/api/method/frappe.ping` from the Console server
3. Check Error Logs: `https://<console-site>/app/error-log`

---

## Security Notes

| Feature | Implementation |
|---|---|
| **CSRF Protection** | Random `state` token generated via `secrets.token_urlsafe(32)`, cached for 10 minutes |
| **Token Storage** | Access/refresh tokens encrypted via Frappe's Password field |
| **Domain Allowlist** | Configurable `ALLOWED_EMAIL_DOMAINS` in `oauth_client.py` (default: `None` = allow all) |
| **Auto Refresh** | Tokens auto-refresh 5 minutes before expiry |
| **Fallback Auth** | If no OAuth token, falls back to device API key for machine-to-machine calls |

---

## Quick Reference: All URLs

| What | URL Pattern |
|---|---|
| **ERP OAuth Client** | `https://<erp-site>/app/oauth-client` |
| **Console Social Login Key** | `https://<console-site>/app/social-login-key` |
| **Console Device Settings** | `https://<console-site>/app/console-device-settings` |
| **Console User Tokens** | `https://<console-site>/app/console-user-token` |
| **Console Error Logs** | `https://<console-site>/app/error-log` |
| **ERP Error Logs** | `https://<erp-site>/app/error-log` |
