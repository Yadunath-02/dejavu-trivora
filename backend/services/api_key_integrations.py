"""Persistent Connected Apps storage (Supabase app_integrations + graceful fallback) & Gmail sync."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import asyncio
import json
from pathlib import Path
import secrets
from typing import Any, Optional
from urllib.parse import urlencode

from fastapi import HTTPException
import httpx

from backend.config import get_settings
from backend.db import get_supabase_client
from backend.ingest import ingest_raw_text
from backend.integration_store import (
    load_all_integration_states,
    load_integration_state,
    save_integration_state,
)
from backend.integrations.google.gmail import (
    GMAIL_API_BASE,
    extract_body_from_mime_payload,
    parse_headers_map,
)
from backend.integrations.google.oauth import (
    exchange_google_code,
    refresh_google_access_token,
)
from backend.integrations.registry import get_connector, list_connectors
from backend.security.auth import get_signing_secret
from backend.security.crypto import (
    CryptoConfigurationError,
    decrypt_secret,
    encrypt_secret,
    sign_payload,
    verify_signed_payload,
)
from backend.services.normalization_service import (
    http_request_with_retry,
    infer_project_from_text,
    normalize_whitespace,
)
from backend.services.relationship_service import discover_cross_source_links_for_card

_LOCAL_STORE_PATH = Path(__file__).resolve().parent.parent.parent / ".dejavu_integrations.json"
DEFAULT_OWNER_ID = "default-owner"
_SYNCING_PROVIDERS: set[str] = set()
_PROVIDER_LOCKS: dict[str, asyncio.Lock] = {}


def get_provider_lock(provider: str) -> asyncio.Lock:
    """Return a per-provider asyncio.Lock so overlapping background syncs never collide."""
    lock = _PROVIDER_LOCKS.get(provider)
    if lock is None:
        lock = asyncio.Lock()
        _PROVIDER_LOCKS[provider] = lock
    return lock


def is_provider_syncing(provider: str) -> bool:
    """Return True while a background sync is actively running for this provider."""
    return provider in _SYNCING_PROVIDERS


async def run_provider_sync_with_lock(provider: str, *, skip_llm: bool = False) -> None:
    """Run provider sync inside a worker thread guarded by a per-provider asyncio.Lock."""
    lock = get_provider_lock(provider)
    async with lock:
        _SYNCING_PROVIDERS.add(provider)
        try:
            await asyncio.to_thread(sync_api_key_provider, provider, skip_llm=skip_llm)
        except Exception:
            pass
        finally:
            _SYNCING_PROVIDERS.discard(provider)


async def sync_all_connected_providers() -> None:
    """Iterate over all connected providers using quota-free storage-only sync."""
    persisted = _load_all_app_integrations()
    for provider in ("gmail", "google_drive", "google_calendar", "github", "slack", "microsoft_teams"):
        row = persisted.get(provider) or {}
        if row.get("connected"):
            await run_provider_sync_with_lock(provider, skip_llm=True)

_INVALID_GMAIL_MSG = (
    "Gmail token invalid or expired. Click 'Continue with Google' or paste a valid OAuth Access Token (ya29...)."
)

# Realistic records synced through the real ingest pipeline when using explicit demo/test keys
_DEMO_PROVIDER_RECORDS: dict[str, list[dict[str, str]]] = {
    "gmail": [
        {
            "title": "Gmail Thread: Switching Payment Retries to Exponential Backoff + Jitter",
            "source_type": "email_thread",
            "project": "Payments",
            "content": (
                "From: priya.nair@velopay.io\nTo: backend-payments@velopay.io\nDate: 2026-03-14\n"
                "Subject: Decision — Replace fixed 10s payment retries with capped exponential backoff\n\n"
                "After yesterday's checkout gateway timeout cascade, Priya Nair and Arjun Mehta approved "
                "replacing RFC-014's 3 fixed 10-second retries with capped exponential backoff plus random jitter "
                "(base 2s, max 16s) and a circuit breaker opening after 5 consecutive upstream 504 errors."
            ),
        },
        {
            "title": "Gmail Thread: Webhook Idempotency Key Window Extension",
            "source_type": "email_thread",
            "project": "Payments",
            "content": (
                "From: dev.sharma@velopay.io\nTo: platform-eng@velopay.io\nDate: 2026-03-18\n"
                "Subject: Settlement webhook replay protection update\n\n"
                "Decision: Keep settlement webhook idempotency keys cached in Redis for 72 hours (up from 24 hours) "
                "because partner acquirers occasionally replay settlement callbacks across weekend maintenance windows."
            ),
        },
    ],
    "google_drive": [
        {
            "title": "RFC-014: Fixed Interval Payment Retries (Legacy Spec)",
            "source_type": "google_doc",
            "project": "Payments",
            "content": (
                "Document Owner: Arjun Mehta | Date: 2026-01-12\n\n"
                "RFC-014 mandates performing 3 synchronous fixed retries every 10 seconds whenever the payment "
                "gateway times out. No jitter or circuit breaker is included in RFC-014."
            ),
        },
    ],
    "google_calendar": [
        {
            "title": "Architecture Sync: OAuth Token Rotation & Key Expiry Policy",
            "source_type": "calendar_event",
            "project": "Auth",
            "content": (
                "Organizer: ananya@velopay.io | Date: 2026-03-22\n"
                "Agenda & Outcome: Approved mandatory 90-day JWT signing key rotation and short 15-minute access "
                "token lifetimes with refresh token rotation for all merchant API clients."
            ),
        },
    ],
    "github": [
        {
            "title": "PR #312: Enforce PgBouncer transaction pooling & 4s statement_timeout",
            "source_type": "github_pr",
            "project": "Infrastructure",
            "content": (
                "Repository: velopay/payments-api | Author: rohan-k | Date: 2026-03-21\n\n"
                "Pull Request #312 resolves checkout connection pool exhaustion (INC-402) by enabling "
                "PgBouncer transaction pooling across all payment workers and capping SQL statement_timeout at 4000ms."
            ),
        },
    ],
    "slack": [
        {
            "title": "Slack #eng-incidents: Redis Failover Latency Mitigation",
            "source_type": "slack_thread",
            "project": "Infrastructure",
            "content": (
                "Channel: #eng-incidents | Date: 2026-03-25 | Lead: Vikram Rao\n\n"
                "Lesson learned: During primary Redis failover, synchronous session lookups stalled API threads. "
                "Team decided to enforce a 150ms Redis socket timeout and fall back to read-only token validation."
            ),
        },
    ],
    "microsoft_teams": [
        {
            "title": "Teams Notes: Enterprise SAML 2.0 Enforcement Rollout",
            "source_type": "teams_message",
            "project": "Security",
            "content": (
                "Channel: Security & Compliance | Date: 2026-03-27 | Owner: Kavita Menon\n\n"
                "Policy update: Enterprise workspaces processing over $1M monthly volume must enable SSO SAML 2.0 "
                "and disable password-only logins by Q2 2026."
            ),
        },
    ],
}


def mask_api_key(raw_key: str) -> str:
    """Return a safe non-reversible display mask such as `Key ••••4f2a`."""
    cleaned = (raw_key or "").strip()
    if not cleaned:
        return ""
    suffix = cleaned[-4:] if len(cleaned) >= 4 else cleaned
    return f"Key ••••{suffix}"


def _read_local_store() -> dict[str, dict[str, Any]]:
    if not _LOCAL_STORE_PATH.exists():
        return {}
    try:
        data = json.loads(_LOCAL_STORE_PATH.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _write_local_store(store: dict[str, dict[str, Any]]) -> None:
    _LOCAL_STORE_PATH.write_text(json.dumps(store, indent=2), encoding="utf-8")


def _encrypt_secret_optional(raw_key: Optional[str]) -> Optional[str]:
    if not raw_key:
        return None
    settings = get_settings()
    if settings.token_encryption_configured:
        return encrypt_secret(raw_key, settings.INTEGRATION_TOKEN_ENCRYPTION_KEY)
    return raw_key


def _decrypt_secret_optional(stored_val: Optional[str]) -> str:
    if not stored_val:
        return ""
    settings = get_settings()
    if settings.token_encryption_configured and stored_val.startswith("gAAAAA"):
        try:
            return decrypt_secret(stored_val, settings.INTEGRATION_TOKEN_ENCRYPTION_KEY) or ""
        except CryptoConfigurationError:
            return stored_val
    return stored_val


def _upsert_app_integration_row(row: dict[str, Any]) -> None:
    """Persist provider state into Supabase `app_integrations` and `backend/integrations_store.json`."""
    save_integration_state(row)


def _load_all_app_integrations() -> dict[str, dict[str, Any]]:
    """Load persisted integration rows from Supabase `app_integrations` (with JSON fallback)."""
    return load_all_integration_states()


def _load_single_app_integration(provider: str) -> dict[str, Any]:
    return load_integration_state(provider)


def _count_provider_documents_in_supabase(provider: str) -> int:
    supabase = get_supabase_client()
    if not supabase:
        return 0
    try:
        res = supabase.table("documents").select("id").eq("source_provider", provider).execute()
        return len(res.data or [])
    except Exception:
        return 0


def get_integrations_status() -> dict[str, Any]:
    """Return persistent connection status, masked keys, OAuth readiness & counts for all 7 apps."""
    settings = get_settings()
    persisted = _load_all_app_integrations()
    connectors_out: list[dict[str, Any]] = []
    connected_count = 0
    total_synced = 0

    for conn in list_connectors():
        caps = conn.capabilities()
        row = persisted.get(caps.provider) or {}
        is_connected = bool(row.get("connected"))
        synced_count = max(
            int(row.get("synced_records") or 0),
            _count_provider_documents_in_supabase(caps.provider),
        )
        if is_connected:
            connected_count += 1
        total_synced += synced_count
        connectors_out.append(
            {
                "provider": caps.provider,
                "display_name": caps.display_name,
                "category": caps.category,
                "connected": is_connected,
                "status": "connected" if is_connected else "disconnected",
                "masked_key": (row.get("masked_key") or "") if is_connected else "",
                "account_email": (row.get("account_email") or "") if is_connected else "",
                "oauth_configured": bool(
                    (caps.provider in {"gmail", "google_drive", "google_calendar"} and settings.google_oauth_configured)
                    or (caps.provider == "github" and settings.github_oauth_configured)
                ),
                "synced_records": synced_count,
                "last_synced_at": row.get("last_synced_at"),
                "syncing": is_provider_syncing(caps.provider),
            }
        )

    open_alerts = 0
    supabase = get_supabase_client()
    if supabase:
        try:
            a_res = supabase.table("radar_alerts").select("id").eq("status", "open").execute()
            open_alerts = len(a_res.data or [])
        except Exception:
            open_alerts = 0

    return {
        "connected_count": connected_count,
        "total_connectors": len(connectors_out),
        "synced_records": total_synced,
        "open_alerts": open_alerts,
        "connectors": connectors_out,
        "google_workspace": _build_google_workspace_summary(persisted, connectors_out, settings.google_oauth_configured),
    }


def _build_google_workspace_summary(
    persisted: dict[str, dict[str, Any]],
    connectors_out: list[dict[str, Any]],
    oauth_configured: bool,
) -> dict[str, Any]:
    gw_apps = [c for c in connectors_out if c["provider"] in GOOGLE_WORKSPACE_APPS]
    gw_row = persisted.get("google_workspace") or {}
    connected = bool(gw_row.get("connected")) or any(c["connected"] for c in gw_apps)
    account_email = str(
        gw_row.get("account_email")
        or next((c.get("account_email") for c in gw_apps if c.get("account_email")), "")
        or ""
    )
    masked_key = str(
        gw_row.get("masked_key")
        or next((c.get("masked_key") for c in gw_apps if c.get("masked_key")), "")
        or ""
    )
    synced_records = sum(int(c.get("synced_records") or 0) for c in gw_apps)
    last_synced_candidates = [c.get("last_synced_at") for c in gw_apps if c.get("last_synced_at")]
    if gw_row.get("last_synced_at"):
        last_synced_candidates.append(gw_row.get("last_synced_at"))
    last_synced_at = max(last_synced_candidates) if last_synced_candidates else None
    return {
        "provider": "google_workspace",
        "display_name": "Google Workspace",
        "connected": connected,
        "account_email": account_email,
        "masked_key": masked_key,
        "oauth_configured": oauth_configured,
        "synced_records": synced_records,
        "last_synced_at": last_synced_at,
        "syncing": any(is_provider_syncing(a) for a in GOOGLE_WORKSPACE_APPS),
        "apps": gw_apps,
    }


def connect_with_api_key(provider: str, api_key: str) -> dict[str, Any]:
    """Validate non-empty API key/token and persist it in Supabase `app_integrations`."""
    caps = get_connector(provider).capabilities()
    cleaned_key = (api_key or "").strip()
    if not cleaned_key or len(cleaned_key) < 4:
        raise HTTPException(
            status_code=400,
            detail="Please enter a valid API Key or Access Token (at least 4 characters).",
        )

    masked = mask_api_key(cleaned_key)
    stored_secret = _encrypt_secret_optional(cleaned_key)
    now_iso = datetime.now(timezone.utc).isoformat()
    prev = _load_single_app_integration(caps.provider)

    _upsert_app_integration_row(
        {
            "provider": caps.provider,
            "connected": True,
            "api_key": stored_secret,
            "refresh_token": None,
            "masked_key": masked,
            "account_email": None,
            "synced_records": int(prev.get("synced_records") or 0),
            "last_synced_at": prev.get("last_synced_at"),
            "updated_at": now_iso,
        }
    )

    return {
        "provider": caps.provider,
        "display_name": caps.display_name,
        "connected": True,
        "masked_key": masked,
    }


def toggle_google_workspace_app(
    app_name: str,
    enabled: bool,
    redirect_after: Optional[str] = None,
) -> dict[str, Any]:
    """Enable or disable an individual Google Workspace app (gmail, google_drive, google_calendar)."""
    if app_name not in GOOGLE_WORKSPACE_APPS:
        raise HTTPException(status_code=400, detail=f"Unsupported Google Workspace app '{app_name}'.")

    now_iso = datetime.now(timezone.utc).isoformat()
    prev_app = _load_single_app_integration(app_name)

    if not enabled:
        _upsert_app_integration_row(
            {
                "provider": app_name,
                "connected": False,
                "api_key": prev_app.get("api_key"),
                "refresh_token": prev_app.get("refresh_token"),
                "masked_key": prev_app.get("masked_key"),
                "account_email": prev_app.get("account_email"),
                "synced_records": int(prev_app.get("synced_records") or 0),
                "last_synced_at": prev_app.get("last_synced_at"),
                "updated_at": now_iso,
            }
        )
        return {
            "provider": app_name,
            "enabled": False,
            "connected": False,
            "requires_auth": False,
            "should_sync": False,
        }

    gw_row = _load_single_app_integration("google_workspace")
    cred_row = gw_row if (gw_row.get("api_key") or gw_row.get("refresh_token")) else None
    if cred_row is None and (prev_app.get("api_key") or prev_app.get("refresh_token")):
        cred_row = prev_app

    if cred_row is None:
        auth_url = build_google_provider_auth_url("google_workspace", redirect_after=redirect_after)["auth_url"]
        return {
            "provider": app_name,
            "enabled": False,
            "connected": False,
            "requires_auth": True,
            "auth_url": auth_url,
            "should_sync": False,
        }

    _upsert_app_integration_row(
        {
            "provider": app_name,
            "connected": True,
            "api_key": cred_row.get("api_key"),
            "refresh_token": cred_row.get("refresh_token") or prev_app.get("refresh_token"),
            "masked_key": cred_row.get("masked_key") or prev_app.get("masked_key"),
            "account_email": cred_row.get("account_email") or prev_app.get("account_email"),
            "synced_records": int(prev_app.get("synced_records") or 0),
            "last_synced_at": prev_app.get("last_synced_at"),
            "updated_at": now_iso,
        }
    )
    return {
        "provider": app_name,
        "enabled": True,
        "connected": True,
        "requires_auth": False,
        "should_sync": True,
    }


def disconnect_api_key_provider(provider: str) -> dict[str, Any]:
    """Explicitly disconnect provider and clear saved key/refresh_token in Supabase."""
    now_iso = datetime.now(timezone.utc).isoformat()
    if provider == "google_workspace":
        for sub_provider in ("google_workspace", *GOOGLE_WORKSPACE_APPS):
            prev = _load_single_app_integration(sub_provider)
            _upsert_app_integration_row(
                {
                    "provider": sub_provider,
                    "connected": False,
                    "api_key": None,
                    "refresh_token": None,
                    "masked_key": None,
                    "account_email": None,
                    "synced_records": int(prev.get("synced_records") or 0),
                    "last_synced_at": prev.get("last_synced_at"),
                    "updated_at": now_iso,
                }
            )
        return {"provider": "google_workspace", "connected": False, "masked_key": ""}

    caps = get_connector(provider).capabilities()
    prev = _load_single_app_integration(caps.provider)

    _upsert_app_integration_row(
        {
            "provider": caps.provider,
            "connected": False,
            "api_key": None,
            "refresh_token": None,
            "masked_key": None,
            "account_email": None,
            "synced_records": int(prev.get("synced_records") or 0),
            "last_synced_at": prev.get("last_synced_at"),
            "updated_at": now_iso,
        }
    )

    return {"provider": caps.provider, "connected": False, "masked_key": ""}


GOOGLE_WORKSPACE_APPS: tuple[str, ...] = ("gmail", "google_drive", "google_calendar")

GOOGLE_OAUTH_SPECS: dict[str, dict[str, str]] = {
    "google_workspace": {
        "scope": (
            "https://www.googleapis.com/auth/gmail.readonly "
            "https://www.googleapis.com/auth/drive.readonly "
            "https://www.googleapis.com/auth/calendar.readonly "
            "https://www.googleapis.com/auth/userinfo.email"
        ),
        "callback_path": "/integrations/gmail/callback",
    },
    "gmail": {
        "scope": "https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/userinfo.email",
        "callback_path": "/integrations/gmail/callback",
    },
    "google_drive": {
        "scope": "https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/userinfo.email",
        "callback_path": "/integrations/google_drive/callback",
    },
    "google_calendar": {
        "scope": "https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/userinfo.email",
        "callback_path": "/integrations/google_calendar/callback",
    },
}


def _sanitize_redirect_after(redirect_after: Optional[str]) -> str:
    """Allow safe local/configured frontend redirect targets only (prevent open redirects)."""
    settings = get_settings()
    fallback = settings.FRONTEND_URL.rstrip("/")
    candidate = (redirect_after or "").strip()
    if not candidate:
        return fallback
    for allowed in settings.ALLOWED_ORIGINS:
        if candidate.startswith(allowed):
            return candidate
    return fallback


def build_github_auth_url(redirect_after: Optional[str] = None) -> dict[str, str]:
    """Build the isolated GitHub OAuth 2.0 authorization URL (`read:user repo`)."""
    settings = get_settings()
    if not settings.github_oauth_configured:
        raise HTTPException(
            status_code=400,
            detail="GITHUB_OAUTH_CLIENT_ID and GITHUB_OAUTH_CLIENT_SECRET must be set in .env.",
        )

    redirect_uri = settings.GITHUB_REDIRECT_URI or f"{settings.BACKEND_URL}/integrations/github/callback"
    state = sign_payload(
        {
            "p": "github",
            "n": secrets.token_urlsafe(16),
            "ra": _sanitize_redirect_after(redirect_after),
            "exp": int((datetime.now(timezone.utc) + timedelta(minutes=15)).timestamp()),
        },
        get_signing_secret(),
    )
    params = {
        "client_id": settings.GITHUB_CLIENT_ID,
        "redirect_uri": redirect_uri,
        "scope": "read:user repo",
        "state": state,
    }
    return {"auth_url": f"https://github.com/login/oauth/authorize?{urlencode(params)}"}


def complete_github_oauth_callback(
    *,
    code: Optional[str],
    state: Optional[str],
    error: Optional[str],
) -> dict[str, Any]:
    """Exchange GitHub OAuth code, fetch login username, and persist via integration_store."""
    if error:
        raise HTTPException(status_code=400, detail=f"GitHub OAuth returned error: {error}")
    if not code:
        raise HTTPException(status_code=400, detail="Missing GitHub OAuth authorization code.")
    redirect_after = ""
    if state:
        payload = verify_signed_payload(state, get_signing_secret())
        if not payload or payload.get("p") != "github" or int(payload.get("exp", 0)) < int(datetime.now(timezone.utc).timestamp()):
            raise HTTPException(status_code=400, detail="Invalid or expired GitHub OAuth state.")
        redirect_after = str(payload.get("ra") or "")

    token_bundle = get_connector("github").exchange_code(code=code)
    access_token = str(token_bundle.get("access_token") or "")
    login = str(token_bundle.get("account_label") or "").strip()
    display_label = f"@{login}" if login else mask_api_key(access_token)

    enc_access = _encrypt_secret_optional(access_token)
    now_iso = datetime.now(timezone.utc).isoformat()
    prev = _load_single_app_integration("github")

    _upsert_app_integration_row(
        {
            "provider": "github",
            "connected": True,
            "api_key": enc_access,
            "refresh_token": None,
            "masked_key": display_label,
            "account_email": display_label,
            "synced_records": int(prev.get("synced_records") or 0),
            "last_synced_at": prev.get("last_synced_at"),
            "updated_at": now_iso,
        }
    )

    return {
        "provider": "github",
        "connected": True,
        "account_email": display_label,
        "masked_key": display_label,
        "redirect_after": _sanitize_redirect_after(redirect_after),
    }


def _fetch_live_github_items(token: str) -> list[dict[str, Any]]:
    """Fetch recent repositories and issues/PR discussions via GitHub REST API."""
    headers = {
        "Authorization": f"Bearer {token}",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
    }
    repos_resp = http_request_with_retry(
        lambda: httpx.get(
            "https://api.github.com/user/repos",
            headers=headers,
            params={"sort": "updated", "per_page": 5},
            timeout=15.0,
        )
    )
    if repos_resp.status_code in {401, 403}:
        raise HTTPException(
            status_code=400,
            detail="GitHub token invalid or expired. Click 'Continue with GitHub' or paste a valid Personal Access Token (ghp_...).",
        )
    if repos_resp.status_code != 200:
        raise HTTPException(status_code=400, detail=f"GitHub API returned HTTP {repos_resp.status_code}.")

    repos = repos_resp.json() if isinstance(repos_resp.json(), list) else []
    fetched: list[dict[str, Any]] = []
    for repo in repos[:3]:
        full_name = str(repo.get("full_name") or "")
        repo_short = str(repo.get("name") or full_name)
        if not full_name:
            continue
        issues_resp = http_request_with_retry(
            lambda fn=full_name: httpx.get(
                f"https://api.github.com/repos/{fn}/issues",
                headers=headers,
                params={"state": "all", "sort": "updated", "per_page": 4},
                timeout=12.0,
            )
        )
        if issues_resp.status_code != 200:
            continue
        for item in issues_resp.json() if isinstance(issues_resp.json(), list) else []:
            num = item.get("number")
            is_pr = "pull_request" in item
            title = normalize_whitespace(str(item.get("title") or ""))
            body = normalize_whitespace(str(item.get("body") or ""))
            author = str((item.get("user") or {}).get("login") or "unknown")
            updated_at = str(item.get("updated_at") or "")
            kind = "Pull Request" if is_pr else "Issue"
            content = (
                f"GitHub {kind}: {full_name}#{num} — {title}\n"
                f"From: @{author} | Date: {updated_at[:10]}\n"
                f"State: {item.get('state')}\n\n"
                f"{body or title}"
            )
            fetched.append(
                {
                    "title": f"{full_name}#{num}: {title}",
                    "source_type": "github_pr" if is_pr else "github_issue",
                    "project": infer_project_from_text(title, body, fallback=repo_short),
                    "content": content,
                    "source_url": item.get("html_url"),
                }
            )
    return fetched


def build_google_provider_auth_url(provider: str, redirect_after: Optional[str] = None) -> dict[str, str]:
    """Build the Google OAuth 2.0 consent URL for any supported Google Workspace app."""
    settings = get_settings()
    if not settings.google_oauth_configured:
        raise HTTPException(
            status_code=400,
            detail="GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET must be set in .env.",
        )

    spec = GOOGLE_OAUTH_SPECS.get(provider)
    if not spec:
        raise HTTPException(status_code=400, detail=f"Google OAuth is not supported for '{provider}'.")

    redirect_uri = f"{settings.BACKEND_URL}{spec['callback_path']}"
    state = sign_payload(
        {
            "p": provider,
            "n": secrets.token_urlsafe(16),
            "ra": _sanitize_redirect_after(redirect_after),
            "exp": int((datetime.now(timezone.utc) + timedelta(minutes=15)).timestamp()),
        },
        get_signing_secret(),
    )
    params = {
        "client_id": settings.GOOGLE_OAUTH_CLIENT_ID,
        "redirect_uri": redirect_uri,
        "response_type": "code",
        "scope": spec["scope"],
        "access_type": "offline",
        "prompt": "consent",
        "include_granted_scopes": "true",
        "state": state,
    }
    return {"auth_url": f"https://accounts.google.com/o/oauth2/auth?{urlencode(params)}"}


def build_gmail_auth_url() -> dict[str, str]:
    """Backward-compatible helper for Gmail OAuth auth-url."""
    return build_google_provider_auth_url("gmail")


def complete_google_oauth_callback(
    *,
    route_provider: str,
    code: Optional[str],
    state: Optional[str],
    error: Optional[str],
) -> dict[str, Any]:
    """Exchange Google OAuth code for tokens and persist permanently via integration_store."""
    if error:
        raise HTTPException(status_code=400, detail=f"Google OAuth returned error: {error}")
    if not code:
        raise HTTPException(status_code=400, detail="Missing OAuth authorization code.")

    target_provider = route_provider
    redirect_after = ""
    if state:
        if state in GOOGLE_OAUTH_SPECS:
            target_provider = state
        else:
            payload = verify_signed_payload(state, get_signing_secret())
            if not payload or int(payload.get("exp", 0)) < int(datetime.now(timezone.utc).timestamp()):
                raise HTTPException(status_code=400, detail="Invalid or expired OAuth state.")
            state_prov = str(payload.get("p") or "")
            if state_prov in GOOGLE_OAUTH_SPECS:
                target_provider = state_prov
            redirect_after = str(payload.get("ra") or "")

    spec = GOOGLE_OAUTH_SPECS.get(target_provider)
    if not spec:
        raise HTTPException(status_code=400, detail=f"Unsupported OAuth provider: {target_provider}")

    settings = get_settings()
    redirect_uri = f"{settings.BACKEND_URL}{spec['callback_path']}"
    token_bundle = exchange_google_code(code=code, code_verifier=None, redirect_uri=redirect_uri)
    access_token = str(token_bundle.get("access_token") or "")
    refresh_token = token_bundle.get("refresh_token")
    account_email = str(token_bundle.get("account_label") or "").strip()

    masked = account_email or mask_api_key(access_token)
    enc_access = _encrypt_secret_optional(access_token)
    enc_refresh = _encrypt_secret_optional(str(refresh_token)) if refresh_token else None
    now_iso = datetime.now(timezone.utc).isoformat()
    providers_to_save = (
        ("google_workspace", *GOOGLE_WORKSPACE_APPS)
        if target_provider == "google_workspace"
        else (target_provider,)
    )
    for prov_name in providers_to_save:
        prev = _load_single_app_integration(prov_name)
        _upsert_app_integration_row(
            {
                "provider": prov_name,
                "connected": True,
                "api_key": enc_access,
                "refresh_token": enc_refresh or prev.get("refresh_token"),
                "masked_key": masked,
                "account_email": account_email or prev.get("account_email"),
                "synced_records": int(prev.get("synced_records") or 0),
                "last_synced_at": prev.get("last_synced_at"),
                "updated_at": now_iso,
            }
        )

    return {
        "provider": target_provider,
        "connected": True,
        "account_email": account_email,
        "masked_key": masked,
        "redirect_after": _sanitize_redirect_after(redirect_after),
    }


def complete_gmail_oauth_callback(*, code: Optional[str], state: Optional[str], error: Optional[str]) -> dict[str, Any]:
    """Backward-compatible Gmail callback wrapper."""
    return complete_google_oauth_callback(route_provider="gmail", code=code, state=state, error=error)


def _fetch_live_gmail_threads(access_token: str, refresh_token: str, max_results: int = 100) -> tuple[list[dict[str, Any]], str]:
    """Fetch recent Gmail threads directly via Gmail REST API, refreshing token if 401."""
    current_token = access_token

    def _get_threads_list(tok: str) -> httpx.Response:
        return http_request_with_retry(
            lambda: httpx.get(
                f"{GMAIL_API_BASE}/threads",
                headers={"Authorization": f"Bearer {tok}", "Accept": "application/json"},
                params={"maxResults": max_results},
                timeout=15.0,
            )
        )

    list_resp = _get_threads_list(current_token)
    if list_resp.status_code == 401 and refresh_token:
        refreshed = refresh_google_access_token(refresh_token=refresh_token)
        current_token = str(refreshed.get("access_token") or current_token)
        list_resp = _get_threads_list(current_token)

    if list_resp.status_code in {401, 403}:
        raise HTTPException(status_code=400, detail=_INVALID_GMAIL_MSG)
    if list_resp.status_code != 200:
        raise HTTPException(
            status_code=400,
            detail=f"Gmail API returned HTTP {list_resp.status_code}. Please reconnect Gmail.",
        )

    thread_refs = list_resp.json().get("threads") or []
    fetched: list[dict[str, Any]] = []

    for ref in thread_refs[:max_results]:
        tid = str(ref.get("id") or "")
        if not tid:
            continue
        t_resp = http_request_with_retry(
            lambda thread_id=tid, tok=current_token: httpx.get(
                f"{GMAIL_API_BASE}/threads/{thread_id}",
                headers={"Authorization": f"Bearer {tok}", "Accept": "application/json"},
                params={"format": "full"},
                timeout=15.0,
            )
        )
        if t_resp.status_code != 200:
            continue
        tdata = t_resp.json()
        messages = tdata.get("messages") or []
        if not messages:
            continue

        # Skip SPAM / TRASH threads
        labels = {lbl for m in messages for lbl in (m.get("labelIds") or [])}
        if labels.intersection({"SPAM", "TRASH"}):
            continue

        subject = "(No subject)"
        sender = "Unknown"
        date_str = ""
        turns: list[str] = []

        for idx, msg in enumerate(messages):
            payload = msg.get("payload") or {}
            headers = parse_headers_map(payload)
            if idx == 0:
                subject = headers.get("subject") or subject
                sender = headers.get("from") or sender
                date_str = headers.get("date") or ""
            msg_sender = headers.get("from") or sender
            msg_date = headers.get("date") or date_str
            body = extract_body_from_mime_payload(payload)
            if not body:
                body = normalize_whitespace(str(msg.get("snippet") or ""))
            if body:
                turns.append(f"[{msg_date}] {msg_sender}:\n{body}")

        combined = normalize_whitespace("\n\n---\n\n".join(turns))
        if not combined:
            continue

        content = (
            f"[Email] From: {sender} | Subject: {subject} | Date: {date_str}\n"
            f"Thread ID: {tid}\n\n"
            f"{combined}"
        )
        fetched.append(
            {
                "title": subject,
                "source_type": "email_thread",
                "project": infer_project_from_text(subject, combined, fallback="Gmail"),
                "content": content,
                "source_url": f"https://mail.google.com/mail/u/0/#all/{tid}",
            }
        )

    return fetched, current_token


def sync_google_workspace() -> dict[str, Any]:
    """Sync Gmail, Google Drive, and Google Calendar in a single pass."""
    gw_row = _load_single_app_integration("google_workspace")
    sub_results: list[dict[str, Any]] = []
    all_items: list[dict[str, Any]] = []
    total_ingested = 0
    total_cards = 0
    total_links = 0
    total_conflicts = 0
    total_synced = 0
    errors: list[str] = []

    for sub_provider in GOOGLE_WORKSPACE_APPS:
        sub_row = _load_single_app_integration(sub_provider)
        if not sub_row.get("connected"):
            continue
        try:
            res = sync_api_key_provider(sub_provider)
            sub_results.append(res)
            all_items.extend(res.get("items") or [])
            total_ingested += int(res.get("items_ingested") or 0)
            total_cards += int(res.get("cards_created") or 0)
            total_links += int(res.get("links_created") or 0)
            total_conflicts += int(res.get("conflicts_found") or 0)
            total_synced += int(res.get("synced_records") or 0)
        except Exception as exc:
            errors.append(f"{sub_provider}: {getattr(exc, 'detail', str(exc))}")

    if not sub_results and errors:
        raise HTTPException(status_code=400, detail="; ".join(errors))
    if not sub_results and not gw_row.get("connected"):
        raise HTTPException(status_code=400, detail="Google Workspace is not connected. Connect first before syncing.")

    now_iso = datetime.now(timezone.utc).isoformat()
    _upsert_app_integration_row(
        {
            "provider": "google_workspace",
            "connected": True,
            "api_key": gw_row.get("api_key"),
            "refresh_token": gw_row.get("refresh_token"),
            "masked_key": gw_row.get("masked_key"),
            "account_email": gw_row.get("account_email"),
            "synced_records": total_synced,
            "last_synced_at": now_iso,
            "updated_at": now_iso,
        }
    )

    return {
        "provider": "google_workspace",
        "display_name": "Google Workspace",
        "status": "completed",
        "items_ingested": total_ingested,
        "cards_created": total_cards,
        "links_created": total_links,
        "conflicts_found": total_conflicts,
        "synced_records": total_synced,
        "last_synced_at": now_iso,
        "apps_synced": [r["provider"] for r in sub_results],
        "errors": errors,
        "items": all_items,
    }


def sync_api_key_provider(provider: str, *, skip_llm: bool = False) -> dict[str, Any]:
    """Run sync using persisted Supabase credentials, ingest threads & detect cross-source links."""
    if provider == "google_workspace":
        return sync_google_workspace()
    connector = get_connector(provider)
    caps = connector.capabilities()
    row = _load_single_app_integration(caps.provider)

    if not row or not row.get("connected"):
        raise HTTPException(
            status_code=400,
            detail=f"{caps.display_name} is not connected. Connect first before syncing.",
        )

    saved_key = _decrypt_secret_optional(row.get("api_key"))
    refresh_token = _decrypt_secret_optional(row.get("refresh_token"))

    if not saved_key and not refresh_token:
        raise HTTPException(
            status_code=400,
            detail=f"{caps.display_name} credentials are missing. Reconnect this app first.",
        )

    records_to_ingest: list[dict[str, Any]] = []
    used_live_api = False

    if caps.provider == "gmail":
        # If refresh_token exists from Google OAuth, refresh proactively for a fresh access token
        if refresh_token:
            try:
                refreshed = refresh_google_access_token(refresh_token=refresh_token)
                saved_key = str(refreshed.get("access_token") or saved_key)
                _upsert_app_integration_row(
                    {
                        **row,
                        "provider": "gmail",
                        "api_key": _encrypt_secret_optional(saved_key),
                        "updated_at": datetime.now(timezone.utc).isoformat(),
                    }
                )
            except Exception as exc:
                if not saved_key:
                    raise HTTPException(status_code=400, detail=_INVALID_GMAIL_MSG) from exc

        is_demo_key = saved_key.lower().startswith(("demo", "test"))
        if saved_key.endswith(".apps.googleusercontent.com"):
            raise HTTPException(status_code=400, detail=_INVALID_GMAIL_MSG)

        if saved_key.startswith("ya29.") or refresh_token:
            used_live_api = True
            records_to_ingest, fresh_token = _fetch_live_gmail_threads(saved_key, refresh_token, max_results=100)
            if fresh_token != saved_key:
                _upsert_app_integration_row(
                    {
                        **row,
                        "provider": "gmail",
                        "api_key": _encrypt_secret_optional(fresh_token),
                        "updated_at": datetime.now(timezone.utc).isoformat(),
                    }
                )
        elif is_demo_key:
            records_to_ingest = list(_DEMO_PROVIDER_RECORDS["gmail"])
        else:
            raise HTTPException(status_code=400, detail=_INVALID_GMAIL_MSG)
    elif caps.provider in {"google_drive", "google_calendar"} and (saved_key.startswith("ya29.") or refresh_token):
        if refresh_token:
            try:
                refreshed = refresh_google_access_token(refresh_token=refresh_token)
                saved_key = str(refreshed.get("access_token") or saved_key)
                _upsert_app_integration_row(
                    {
                        **row,
                        "provider": caps.provider,
                        "api_key": _encrypt_secret_optional(saved_key),
                        "updated_at": datetime.now(timezone.utc).isoformat(),
                    }
                )
            except Exception:
                pass
        used_live_api = True
        live_res = connector.fetch_incremental(
            access_token=saved_key,
            sync_state=None,
            sync_config={"limit": 50},
            limit=50,
        )
        for rec in live_res.records:
            records_to_ingest.append(
                {
                    "title": rec.title,
                    "source_type": rec.source_type,
                    "project": rec.project_hint or caps.display_name,
                    "content": rec.content,
                    "source_url": rec.source_url,
                }
            )
    elif caps.provider == "github":
        if saved_key.startswith(("gho_", "ghp_", "github_pat_")):
            used_live_api = True
            records_to_ingest = _fetch_live_github_items(saved_key)
        elif saved_key.lower().startswith(("demo", "test")):
            records_to_ingest = list(_DEMO_PROVIDER_RECORDS["github"])
        else:
            raise HTTPException(
                status_code=400,
                detail="GitHub token invalid or expired. Click 'Continue with GitHub' or paste a valid Personal Access Token (ghp_...).",
            )
    else:
        records_to_ingest = list(_DEMO_PROVIDER_RECORDS.get(caps.provider, []))

    ingested_docs = 0
    cards_created = 0
    links_created = 0
    conflicts_detected = 0
    skipped_duplicates = 0

    for item in records_to_ingest:
        res = ingest_raw_text(
            title=item["title"],
            text=item["content"],
            source_type=item["source_type"],
            project=item.get("project"),
            workspace_id=None,
            owner_id=DEFAULT_OWNER_ID,
            source_provider=caps.provider,
            source_url=item.get("source_url"),
            skip_llm=skip_llm,
        )
        if res.duplicate_skipped:
            skipped_duplicates += 1
        else:
            ingested_docs += 1
            cards_created += res.cards_created
            links_created += res.links_created
            conflicts_detected += len(res.collisions)
            for card in res.cards:
                extra_links = discover_cross_source_links_for_card(
                    card=card,
                    workspace_id=None,
                    source_document_id=res.document_id,
                )
                links_created += len(extra_links)
                conflicts_detected += sum(
                    1 for lk in extra_links if str(lk.get("relation_type") or "") in {"contradicts", "supersedes"}
                )

    now_iso = datetime.now(timezone.utc).isoformat()
    prev_synced = int(row.get("synced_records") or 0)
    db_count = _count_provider_documents_in_supabase(caps.provider)
    total_synced = max(prev_synced + ingested_docs, db_count, len(records_to_ingest))

    _upsert_app_integration_row(
        {
            "provider": caps.provider,
            "connected": True,
            "api_key": row.get("api_key"),
            "refresh_token": row.get("refresh_token"),
            "masked_key": row.get("masked_key"),
            "account_email": row.get("account_email"),
            "synced_records": total_synced,
            "last_synced_at": now_iso,
            "updated_at": now_iso,
        }
    )

    return {
        "provider": caps.provider,
        "display_name": caps.display_name,
        "status": "completed",
        "used_live_api": used_live_api,
        "synced_threads": len(records_to_ingest),
        "items_scanned": len(records_to_ingest),
        "items_ingested": ingested_docs,
        "items_skipped": skipped_duplicates,
        "cards_created": cards_created,
        "links_created": links_created,
        "conflicts_found": conflicts_detected,
        "conflicts_detected": conflicts_detected,
        "synced_records": total_synced,
        "last_synced_at": now_iso,
        "items": records_to_ingest,
    }


_GMAIL_SEARCH_FILLER = {
    "a", "an", "and", "are", "about", "any", "at", "be", "bro", "bruh", "by", "can", "check", "could",
    "did", "do", "does", "email", "emails", "find", "for", "from", "get", "gmail", "got",
    "had", "has", "have", "hey", "hi", "how", "i", "in", "inbox", "is", "it", "last", "latest",
    "mail", "mails", "me", "message", "messages", "my", "newest", "of", "on", "or", "please",
    "receive", "received", "recent", "regarding", "send", "sent", "show", "tell", "that", "the",
    "this", "to", "was", "were", "what", "when", "where", "which", "who", "with", "you", "your",
}


def extract_gmail_search_query(question: str) -> str:
    """Extract clean non-stopword search terms from a natural-language mail question."""
    import re
    tokens = re.findall(r"[a-zA-Z0-9@._-]+", (question or "").lower())
    terms = [t for t in tokens if len(t) >= 2 and t not in _GMAIL_SEARCH_FILLER]
    return " ".join(terms[:6])


def _find_google_credentials_row(team_id: Optional[str] = None) -> dict[str, Any]:
    """Find Google/Gmail OAuth credentials for team_id first, falling back to any connected Google entry."""
    all_rows = _load_all_app_integrations()
    candidate_keys: list[str] = []
    if team_id:
        candidate_keys.extend([f"{team_id}:google_workspace", f"{team_id}:gmail", f"google_workspace:{team_id}", f"gmail:{team_id}"])
    candidate_keys.extend(["google_workspace", "gmail", "google_drive", "google_calendar"])

    for key in candidate_keys:
        row = all_rows.get(key)
        if isinstance(row, dict) and (row.get("api_key") or row.get("refresh_token")):
            return row

    for key, row in all_rows.items():
        if not isinstance(row, dict):
            continue
        if ("google" in str(key).lower() or "gmail" in str(key).lower()) and (row.get("api_key") or row.get("refresh_token")):
            return row
    return {}


def search_live_gmail_messages(question: str, max_results: int = 6, team_id: Optional[str] = None) -> list[dict[str, Any]]:
    """Run a live read-only Gmail API search (`users/me/messages?q=...`) when local cache lacks a match."""
    query = extract_gmail_search_query(question)
    if not query:
        return []

    row = _find_google_credentials_row(team_id=team_id)
    if not row:
        print(f'[GMAIL LIVE] q="{query}" -> no Google/Gmail credentials found')
        return []

    access_token = _decrypt_secret_optional(row.get("api_key"))
    refresh_token = _decrypt_secret_optional(row.get("refresh_token"))
    if not access_token and not refresh_token:
        print(f'[GMAIL LIVE] q="{query}" -> empty access_token and refresh_token')
        return []

    if refresh_token and not access_token:
        try:
            refreshed = refresh_google_access_token(refresh_token=refresh_token)
            access_token = str(refreshed.get("access_token") or "")
        except Exception as exc:
            print(f'[GMAIL LIVE] q="{query}" -> token refresh failed: {exc}')
            return []

    def _list_messages(tok: str) -> httpx.Response:
        return http_request_with_retry(
            lambda: httpx.get(
                f"{GMAIL_API_BASE}/messages",
                headers={"Authorization": f"Bearer {tok}", "Accept": "application/json"},
                params={"q": query, "maxResults": max_results},
                timeout=12.0,
            )
        )

    resp = _list_messages(access_token)
    if resp.status_code == 401 and refresh_token:
        try:
            refreshed = refresh_google_access_token(refresh_token=refresh_token)
            access_token = str(refreshed.get("access_token") or access_token)
            _upsert_app_integration_row(
                {
                    **row,
                    "provider": row.get("provider") or "gmail",
                    "api_key": _encrypt_secret_optional(access_token),
                    "updated_at": datetime.now(timezone.utc).isoformat(),
                }
            )
            resp = _list_messages(access_token)
        except Exception as exc:
            print(f'[GMAIL LIVE] q="{query}" -> 401 refresh error: {exc}')
            return []

    if resp.status_code != 200:
        print(f'[GMAIL LIVE] q="{query}" -> HTTP {resp.status_code}')
        return []

    refs = (resp.json().get("messages") or [])[:max_results]
    results: list[dict[str, Any]] = []
    for ref in refs:
        mid = str(ref.get("id") or "")
        if not mid:
            continue
        m_resp = http_request_with_retry(
            lambda msg_id=mid, tok=access_token: httpx.get(
                f"{GMAIL_API_BASE}/messages/{msg_id}",
                headers={"Authorization": f"Bearer {tok}", "Accept": "application/json"},
                params={"format": "full"},
                timeout=12.0,
            )
        )
        if m_resp.status_code != 200:
            continue
        mdata = m_resp.json()
        labels = set(mdata.get("labelIds") or [])
        if labels.intersection({"SPAM", "TRASH"}):
            continue
        payload = mdata.get("payload") or {}
        headers = parse_headers_map(payload)
        sender = headers.get("from") or "Unknown"
        subject = headers.get("subject") or "(No subject)"
        date_str = headers.get("date") or ""
        internal_ts = int(mdata.get("internalDate") or 0)
        body = extract_body_from_mime_payload(payload) or normalize_whitespace(str(mdata.get("snippet") or ""))
        clean_body = normalize_whitespace(body)[:2500]
        tid = str(mdata.get("threadId") or mid)
        results.append(
            {
                "message_id": mid,
                "thread_id": tid,
                "sender": sender,
                "subject": subject,
                "date": date_str,
                "internal_ts": internal_ts,
                "body": clean_body or subject,
                "source_url": f"https://mail.google.com/mail/u/0/#all/{mid}",
            }
        )

    results.sort(key=lambda item: int(item.get("internal_ts") or 0), reverse=True)
    print(f'[GMAIL LIVE] q="{query}" -> found {len(results)} emails')
    return results

