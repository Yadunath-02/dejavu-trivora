"""Google OAuth 2.0 Authorization Code + PKCE helper shared across Google Workspace connectors."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Optional
from urllib.parse import urlencode

import httpx

from backend.config import get_settings
from backend.integrations.base import ConnectorError
from backend.security.crypto import redact_sensitive
from backend.services.normalization_service import http_request_with_retry

GOOGLE_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token"
GOOGLE_USERINFO_ENDPOINT = "https://openidconnect.googleapis.com/v1/userinfo"
GOOGLE_REVOKE_ENDPOINT = "https://oauth2.googleapis.com/revoke"

GOOGLE_PROVIDER_SCOPES: dict[str, tuple[str, ...]] = {
    "gmail": (
        "https://www.googleapis.com/auth/gmail.readonly",
        "openid",
        "https://www.googleapis.com/auth/userinfo.email",
    ),
    "google_drive": (
        "https://www.googleapis.com/auth/drive.readonly",
        "openid",
        "https://www.googleapis.com/auth/userinfo.email",
    ),
    "google_meet": (
        "https://www.googleapis.com/auth/meetings.space.readonly",
        "https://www.googleapis.com/auth/drive.readonly",
        "openid",
        "https://www.googleapis.com/auth/userinfo.email",
    ),
    "google_calendar": (
        "https://www.googleapis.com/auth/calendar.readonly",
        "openid",
        "https://www.googleapis.com/auth/userinfo.email",
    ),
}


def get_google_missing_requirements() -> list[str]:
    """Return missing env requirements for Google OAuth / encrypted token persistence."""
    settings = get_settings()
    missing: list[str] = []
    if not settings.GOOGLE_OAUTH_CLIENT_ID:
        missing.append("GOOGLE_OAUTH_CLIENT_ID")
    if not settings.GOOGLE_OAUTH_CLIENT_SECRET:
        missing.append("GOOGLE_OAUTH_CLIENT_SECRET")
    if not settings.GOOGLE_OAUTH_REDIRECT_URI:
        missing.append("GOOGLE_OAUTH_REDIRECT_URI")
    if not settings.token_encryption_configured:
        missing.append("INTEGRATION_TOKEN_ENCRYPTION_KEY")
    return missing


def build_google_authorization_url(
    *,
    provider: str,
    state: str,
    code_challenge: str,
    extra_scopes: Optional[list[str]] = None,
) -> str:
    """Construct a Google OAuth 2.0 URL with PKCE S256 and incremental scopes."""
    settings = get_settings()
    if not settings.google_oauth_configured:
        raise ConnectorError(
            "Google OAuth client credentials (GOOGLE_OAUTH_CLIENT_ID / GOOGLE_OAUTH_CLIENT_SECRET) are not configured.",
            status_code=400,
            code="google_oauth_unconfigured",
        )

    scopes = list(GOOGLE_PROVIDER_SCOPES.get(provider, ()))
    if extra_scopes:
        for sc in extra_scopes:
            if sc and sc not in scopes:
                scopes.append(sc)

    params = {
        "client_id": settings.GOOGLE_OAUTH_CLIENT_ID,
        "redirect_uri": settings.GOOGLE_OAUTH_REDIRECT_URI,
        "response_type": "code",
        "scope": " ".join(scopes),
        "state": state,
        "code_challenge": code_challenge,
        "code_challenge_method": "S256",
        "access_type": "offline",
        "include_granted_scopes": "true",
        "prompt": "consent select_account",
    }
    return f"{GOOGLE_AUTH_ENDPOINT}?{urlencode(params)}"


def exchange_google_code(
    *,
    code: str,
    code_verifier: Optional[str] = None,
    redirect_uri: Optional[str] = None,
) -> dict[str, Any]:
    """Exchange Google authorization code for access/refresh tokens + OpenID user profile."""
    settings = get_settings()
    if not settings.google_oauth_configured:
        raise ConnectorError("Google OAuth is not configured.", status_code=400, code="google_oauth_unconfigured")

    form = {
        "code": code,
        "client_id": settings.GOOGLE_OAUTH_CLIENT_ID,
        "client_secret": settings.GOOGLE_OAUTH_CLIENT_SECRET,
        "redirect_uri": redirect_uri or settings.GOOGLE_OAUTH_REDIRECT_URI,
        "grant_type": "authorization_code",
    }
    if code_verifier:
        form["code_verifier"] = code_verifier

    resp = http_request_with_retry(lambda: httpx.post(GOOGLE_TOKEN_ENDPOINT, data=form, timeout=15.0))
    if resp.status_code != 200:
        raise ConnectorError(
            f"Google OAuth token exchange failed ({resp.status_code}): {redact_sensitive(resp.text[:250])}",
            status_code=400,
            code="google_token_exchange_failed",
        )
    data = resp.json()
    access_token = data.get("access_token")
    if not access_token:
        raise ConnectorError("Google OAuth response did not include an access_token.", status_code=400)

    expires_in = int(data.get("expires_in", 3600))
    expires_at = (datetime.now(timezone.utc) + timedelta(seconds=max(expires_in - 60, 60))).isoformat()
    granted_scopes = [s for s in str(data.get("scope") or "").split() if s]

    profile = _fetch_google_userinfo(access_token)
    return {
        "access_token": access_token,
        "refresh_token": data.get("refresh_token"),
        "token_type": data.get("token_type", "Bearer"),
        "expires_at": expires_at,
        "scopes": granted_scopes,
        "account_label": profile.get("email") or profile.get("name"),
        "external_account_id": profile.get("sub") or profile.get("email"),
    }


def refresh_google_access_token(*, refresh_token: str) -> dict[str, Any]:
    """Refresh a Google Workspace access token cleanly using a stored refresh_token."""
    settings = get_settings()
    if not settings.google_oauth_configured:
        raise ConnectorError("Google OAuth is not configured.", status_code=400, code="google_oauth_unconfigured")
    if not refresh_token:
        raise ConnectorError("No Google refresh token is available; reconnect the account.", status_code=401, code="refresh_token_missing")

    form = {
        "client_id": settings.GOOGLE_OAUTH_CLIENT_ID,
        "client_secret": settings.GOOGLE_OAUTH_CLIENT_SECRET,
        "refresh_token": refresh_token,
        "grant_type": "refresh_token",
    }
    resp = http_request_with_retry(lambda: httpx.post(GOOGLE_TOKEN_ENDPOINT, data=form, timeout=15.0))
    if resp.status_code != 200:
        raise ConnectorError(
            f"Google token refresh failed ({resp.status_code}): reconnect Google account.",
            status_code=401,
            code="google_token_refresh_failed",
        )
    data = resp.json()
    expires_in = int(data.get("expires_in", 3600))
    expires_at = (datetime.now(timezone.utc) + timedelta(seconds=max(expires_in - 60, 60))).isoformat()
    return {
        "access_token": data["access_token"],
        "refresh_token": data.get("refresh_token") or refresh_token,
        "token_type": data.get("token_type", "Bearer"),
        "expires_at": expires_at,
        "scopes": [s for s in str(data.get("scope") or "").split() if s],
    }


def revoke_google_token(*, token: str) -> bool:
    """Revoke a Google access or refresh token on disconnect."""
    if not token:
        return False
    try:
        resp = httpx.post(GOOGLE_REVOKE_ENDPOINT, params={"token": token}, timeout=8.0)
        return resp.status_code in {200, 400}
    except Exception:
        return False


def _fetch_google_userinfo(access_token: str) -> dict[str, Any]:
    """Fetch OpenID profile email/sub for connected Google account identification."""
    try:
        resp = httpx.get(
            GOOGLE_USERINFO_ENDPOINT,
            headers={"Authorization": f"Bearer {access_token}"},
            timeout=8.0,
        )
        if resp.status_code == 200:
            return resp.json()
    except Exception:
        pass
    return {}
