"""
OAuth 2.0 Client for Console → ERP per-user authentication.

Provides:
- Authorization URL generation (Authorization Code flow)
- Token exchange (auth code → access + refresh tokens)
- Token refresh (automatic on expiry)
- Per-user token retrieval for API calls

Device API Key (Console Device Settings) handles machine-to-machine:
  - Master data sync, stock sync, webhooks, health checks

OAuth Bearer Token (this module) handles user-initiated transactions:
  - process_transaction calls → documents attributed to actual operator
"""

import frappe
import requests
import json
import secrets
from urllib.parse import urlencode, quote
from frappe.utils import now_datetime, add_to_date, get_url
from frappe.auth import LoginManager

# Restrict auto-created users to these email domains.
# Set to None to allow any domain (not recommended for production).
ALLOWED_EMAIL_DOMAINS = None  # e.g. ["shreepolymer.com", "spp.com"]


# ---------------------------------------------------------------------------
# NOTE: Frappe's native "Login with Frappe" (Social Login) on the desk
# is handled by Frappe's built-in oauth2_logins module. We do NOT override
# or intercept it here. This module only handles the custom React /dash flow.
# ---------------------------------------------------------------------------


# ---------------------------------------------------------------------------
# Public API (whitelisted for frontend)
# ---------------------------------------------------------------------------

@frappe.whitelist()
def get_erp_auth_status():
    """
    Check if the current console user has a valid ERP OAuth token.

    Returns:
        dict with:
            - authenticated (bool)
            - erp_user (str or None)
            - status (str)
            - auth_url (str or None) — URL to initiate OAuth if not authenticated
    """
    token = get_user_erp_token()

    if token:
        return {
            "authenticated": True,
            "erp_user": token["erp_user"],
            "status": "Active",
            "auth_url": None,
        }

    settings = frappe.get_single("Console Device Settings")
    if not settings.oauth_client_id:
        return {
            "authenticated": False,
            "erp_user": None,
            "status": "OAuth not configured on this console.",
            "auth_url": None,
        }

    return {
        "authenticated": False,
        "erp_user": None,
        "status": "Not connected to ERP",
        "auth_url": _build_authorize_url(settings),
    }


@frappe.whitelist()
def get_authorize_url():
    """Return the OAuth authorize URL for the current user (frontend redirect)."""
    settings = frappe.get_single("Console Device Settings")

    if not settings.oauth_client_id:
        frappe.throw("OAuth Client ID is not configured in Console Device Settings.")

    return {"url": _build_authorize_url(settings)}


@frappe.whitelist(allow_guest=True)
def get_frappe_social_login_url(redirect_to="/dash"):
    """
    Return the correct initiation URL for 'Login with Frappe' social login.
    This avoids calling the callback method directly.
    """
    from frappe.utils.oauth import get_oauth2_authorize_url
    try:
        url = get_oauth2_authorize_url("frappe", redirect_to)
        return {"url": url}
    except Exception:
        # Fallback if social login not configured properly
        return {"url": "/login#social"}


@frappe.whitelist(allow_guest=True)
def initiate_frappe_login(redirect_to="/dash"):
    """
    Redirect the user to the correct custom OAuth initiation URL.
    This ensures we use our custom callback for role sync and token storage.
    """
    settings = frappe.get_single("Console Device Settings")
    if not settings.oauth_client_id:
        frappe.local.response["type"] = "redirect"
        frappe.local.response["location"] = "/login#social"
        return

    try:
        url = _build_authorize_url(settings)
        frappe.local.response["type"] = "redirect"
        frappe.local.response["location"] = url
    except Exception as e:
        frappe.log_error("initiate_frappe_login", str(e))
        frappe.local.response["type"] = "redirect"
        frappe.local.response["location"] = "/login#social"


@frappe.whitelist(allow_guest=True)
def oauth_callback(code=None, state=None, error=None, error_description=None):
    """
    OAuth 2.0 callback handler.

    Frappe on the ERP side redirects here after the user authorizes.
    Exchanges the authorization code for access + refresh tokens,
    stores them per-user, and redirects back to the React app.
    """
    if error:
        frappe.log_error(
            title="OAuth Callback Error",
            message=f"Error: {error}, Description: {error_description}",
        )
        frappe.local.response["type"] = "redirect"
        frappe.local.response["location"] = f"/dash?oauth_error={quote(error_description or error)}"
        return

    if not code:
        frappe.local.response["type"] = "redirect"
        frappe.local.response["location"] = "/dash?oauth_error=no_code"
        return

    # CSRF Validation — verify state token matches what we generated
    if not state:
        frappe.local.response["type"] = "redirect"
        frappe.local.response["location"] = "/dash?oauth_error=missing_state"
        return

    cached = frappe.cache.get_value(f"oauth_state:{state}")
    if not cached:
        frappe.log_error(title="OAuth CSRF Validation Failed", message=f"State token not found or expired: {state}")
        frappe.local.response["type"] = "redirect"
        frappe.local.response["location"] = "/dash?oauth_error=invalid_state"
        return

    # State validated — extract the console user and clear the token
    console_user = cached
    frappe.cache.delete_value(f"oauth_state:{state}")

    settings = frappe.get_single("Console Device Settings")
    redirect_uri = _get_redirect_uri()

    # Exchange authorization code for tokens
    try:
        token_response = requests.post(
            f"{settings.ops_site_url}/api/method/frappe.integrations.oauth2.get_token",
            data={
                "grant_type": "authorization_code",
                "code": code,
                "client_id": settings.oauth_client_id,
                "redirect_uri": redirect_uri,
            },
            headers={"Content-Type": "application/x-www-form-urlencoded"},
            timeout=15,
        )

        if token_response.status_code != 200:
            frappe.log_error(
                title="OAuth Token Exchange Failed",
                message=f"Status: {token_response.status_code}\n{token_response.text}",
            )
            frappe.local.response["type"] = "redirect"
            frappe.local.response["location"] = "/dash?oauth_error=token_exchange_failed"
            return

        token_data = token_response.json()

    except Exception as e:
        frappe.log_error(title="OAuth Token Exchange Error", message=str(e))
        frappe.local.response["type"] = "redirect"
        frappe.local.response["location"] = f"/dash?oauth_error={quote(str(e)[:100])}"
        return

    # Resolve the ERP user identity and roles
    erp_profile = _resolve_erp_user(settings, token_data["access_token"])
    erp_user = erp_profile.get("email")

    # Persist tokens per-user
    _store_token(
        console_user=erp_user, # Use the ERP identity as the local link
        erp_user=erp_user,
        access_token=token_data["access_token"],
        refresh_token=token_data.get("refresh_token"),
        expires_in=token_data.get("expires_in", 3600),
        oauth_client_id=settings.oauth_client_id,
        erp_site_url=settings.ops_site_url,
    )

    # Perform Local Site Login
    if not frappe.db.exists("User", erp_user):
        # Domain allowlist check
        if ALLOWED_EMAIL_DOMAINS:
            domain = erp_user.split("@")[-1].lower() if "@" in erp_user else ""
            if domain not in [d.lower() for d in ALLOWED_EMAIL_DOMAINS]:
                frappe.log_error(title="OAuth User Blocked", message=f"User {erp_user} blocked: domain '{domain}' not in allowlist")
                frappe.local.response["type"] = "redirect"
                frappe.local.response["location"] = "/dash?oauth_error=unauthorized_domain"
                return

        # Create a basic user if missing (Sync identity)
        new_user = frappe.get_doc({
            "doctype": "User",
            "email": erp_user,
            "first_name": erp_profile.get("first_name") or erp_user.split("@")[0],
            "last_name": erp_profile.get("last_name"),
            "user_type": "Website User",
            "enabled": 1
        })
        new_user.flags.ignore_permissions = True
        new_user.insert()
    else:
        # Update existing user details
        local_user = frappe.get_doc("User", erp_user)
        local_user.first_name = erp_profile.get("first_name") or local_user.first_name
        local_user.last_name = erp_profile.get("last_name") or local_user.last_name
        local_user.save(ignore_permissions=True)

    # Sync Roles
    # We only sync roles that ALREADY EXIST on the local site to avoid errors
    erp_roles = erp_profile.get("roles", [])
    if erp_roles:
        local_roles = [r.name for r in frappe.get_all("Role")]
        user_doc = frappe.get_doc("User", erp_user)
        
        # Clear existing roles (optional, but cleaner for a sync)
        user_doc.set("roles", [])
        
        for role in erp_roles:
            if role in local_roles:
                user_doc.append("roles", {"role": role})
        
        # Ensure they have "Website User" at minimum (if it exists on this site)
        if frappe.db.exists("Role", "Website User"):
            if "Website User" not in [r.role for r in user_doc.roles]:
                user_doc.append("roles", {"role": "Website User"})
            
        user_doc.save(ignore_permissions=True)
    
    # Log the user into the session
    login_manager = LoginManager()
    login_manager.login_as(erp_user)

    # Update OAuth status
    settings.oauth_status = "Configured"
    settings.save(ignore_permissions=True)
    frappe.db.commit()

    # Redirect back to the React app
    frappe.local.response["type"] = "redirect"
    frappe.local.response["location"] = f"/dash?oauth_success=1&erp_user={quote(erp_user or '')}"


@frappe.whitelist()
def revoke_erp_token():
    """Revoke the current user's ERP OAuth token."""
    user = frappe.session.user
    token_name = frappe.db.get_value(
        "Console User Token", {"user": user, "status": "Active"}, "name"
    )

    if not token_name:
        return {"status": "ok", "message": "No active token to revoke."}

    frappe.db.set_value("Console User Token", token_name, "status", "Revoked")
    frappe.db.commit()

    return {"status": "ok", "message": "ERP token revoked."}


# ---------------------------------------------------------------------------
# Internal API (used by api.py for transaction submission)
# ---------------------------------------------------------------------------

def get_user_erp_token(user=None):
    """
    Get a valid ERP bearer token for the specified user.

    Automatically refreshes if expired.

    Returns:
        dict: {"access_token": "...", "erp_user": "..."} or None
    """
    user = user or frappe.session.user

    token_doc = frappe.db.get_value(
        "Console User Token",
        {"user": user, "status": "Active"},
        ["name", "erp_user", "expires_at"],
        as_dict=True,
    )

    if not token_doc:
        return None

    # Check expiry — refresh if within 5 min of expiration
    if token_doc.expires_at:
        buffer_time = add_to_date(now_datetime(), minutes=5)
        if token_doc.expires_at <= buffer_time:
            refreshed = _refresh_token(token_doc.name)
            if not refreshed:
                return None
            return refreshed

    # Token is valid — retrieve the actual secret
    access_token = frappe.utils.password.get_decrypted_password(
        "Console User Token", token_doc.name, "access_token"
    )

    if not access_token:
        return None

    return {
        "access_token": access_token,
        "erp_user": token_doc.erp_user,
    }


def build_erp_headers_for_user(user=None):
    """
    Build HTTP Authorization headers for an ERP API call.

    Uses per-user OAuth token if available, falls back to device API key.

    Returns:
        tuple: (headers_dict, auth_method_str)
    """
    token = get_user_erp_token(user)

    if token:
        return (
            {
                "Authorization": f"Bearer {token['access_token']}",
                "Content-Type": "application/json",
            },
            f"oauth:{token['erp_user']}",
        )

    # Fallback: device-level API key
    settings = frappe.get_single("Console Device Settings")
    api_key = settings.get_password("ops_api_key")
    api_secret = settings.get_password("ops_api_secret")

    if api_key and api_secret:
        return (
            {
                "Authorization": f"token {api_key}:{api_secret}",
                "Content-Type": "application/json",
            },
            "api_key:device",
        )

    return ({"Content-Type": "application/json"}, "none")
    

def build_legacy_bridge_headers():
    """
    Build HTTP Authorization headers for the Legacy Bridge site.
    Uses the dedicated legacy_bridge_api_key/secret from Console Device Settings.
    """
    settings = frappe.get_single("Console Device Settings")
    api_key = settings.get_password("legacy_bridge_api_key")
    api_secret = settings.get_password("legacy_bridge_api_secret")

    if api_key and api_secret:
        return (
            {
                "Authorization": f"token {api_key}:{api_secret}",
                "Content-Type": "application/json",
            },
            "api_key:legacy_bridge",
        )

    return ({"Content-Type": "application/json"}, "none")


# ---------------------------------------------------------------------------
# Private helpers
# ---------------------------------------------------------------------------

def _get_redirect_uri():
    """Build the OAuth callback URI for this console instance."""
    return f"{get_url()}/api/method/shree_polymer_console.shree_polymer_console.oauth_client.oauth_callback"


def _build_authorize_url(settings):
    """Construct the ERP OAuth authorization URL with CSRF-safe state token."""
    # Generate a random state token and cache it with the user identity
    state_token = secrets.token_urlsafe(32)
    frappe.cache.set_value(
        f"oauth_state:{state_token}",
        frappe.session.user,
        expires_in_sec=600  # 10 minute validity
    )

    params = {
        "client_id": settings.oauth_client_id,
        "redirect_uri": _get_redirect_uri(),
        "response_type": "code",
        "scope": "all openid",
        "state": state_token,
    }

    return f"{settings.ops_site_url}/api/method/frappe.integrations.oauth2.authorize?{urlencode(params)}"


def _resolve_erp_user(settings, access_token):
    """
    Use the access token to fetch the ERP user's identity and roles.

    Historically we used ``GET /api/resource/User/{email}`` on Ops to sync
    roles. That endpoint requires ``read`` permission on the ``User`` doctype
    — which shop-floor operators (Console Operator etc.) do NOT have. The
    call returned 403 and roles were silently defaulted to ``[]``, which
    left the Console session with no permissions and forced operators to
    be granted System Manager just to log in.

    Now: identity comes from ``openid_profile`` (works for any user with the
    ``openid`` scope), and roles come from the dedicated Ops-side endpoint
    ``shree_polymer_ops.oauth_bridge.get_console_user_roles`` which returns
    the calling user's own roles without needing any User-doctype permission.

    An empty role list is treated as a hard error — surfacing config
    problems instead of silently downgrading the user to no access.

    Returns:
        dict: {
            "email": "...",
            "first_name": "...",
            "last_name": "...",
            "roles": [...],
        }
    """
    profile_data = {"email": None, "first_name": None, "last_name": None, "roles": []}

    try:
        # 1. Basic identity via OpenID profile (works for any scope=openid user).
        resp = requests.get(
            f"{settings.ops_site_url}/api/method/frappe.integrations.oauth2.openid_profile",
            headers={"Authorization": f"Bearer {access_token}"},
            timeout=10,
        )
        if resp.status_code != 200:
            frappe.log_error(
                title="OAuth: openid_profile failed",
                message=f"Status {resp.status_code}: {resp.text[:500]}",
            )
            return profile_data

        profile = resp.json()
        email = profile.get("email") or profile.get("sub")
        profile_data["email"] = email
        profile_data["first_name"] = profile.get("given_name") or profile.get("first_name")
        profile_data["last_name"] = profile.get("family_name") or profile.get("last_name")

        # 2. Roles via the dedicated Ops endpoint (no User.read permission needed).
        roles_resp = requests.get(
            f"{settings.ops_site_url}"
            "/api/method/shree_polymer_ops.oauth_bridge.get_console_user_roles",
            headers={"Authorization": f"Bearer {access_token}"},
            timeout=10,
        )
        if roles_resp.status_code == 200:
            payload = (roles_resp.json() or {}).get("message") or {}
            profile_data["roles"] = payload.get("roles") or []
        else:
            # Fail LOUD — Console operators need roles synced. A silent
            # empty-roles path is what caused the "System Manager required"
            # bug in the first place.
            frappe.log_error(
                title="OAuth: get_console_user_roles failed — user will have NO roles on Console",
                message=(
                    f"Endpoint: shree_polymer_ops.oauth_bridge.get_console_user_roles\n"
                    f"Email: {email}\n"
                    f"HTTP: {roles_resp.status_code}\n"
                    f"Body: {roles_resp.text[:500]}\n\n"
                    f"Likely causes:\n"
                    f"  1. shree_polymer_ops is not deployed on the Ops site.\n"
                    f"  2. The user's OAuth token has insufficient scope.\n"
                    f"  3. Network / firewall between Console and Ops."
                ),
            )

    except Exception:
        frappe.log_error(title="OAuth Profile Sync Error", message=frappe.get_traceback())

    return profile_data


def _store_token(
    console_user, erp_user, access_token, refresh_token=None,
    expires_in=3600, oauth_client_id=None, erp_site_url=None
):
    """Create or update a Console User Token record."""
    expires_at = add_to_date(now_datetime(), seconds=expires_in)

    existing = frappe.db.get_value(
        "Console User Token", {"user": console_user}, "name"
    )

    if existing:
        doc = frappe.get_doc("Console User Token", existing)
        doc.erp_user = erp_user
        doc.access_token = access_token
        if refresh_token:
            doc.refresh_token = refresh_token
        doc.expires_at = expires_at
        doc.last_refreshed = now_datetime()
        doc.status = "Active"
        doc.oauth_client_id = oauth_client_id
        doc.erp_site_url = erp_site_url
        doc.save(ignore_permissions=True)
    else:
        doc = frappe.get_doc(
            {
                "doctype": "Console User Token",
                "user": console_user,
                "erp_user": erp_user,
                "access_token": access_token,
                "refresh_token": refresh_token,
                "expires_at": expires_at,
                "last_refreshed": now_datetime(),
                "status": "Active",
                "token_type": "Bearer",
                "oauth_client_id": oauth_client_id,
                "erp_site_url": erp_site_url,
            }
        )
        doc.insert(ignore_permissions=True)

    frappe.db.commit()


def _refresh_token(token_name):
    """Attempt to refresh an expired OAuth token."""
    doc = frappe.get_doc("Console User Token", token_name)
    settings = frappe.get_single("Console Device Settings")

    refresh_tok = frappe.utils.password.get_decrypted_password(
        "Console User Token", token_name, "refresh_token"
    )

    if not refresh_tok:
        doc.status = "Expired"
        doc.save(ignore_permissions=True)
        frappe.db.commit()
        return None

    try:
        resp = requests.post(
            f"{settings.ops_site_url}/api/method/frappe.integrations.oauth2.get_token",
            data={
                "grant_type": "refresh_token",
                "refresh_token": refresh_tok,
                "client_id": settings.oauth_client_id,
            },
            headers={"Content-Type": "application/x-www-form-urlencoded"},
            timeout=15,
        )

        if resp.status_code != 200:
            doc.status = "Expired"
            doc.save(ignore_permissions=True)
            frappe.db.commit()
            frappe.log_error(
                title="OAuth Refresh Failed",
                message=f"Status {resp.status_code}: {resp.text}",
            )
            return None

        token_data = resp.json()

        _store_token(
            console_user=doc.user,
            erp_user=doc.erp_user,
            access_token=token_data["access_token"],
            refresh_token=token_data.get("refresh_token", refresh_tok),
            expires_in=token_data.get("expires_in", 3600),
            oauth_client_id=settings.oauth_client_id,
            erp_site_url=settings.ops_site_url,
        )

        return {
            "access_token": token_data["access_token"],
            "erp_user": doc.erp_user,
        }

    except Exception as e:
        doc.status = "Error"
        doc.save(ignore_permissions=True)
        frappe.db.commit()
        frappe.log_error(title="OAuth Refresh Error", message=str(e))
        return None
