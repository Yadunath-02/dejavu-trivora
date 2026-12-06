"""Persistent Connected Apps storage (Supabase app_integrations + graceful fallback) & Gmail sync."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import asyncio
import json
import os
from pathlib import Path
import re
import secrets
from typing import Any, Optional
from urllib.parse import urlencode

from fastapi import HTTPException
import httpx

from backend.config import get_settings
from backend.db import get_supabase_client
from backend.ingest import ingest_raw_text
from backend.integration_store import (
    delete_integration_state,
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

_LOCAL_STORE_PATH = (
    Path("/tmp/.dejavu_integrations.json")
    if os.environ.get("VERCEL")
    else Path(__file__).resolve().parent.parent.parent / ".dejavu_integrations.json"
)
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

    registered_ids = {c["provider"] for c in connectors_out}
    for prov_id, info in CATALOG_CONNECTOR_META.items():
        if prov_id in registered_ids:
            continue
        row = persisted.get(prov_id) or {}
        is_connected = bool(row.get("connected"))
        raw_cfg = row.get("config") if isinstance(row.get("config"), dict) else {}
        connectors_out.append(
            {
                "provider": prov_id,
                "display_name": info["display_name"],
                "category": info["category"],
                "connected": is_connected,
                "status": "connected" if is_connected else "disconnected",
                "masked_key": (row.get("masked_key") or "") if is_connected else "",
                "account_email": (row.get("account_email") or "") if is_connected else "",
                "oauth_configured": False,
                "synced_records": int(row.get("synced_records") or 0),
                "last_synced_at": row.get("last_synced_at"),
                "syncing": False,
                "config": {k: v for k, v in raw_cfg.items() if k != "api_token"} if is_connected else {},
            }
        )

    for prov_id, row in persisted.items():
        if prov_id in registered_ids or prov_id in CATALOG_CONNECTOR_META:
            continue
        if not isinstance(row, dict) or not str(prov_id).startswith("custom_"):
            continue
        is_connected = bool(row.get("connected", True))
        raw_cfg = row.get("config") if isinstance(row.get("config"), dict) else {}
        connectors_out.append(
            {
                "provider": prov_id,
                "display_name": str(row.get("name") or raw_cfg.get("name") or "Custom Connector"),
                "category": "Custom MCP / API",
                "connected": is_connected,
                "status": "connected" if is_connected else "disconnected",
                "masked_key": row.get("masked_key") or "",
                "account_email": row.get("account_email") or str(raw_cfg.get("base_url") or ""),
                "oauth_configured": False,
                "synced_records": int(row.get("synced_records") or 0),
                "last_synced_at": row.get("last_synced_at"),
                "syncing": False,
                "name": str(row.get("name") or raw_cfg.get("name") or "Custom Connector"),
                "description": str(row.get("description") or raw_cfg.get("description") or ""),
                "config": {k: v for k, v in raw_cfg.items() if k != "api_token"},
            }
        )

    open_alerts = 0
    supabase = get_supabase_client()
    if supabase:
        try:
            a_res = supabase.table("radar_alerts").select("id").eq("status", "open").execute()
            open_alerts = len(a_res.data or [])
        except Exception:
            registered_ids = {c["provider"] for c in connectors_out}
    for prov_id, info in CATALOG_CONNECTOR_META.items():
        if prov_id in registered_ids:
            continue
        row = persisted.get(prov_id) or {}
        is_connected = bool(row.get("connected"))
        raw_cfg = row.get("config") if isinstance(row.get("config"), dict) else {}
        connectors_out.append(
            {
                "provider": prov_id,
                "display_name": info["display_name"],
                "category": info["category"],
                "connected": is_connected,
                "status": "connected" if is_connected else "disconnected",
                "masked_key": (row.get("masked_key") or "") if is_connected else "",
                "account_email": (row.get("account_email") or "") if is_connected else "",
                "oauth_configured": False,
                "synced_records": int(row.get("synced_records") or 0),
                "last_synced_at": row.get("last_synced_at"),
                "syncing": False,
                "config": {k: v for k, v in raw_cfg.items() if k != "api_token"} if is_connected else {},
            }
        )

    for prov_id, row in persisted.items():
        if prov_id in registered_ids or prov_id in CATALOG_CONNECTOR_META:
            continue
        if not isinstance(row, dict) or not str(prov_id).startswith("custom_"):
            continue
        is_connected = bool(row.get("connected", True))
        raw_cfg = row.get("config") if isinstance(row.get("config"), dict) else {}
        connectors_out.append(
            {
                "provider": prov_id,
                "display_name": str(row.get("name") or raw_cfg.get("name") or "Custom Connector"),
                "category": "Custom MCP / API",
                "connected": is_connected,
                "status": "connected" if is_connected else "disconnected",
                "masked_key": row.get("masked_key") or "",
                "account_email": row.get("account_email") or str(raw_cfg.get("base_url") or ""),
                "oauth_configured": False,
                "synced_records": int(row.get("synced_records") or 0),
                "last_synced_at": row.get("last_synced_at"),
                "syncing": False,
                "name": str(row.get("name") or raw_cfg.get("name") or "Custom Connector"),
                "description": str(row.get("description") or raw_cfg.get("description") or ""),
                "config": {k: v for k, v in raw_cfg.items() if k != "api_token"},
            }
        )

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
    drive_connected = any(c["provider"] == "google_drive" and c["connected"] for c in gw_apps)
    sub_app_items: list[dict[str, Any]] = []
    for sub_id, sub_label in GOOGLE_DRIVE_SUB_APP_LABELS.items():
        sub_row = persisted.get(sub_id)
        if not drive_connected:
            sub_connected = False
        elif isinstance(sub_row, dict) and "connected" in sub_row:
            sub_connected = bool(sub_row.get("connected"))
        else:
            sub_connected = True
        sub_app_items.append(
            {
                "provider": sub_id,
                "display_name": sub_label,
                "category": "Productivity",
                "connected": sub_connected,
                "status": "connected" if sub_connected else "disconnected",
            }
        )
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
        "apps": [*gw_apps, *sub_app_items],
    }


CATALOG_CONNECTOR_META: dict[str, dict[str, str]] = {
    "slack": {"display_name": "Slack", "category": "Communication"},
    "microsoft_teams": {"display_name": "Microsoft Teams", "category": "Communication"},
    "notion": {"display_name": "Notion", "category": "Productivity"},
    "linear": {"display_name": "Linear", "category": "Developer Tools"},
    "jira": {"display_name": "Jira", "category": "Developer Tools"},
    "figma": {"display_name": "Figma", "category": "Design & Creative"},
    "canva": {"display_name": "Canva", "category": "Design & Creative"},
    "dropbox": {"display_name": "Dropbox", "category": "Storage"},
    "supabase": {"display_name": "Supabase", "category": "Developer Tools"},
    "firebase": {"display_name": "Firebase", "category": "Developer Tools"},
    "zoho_crm": {"display_name": "Zoho CRM", "category": "CRM & Support"},
    "zoho_desk": {"display_name": "Zoho Desk", "category": "CRM & Support"},
}


def configure_connector(
    connector_id: str,
    config: dict[str, Any],
    *,
    team_id: Optional[str] = None,
    name: Optional[str] = None,
    description: Optional[str] = None,
) -> dict[str, Any]:
    """Persist credentials & config for any catalog or custom connector to integrations_store.json."""
    cid = (connector_id or "").strip()
    if not cid:
        raise HTTPException(status_code=400, detail="connector_id is required.")

    cfg = config if isinstance(config, dict) else {}
    api_token = str(cfg.get("api_token") or "").strip()
    base_url = str(cfg.get("base_url") or "").strip()
    domain = str(cfg.get("domain") or "").strip()
    email = str(cfg.get("email") or "").strip()
    extra = str(cfg.get("extra") or "").strip()

    is_custom = cid.startswith("custom_")
    if not api_token and not base_url:
        raise HTTPException(
            status_code=400,
            detail="Provide an API token or endpoint URL to connect this integration.",
        )
    if api_token and len(api_token) < 4:
        raise HTTPException(
            status_code=400,
            detail="Please enter a valid API Key or Access Token (at least 4 characters).",
        )

    now_iso = datetime.now(timezone.utc).isoformat()
    prev = _load_single_app_integration(cid)
    display_name = (
        str(name or "").strip()
        or str(cfg.get("name") or "").strip()
        or CATALOG_CONNECTOR_META.get(cid, {}).get("display_name")
        or ("GitHub" if cid == "github" else cid.replace("_", " ").title())
    )
    masked = mask_api_key(api_token) if api_token else (base_url[:36] if base_url else "Configured")
    stored_secret = _encrypt_secret_optional(api_token) if api_token else None

    safe_config = {
        k: v
        for k, v in {
            "base_url": base_url,
            "domain": domain,
            "email": email,
            "extra": extra,
        }.items()
        if v
    }

    row: dict[str, Any] = {
        "provider": cid,
        "connected": True,
        "api_key": stored_secret,
        "refresh_token": None,
        "masked_key": masked,
        "account_email": email or domain or base_url or masked,
        "synced_records": int(prev.get("synced_records") or 0),
        "last_synced_at": prev.get("last_synced_at"),
        "updated_at": now_iso,
        "config": safe_config,
    }
    if team_id:
        row["team_id"] = team_id
    if is_custom or name:
        row["name"] = display_name
    if description or cfg.get("description"):
        row["description"] = str(description or cfg.get("description") or "").strip()

    _upsert_app_integration_row(row)
    return {
        "provider": cid,
        "display_name": display_name,
        "connected": True,
        "masked_key": masked,
        "account_email": row["account_email"],
        "config": safe_config,
    }


def delete_connector_configuration(connector_id: str) -> dict[str, Any]:
    """Disconnect and cleanly remove stored credentials for any connector."""
    cid = (connector_id or "").strip()
    if not cid:
        raise HTTPException(status_code=400, detail="connector_id is required.")
    if cid in {"google_workspace", "github", "gmail", "google_drive", "google_calendar"}:
        return disconnect_api_key_provider(cid)
    delete_integration_state(cid)
    return {"provider": cid, "connected": False, "deleted": True}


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
    """Enable or disable an individual Google Workspace app (Gmail, Drive, Calendar, Docs, Sheets, Slides)."""
    all_supported = (*GOOGLE_WORKSPACE_APPS, *GOOGLE_DRIVE_SUB_APPS)
    if app_name not in all_supported:
        raise HTTPException(status_code=400, detail=f"Unsupported Google Workspace app '{app_name}'.")

    now_iso = datetime.now(timezone.utc).isoformat()
    prev_app = _load_single_app_integration(app_name)

    if app_name in GOOGLE_DRIVE_SUB_APPS:
        if not enabled:
            _upsert_app_integration_row(
                {
                    "provider": app_name,
                    "connected": False,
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
        drive_row = _load_single_app_integration("google_drive")
        has_creds = bool(
            gw_row.get("api_key")
            or gw_row.get("refresh_token")
            or drive_row.get("api_key")
            or drive_row.get("refresh_token")
        )
        if not has_creds:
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
                "updated_at": now_iso,
            }
        )
        return {
            "provider": app_name,
            "enabled": True,
            "connected": True,
            "requires_auth": False,
            "should_sync": False,
        }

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
        if app_name == "google_drive":
            for sub_app in GOOGLE_DRIVE_SUB_APPS:
                _upsert_app_integration_row({"provider": sub_app, "connected": False, "updated_at": now_iso})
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
    if app_name == "google_drive":
        for sub_app in GOOGLE_DRIVE_SUB_APPS:
            _upsert_app_integration_row({"provider": sub_app, "connected": True, "updated_at": now_iso})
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
        for sub_provider in ("google_workspace", *GOOGLE_WORKSPACE_APPS, *GOOGLE_DRIVE_SUB_APPS):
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
GOOGLE_DRIVE_SUB_APPS: tuple[str, ...] = ("google_docs", "google_sheets", "google_slides")
GOOGLE_DRIVE_SUB_APP_LABELS: dict[str, str] = {
    "google_docs": "Google Docs",
    "google_sheets": "Google Sheets",
    "google_slides": "Google Slides",
}
GOOGLE_DRIVE_SUB_APP_MIME_MAP: dict[str, str] = {
    "google_docs": "application/vnd.google-apps.document",
    "google_sheets": "application/vnd.google-apps.spreadsheet",
    "google_slides": "application/vnd.google-apps.presentation",
}


def _get_excluded_drive_mimes(persisted: Optional[dict[str, dict[str, Any]]] = None) -> set[str]:
    """Return native Google Drive MIME types disabled by Workspace sub-app toggles."""
    rows = persisted if persisted is not None else _load_all_app_integrations()
    return {
        mime
        for app_id, mime in GOOGLE_DRIVE_SUB_APP_MIME_MAP.items()
        if isinstance(rows.get(app_id), dict)
        and "connected" in rows[app_id]
        and not bool(rows[app_id].get("connected"))
    }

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

    explicit_google_redir = (os.getenv("GOOGLE_REDIRECT_URI") or os.getenv("GOOGLE_OAUTH_REDIRECT_URI") or "").strip()
    redirect_uri = (
        explicit_google_redir
        if (explicit_google_redir and provider in {"gmail", "google_workspace"})
        else f"{settings.BACKEND_URL}{spec['callback_path']}"
    )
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
    explicit_google_redir = (os.getenv("GOOGLE_REDIRECT_URI") or os.getenv("GOOGLE_OAUTH_REDIRECT_URI") or "").strip()
    redirect_uri = (
        explicit_google_redir
        if (explicit_google_redir and target_provider in {"gmail", "google_workspace"})
        else f"{settings.BACKEND_URL}{spec['callback_path']}"
    )
    token_bundle = exchange_google_code(code=code, code_verifier=None, redirect_uri=redirect_uri)
    access_token = str(token_bundle.get("access_token") or "")
    refresh_token = token_bundle.get("refresh_token")
    account_email = str(token_bundle.get("account_label") or "").strip()

    masked = account_email or mask_api_key(access_token)
    enc_access = _encrypt_secret_optional(access_token)
    enc_refresh = _encrypt_secret_optional(str(refresh_token)) if refresh_token else None
    now_iso = datetime.now(timezone.utc).isoformat()
    providers_to_save = (
        ("google_workspace", *GOOGLE_WORKSPACE_APPS, *GOOGLE_DRIVE_SUB_APPS)
        if target_provider == "google_workspace"
        else ("google_drive", *GOOGLE_DRIVE_SUB_APPS)
        if target_provider == "google_drive"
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
        sync_cfg: dict[str, Any] = {"limit": 50}
        if caps.provider == "google_drive":
            sync_cfg["excluded_mimes"] = sorted(_get_excluded_drive_mimes())
        live_res = connector.fetch_incremental(
            access_token=saved_key,
            sync_state=None,
            sync_config=sync_cfg,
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


def _extract_sender_query_term(question: str) -> str:
    """Extract a requested sender name, role, or email from phrases like 'from the director' or 'mail from X'."""
    import re
    q = (question or "").strip()
    m = re.search(
        r"\b(?:from|sent\s+by)\s+(?:the\s+|a\s+|an\s+|my\s+|our\s+)?([a-zA-Z0-9@._-]+(?:\s+[a-zA-Z0-9@._-]+)?)",
        q,
        flags=re.IGNORECASE,
    )
    if not m:
        return ""
    raw = m.group(1).strip()
    stop = {"about", "regarding", "on", "in", "at", "to", "for", "with", "yesterday", "today", "last", "latest"}
    parts = [p for p in raw.split() if p.lower() not in stop and p.lower() not in _GMAIL_SEARCH_FILLER]
    if not parts:
        return ""
    return " ".join(parts[:2])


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


def _find_github_credentials_row(team_id: Optional[str] = None) -> dict[str, Any]:
    """Find GitHub credentials for team_id first, falling back to any connected GitHub entry."""
    all_rows = _load_all_app_integrations()
    candidate_keys: list[str] = []
    if team_id:
        candidate_keys.extend([f"{team_id}:github", f"github:{team_id}"])
    candidate_keys.append("github")

    for key in candidate_keys:
        row = all_rows.get(key)
        if isinstance(row, dict) and row.get("connected") is not False and (row.get("api_key") or row.get("access_token")):
            return row

    for key, row in all_rows.items():
        if not isinstance(row, dict):
            continue
        if "github" in str(key).lower() and row.get("connected") is not False and (row.get("api_key") or row.get("access_token")):
            return row
    return {}


def _parse_github_next_link(link_header: str) -> Optional[str]:
    """Extract rel=\"next\" URL from GitHub REST API Link response header."""
    if not link_header:
        return None
    m = re.search(r'<([^>]+)>\s*;\s*rel="next"', link_header)
    return m.group(1) if m else None


def fetch_live_github_context(
    question: str,
    retrieval_query: str = "",
    history: Optional[list[dict[str, str]]] = None,
    team_id: Optional[str] = None,
) -> Optional[dict[str, Any]]:
    """Fetch live read-only GitHub profile, all accessible repos (paginated), and commits/issues/PRs."""
    row = _find_github_credentials_row(team_id=team_id)
    if not row:
        return None

    access_token = _decrypt_secret_optional(row.get("api_key") or row.get("access_token"))
    if not access_token:
        return None

    headers = {
        "Authorization": f"Bearer {access_token}",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
    }

    user_resp = http_request_with_retry(
        lambda: httpx.get("https://api.github.com/user", headers=headers, timeout=12.0)
    )
    if user_resp.status_code != 200:
        print(f"[GITHUB LIVE] /user -> HTTP {user_resp.status_code}")
        return None
    user_data = user_resp.json() if isinstance(user_resp.json(), dict) else {}
    login = str(user_data.get("login") or "").strip()

    repos: list[dict[str, Any]] = []
    seen_repo_ids: set[int] = set()
    next_url: Optional[str] = (
        "https://api.github.com/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member"
    )
    pages_fetched = 0
    while next_url and pages_fetched < 10:
        url_to_fetch = next_url
        r_resp = http_request_with_retry(
            lambda u=url_to_fetch: httpx.get(u, headers=headers, timeout=15.0)
        )
        if r_resp.status_code != 200:
            print(f"[GITHUB LIVE] repos page HTTP {r_resp.status_code}")
            break
        batch = r_resp.json()
        if not isinstance(batch, list):
            break
        for repo in batch:
            if not isinstance(repo, dict):
                continue
            rid = repo.get("id")
            if isinstance(rid, int) and rid not in seen_repo_ids:
                seen_repo_ids.add(rid)
                repos.append(repo)
        pages_fetched += 1
        next_url = _parse_github_next_link(str(r_resp.headers.get("Link") or r_resp.headers.get("link") or ""))

    print(f"[GITHUB LIVE] user={login or 'unknown'} -> {len(repos)} repos fetched")

    # Deterministic Python counting before calling Gemini
    total_repos = len(repos)
    login_lower = login.lower()
    owned_list = [
        r for r in repos if str((r.get("owner") or {}).get("login") or "").lower() == login_lower
    ] if login_lower else repos
    owned_repos = len(owned_list)
    collaborator_repos = max(0, total_repos - owned_repos)
    public_count = sum(1 for r in repos if not bool(r.get("private")))
    private_count = sum(1 for r in repos if bool(r.get("private")))
    owned_public = sum(1 for r in owned_list if not bool(r.get("private")))
    owned_private = sum(1 for r in owned_list if bool(r.get("private")))
    fork_count = sum(1 for r in repos if bool(r.get("fork")))

    repo_summaries: list[dict[str, Any]] = []
    for r in repos:
        repo_summaries.append(
            {
                "name": str(r.get("name") or ""),
                "full_name": str(r.get("full_name") or r.get("name") or ""),
                "visibility": "private" if r.get("private") else "public",
                "owner": str((r.get("owner") or {}).get("login") or login),
                "owned_by_user": str((r.get("owner") or {}).get("login") or "").lower() == login_lower,
                "language": str(r.get("language") or "Unknown"),
                "updated_at": str(r.get("pushed_at") or r.get("updated_at") or "")[:10],
                "description": normalize_whitespace(str(r.get("description") or ""))[:140],
                "html_url": str(r.get("html_url") or ""),
                "fork": bool(r.get("fork")),
                "stars": int(r.get("stargazers_count") or 0),
                "open_issues": int(r.get("open_issues_count") or 0),
            }
        )

    hist_text = " ".join(str(h.get("question") or "") for h in (history or [])[-2:])
    combined_lower = f"{question} {retrieval_query} {hist_text}".lower()
    combined_tokens = set(re.findall(r"[a-z0-9_.-]+", combined_lower))

    wants_commits = bool(combined_tokens.intersection({"commit", "commits", "committed", "pushed", "changelog"}))
    wants_issues_prs = bool(
        combined_tokens.intersection({"issue", "issues", "pr", "prs", "pull"})
        or "pull request" in combined_lower
    )

    # Match explicit repo name if present in question/history
    matched_repos: list[dict[str, Any]] = []
    for r in repo_summaries:
        short = r["name"].lower()
        full = r["full_name"].lower()
        if (len(full) >= 3 and full in combined_lower) or (len(short) >= 3 and re.search(rf"\b{re.escape(short)}\b", combined_lower)):
            matched_repos.append(r)

    commits_by_repo: dict[str, list[dict[str, str]]] = {}
    issues_by_repo: dict[str, list[dict[str, str]]] = {}
    if wants_commits or wants_issues_prs:
        target_repos = matched_repos[:3] if matched_repos else repo_summaries[:3]
        for r in target_repos:
            full_name = r["full_name"]
            if not full_name:
                continue
            if wants_commits:
                c_resp = http_request_with_retry(
                    lambda fn=full_name: httpx.get(
                        f"https://api.github.com/repos/{fn}/commits",
                        headers=headers,
                        params={"per_page": 10},
                        timeout=12.0,
                    )
                )
                if c_resp.status_code == 200 and isinstance(c_resp.json(), list):
                    commits_by_repo[full_name] = [
                        {
                            "sha": str(c.get("sha") or "")[:7],
                            "message": normalize_whitespace(str(((c.get("commit") or {}).get("message") or "").splitlines()[0]))[:140],
                            "author": str((((c.get("commit") or {}).get("author") or {}).get("name")) or ((c.get("author") or {}).get("login")) or "unknown"),
                            "date": str((((c.get("commit") or {}).get("author") or {}).get("date")) or "")[:10],
                            "url": str(c.get("html_url") or r["html_url"]),
                        }
                        for c in c_resp.json()[:10]
                        if isinstance(c, dict)
                    ]
            if wants_issues_prs:
                i_resp = http_request_with_retry(
                    lambda fn=full_name: httpx.get(
                        f"https://api.github.com/repos/{fn}/issues",
                        headers=headers,
                        params={"state": "all", "per_page": 10},
                        timeout=12.0,
                    )
                )
                if i_resp.status_code == 200 and isinstance(i_resp.json(), list):
                    issues_by_repo[full_name] = [
                        {
                            "number": str(it.get("number") or ""),
                            "kind": "PR" if "pull_request" in it else "Issue",
                            "state": str(it.get("state") or "open"),
                            "title": normalize_whitespace(str(it.get("title") or ""))[:140],
                            "author": str((it.get("user") or {}).get("login") or "unknown"),
                            "updated_at": str(it.get("updated_at") or "")[:10],
                            "url": str(it.get("html_url") or r["html_url"]),
                        }
                        for it in i_resp.json()[:10]
                        if isinstance(it, dict)
                    ]

    return {
        "user": {
            "login": login or str(row.get("account_email") or "").lstrip("@") or "github-user",
            "name": str(user_data.get("name") or ""),
            "html_url": str(user_data.get("html_url") or (f"https://github.com/{login}" if login else "https://github.com")),
            "api_public_repos": int(user_data.get("public_repos") or public_count),
            "api_total_private_repos": int(user_data.get("total_private_repos") or private_count),
        },
        "counts": {
            "total_repos": total_repos,
            "owned_repos": owned_repos,
            "collaborator_repos": collaborator_repos,
            "public_count": public_count,
            "private_count": private_count,
            "owned_public": owned_public,
            "owned_private": owned_private,
            "fork_count": fork_count,
        },
        "repos": repo_summaries,
        "matched_repos": [r["full_name"] for r in matched_repos[:5]],
        "commits_by_repo": commits_by_repo,
        "issues_by_repo": issues_by_repo,
    }


def search_live_gmail_messages(question: str, max_results: int = 6, team_id: Optional[str] = None) -> list[dict[str, Any]]:
    """Run a live read-only Gmail API search (`users/me/messages?q=...`), prioritizing exact From: matches."""
    query = extract_gmail_search_query(question)
    sender_term = _extract_sender_query_term(question)
    if not query and not sender_term:
        return []

    persisted_rows = _load_all_app_integrations()
    drive_row = persisted_rows.get("google_drive")
    if isinstance(drive_row, dict) and "connected" in drive_row and not bool(drive_row.get("connected")):
        return []
    excluded_mimes = _get_excluded_drive_mimes(persisted_rows)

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

    def _list_messages(tok: str, q_str: str) -> httpx.Response:
        return http_request_with_retry(
            lambda: httpx.get(
                f"{GMAIL_API_BASE}/messages",
                headers={"Authorization": f"Bearer {tok}", "Accept": "application/json"},
                params={"q": q_str, "maxResults": max_results},
                timeout=12.0,
            )
        )

    def _list_with_refresh(q_str: str) -> list[dict[str, Any]]:
        nonlocal access_token
        r = _list_messages(access_token, q_str)
        if r.status_code == 401 and refresh_token:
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
                r = _list_messages(access_token, q_str)
            except Exception as exc:
                print(f'[GMAIL LIVE] q="{q_str}" -> 401 refresh error: {exc}')
                return []
        if r.status_code != 200:
            print(f'[GMAIL LIVE] q="{q_str}" -> HTTP {r.status_code}')
            return []
        return (r.json().get("messages") or [])[:max_results]

    refs: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    if sender_term:
        from_q = f"from:{sender_term}" if " " not in sender_term else f'from:("{sender_term}")'
        for ref in _list_with_refresh(from_q):
            mid = str(ref.get("id") or "")
            if mid and mid not in seen_ids:
                seen_ids.add(mid)
                refs.append(ref)
        if len(refs) < 2 and query:
            for ref in _list_with_refresh(query):
                mid = str(ref.get("id") or "")
                if mid and mid not in seen_ids:
                    seen_ids.add(mid)
                    refs.append(ref)
    elif query:
        refs = _list_with_refresh(query)

    refs = refs[:max_results]
    sender_tokens = [t.lower() for t in sender_term.split() if len(t) >= 2] if sender_term else []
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
        sender_lower = sender.lower()
        sender_match = 1 if (sender_tokens and all(tok in sender_lower for tok in sender_tokens)) else 0
        results.append(
            {
                "message_id": mid,
                "thread_id": tid,
                "sender": sender,
                "subject": subject,
                "date": date_str,
                "internal_ts": internal_ts,
                "sender_match": sender_match,
                "body": clean_body or subject,
                "source_url": f"https://mail.google.com/mail/u/0/#all/{mid}",
            }
        )

    if sender_tokens and any(item.get("sender_match") == 1 for item in results):
        results = [item for item in results if item.get("sender_match") == 1]

    results.sort(key=lambda item: (int(item.get("sender_match") or 0), int(item.get("internal_ts") or 0)), reverse=True)
    print(f'[GMAIL LIVE] q="{query}" sender="{sender_term}" -> found {len(results)} emails')
    return results


_DRIVE_API_BASE = "https://www.googleapis.com/drive/v3"

_DRIVE_QUERY_STOPWORDS = {
    "a", "about", "all", "an", "and", "any", "are", "as", "at", "be", "bro", "bruh", "by",
    "can", "check", "column", "could", "count", "did", "do", "doc", "docs", "document",
    "documents", "does", "drive", "entered", "event", "events", "excel", "file", "files",
    "find", "for", "from", "get", "give", "google", "had", "has", "have", "hey", "hi",
    "how", "i", "in", "into", "is", "it", "list", "many", "me", "me", "my", "no", "number",
    "of", "on", "or", "participate", "participated", "participating", "please", "regarding",
    "row", "rows", "shared", "sheet", "sheets", "show", "spreadsheet", "spreadsheets",
    "status", "tell", "that", "the", "there", "this", "to", "total", "was", "were", "what",
    "when", "where", "which", "who", "with", "would", "xlsx", "you", "your",
}

_DRIVE_DOC_HINT_WORDS = {
    "participation", "achievement", "achievements", "certificate", "certificates",
    "attendance", "student", "students", "winners", "results", "register", "tracker",
    "budget", "roster", "report", "schedule", "notes", "policy", "spec", "minutes",
}


def _normalize_name_token(token: str) -> str:
    """Normalize a name token cleanly and map common phonetic variants (e.g. shri <-> sri)."""
    clean = re.sub(r"[^a-z0-9]", "", (token or "").lower())
    if clean in {"shri", "shree", "sree", "shrih"}:
        return "sri"
    return clean


def _escape_drive_q(term: str) -> str:
    return (term or "").replace("\\", "\\\\").replace("'", "\\'")


_READABLE_DRIVE_MIMES = {
    "application/vnd.google-apps.spreadsheet",
    "application/vnd.google-apps.document",
    "application/vnd.google-apps.presentation",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/pdf",
    "text/csv",
    "text/plain",
    "text/markdown",
}


def _extract_drive_keywords(question: str, retrieval_query: str = "", history: Optional[list[dict[str, str]]] = None) -> tuple[list[str], list[str], list[str]]:
    """Extract (search_keywords, entity_tokens, doc_stems) across current query and recent history."""
    hist_user_texts = " ".join(str(h.get("question") or "") for h in (history or [])[-3:])
    combined = f"{question} {retrieval_query} {hist_user_texts}".strip()
    raw_tokens = re.findall(r"[a-zA-Z0-9@._-]+", combined)

    search_keywords: list[str] = []
    seen_kw: set[str] = set()
    doc_stems: list[str] = []
    seen_stems: set[str] = set()

    for tok in raw_tokens:
        low = tok.lower()
        if len(low) < 2:
            continue
        if low.startswith(("participat", "achiev", "certif", "attend", "hackath", "intern", "nptel", "mark", "fee", "event", "list", "roster", "budget", "report")):
            stem = low[:7] if len(low) >= 7 else low
            if low.startswith("participat"):
                stem = "participat"
            elif low.startswith("achiev"):
                stem = "achiev"
            elif low.startswith("certif"):
                stem = "certif"
            if stem not in seen_stems:
                seen_stems.add(stem)
                doc_stems.append(stem)
        if low in _DRIVE_QUERY_STOPWORDS:
            continue
        if low not in seen_kw:
            seen_kw.add(low)
            search_keywords.append(low)

    # Extract entity/person tokens, preferring the question first and falling back to history
    entity_source = question or ""
    q_nonstop = [
        t for t in re.findall(r"[a-zA-Z0-9@._-]+", entity_source)
        if len(t) >= 2 and t.lower() not in _DRIVE_QUERY_STOPWORDS and t.lower() not in _DRIVE_DOC_HINT_WORDS
    ]
    if not q_nonstop and hist_user_texts:
        q_nonstop = [
            t for t in re.findall(r"[a-zA-Z0-9@._-]+", hist_user_texts)
            if len(t) >= 2 and t.lower() not in _DRIVE_QUERY_STOPWORDS and t.lower() not in _DRIVE_DOC_HINT_WORDS
        ]

    entity_tokens: list[str] = []
    seen_ent: set[str] = set()
    for tok in q_nonstop:
        norm = _normalize_name_token(tok)
        if len(norm) >= 2 and norm not in seen_ent:
            seen_ent.add(norm)
            entity_tokens.append(norm)

    return search_keywords[:8], entity_tokens[:4], doc_stems[:6]


def _parse_sheet_grid(grid: list[list[str]], tab_name: str) -> dict[str, Any]:
    """Detect header row cleanly even below banner rows and return structured rows."""
    non_empty: list[tuple[int, list[str]]] = []
    for r_idx, row in enumerate(grid, start=1):
        cells = [normalize_whitespace(str(c)) if c is not None else "" for c in row]
        while cells and not cells[-1]:
            cells.pop()
        if any(cells):
            non_empty.append((r_idx, cells))

    if not non_empty:
        return {"tab_name": tab_name, "headers": [], "rows": []}

    # Choose best header row among first 6 non-empty rows (most non-empty non-numeric cells)
    best_pos = 0
    best_score = -1
    for pos, (_, cells) in enumerate(non_empty[:6]):
        non_empty_cells = [c for c in cells if c]
        alpha_cells = [c for c in non_empty_cells if any(ch.isalpha() for ch in c)]
        score = len(alpha_cells) * 2 + len(non_empty_cells)
        if score > best_score:
            best_score = score
            best_pos = pos

    _, raw_headers = non_empty[best_pos]
    headers: list[str] = []
    seen_h: dict[str, int] = {}
    for idx, h in enumerate(raw_headers):
        label = h or f"Col_{idx + 1}"
        count = seen_h.get(label, 0)
        seen_h[label] = count + 1
        headers.append(f"{label}_{count + 1}" if count else label)

    rows: list[dict[str, Any]] = []
    for row_num, cells in non_empty[best_pos + 1 :]:
        # Skip repeated header rows
        if cells[: len(raw_headers)] == raw_headers:
            continue
        by_col: dict[str, str] = {}
        for idx, val in enumerate(cells):
            if not val:
                continue
            col_name = headers[idx] if idx < len(headers) else f"Col_{idx + 1}"
            by_col[col_name] = val
        if by_col:
            rows.append({"row_num": row_num, "cells": cells, "by_col": by_col})

    return {"tab_name": tab_name, "headers": headers, "rows": rows}


def _parse_xlsx_bytes(content_bytes: bytes) -> list[dict[str, Any]]:
    """Parse all sheet tabs of an Excel workbook with openpyxl."""
    import io
    import openpyxl

    wb = openpyxl.load_workbook(io.BytesIO(content_bytes), data_only=True, read_only=True)
    tabs: list[dict[str, Any]] = []
    try:
        for sheet_name in wb.sheetnames:
            ws = wb[sheet_name]
            grid: list[list[str]] = []
            for row in ws.iter_rows(values_only=True):
                grid.append(["" if v is None else str(v) for v in row])
            parsed = _parse_sheet_grid(grid, sheet_name)
            if parsed["rows"]:
                tabs.append(parsed)
    finally:
        wb.close()
    return tabs


def _parse_csv_bytes(content_bytes: bytes, tab_name: str = "Sheet1") -> list[dict[str, Any]]:
    """Parse CSV bytes via Python csv module as fallback for spreadsheets."""
    import csv
    import io

    text = content_bytes.decode("utf-8-sig", errors="replace")
    reader = csv.reader(io.StringIO(text))
    grid = [list(r) for r in reader]
    parsed = _parse_sheet_grid(grid, tab_name)
    return [parsed] if parsed["rows"] else []


def _format_tabs_preview(tabs: list[dict[str, Any]], max_chars: int = 2400) -> str:
    """Render a compact readable text preview of spreadsheet tabs."""
    lines: list[str] = []
    for tab in tabs:
        lines.append(f"[Tab: {tab['tab_name']} | Columns: {', '.join(tab['headers'])}]")
        for r in tab["rows"][:25]:
            pairs = " | ".join(f"{k}: {v}" for k, v in r["by_col"].items())
            lines.append(f"Row {r['row_num']} | {pairs}")
        if len("\n".join(lines)) >= max_chars:
            break
    return "\n".join(lines)[:max_chars]


def _read_drive_file_content(
    file_meta: dict[str, Any],
    access_token: str,
    refresh_token: str,
    cred_row: dict[str, Any],
) -> tuple[dict[str, Any], str]:
    """Download/export a Drive file cleanly, auto-refreshing 401 tokens."""
    fid = str(file_meta.get("id") or "")
    name = str(file_meta.get("name") or "Untitled File")
    mime = str(file_meta.get("mimeType") or "")
    cur_token = access_token

    def _get_with_refresh(url: str, params: dict[str, str]) -> httpx.Response:
        nonlocal cur_token
        resp = http_request_with_retry(
            lambda: httpx.get(
                url,
                headers={"Authorization": f"Bearer {cur_token}"},
                params=params,
                timeout=20.0,
            )
        )
        if resp.status_code == 401 and refresh_token:
            try:
                refreshed = refresh_google_access_token(refresh_token=refresh_token)
                cur_token = str(refreshed.get("access_token") or cur_token)
                _upsert_app_integration_row(
                    {
                        **cred_row,
                        "provider": cred_row.get("provider") or "google_workspace",
                        "api_key": _encrypt_secret_optional(cur_token),
                        "updated_at": datetime.now(timezone.utc).isoformat(),
                    }
                )
                resp = http_request_with_retry(
                    lambda: httpx.get(
                        url,
                        headers={"Authorization": f"Bearer {cur_token}"},
                        params=params,
                        timeout=20.0,
                    )
                )
            except Exception:
                pass
        return resp

    is_google_sheet = mime == "application/vnd.google-apps.spreadsheet"
    is_xlsx = (
        mime == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        or name.lower().endswith(".xlsx")
    )
    is_csv = mime == "text/csv" or name.lower().endswith(".csv")
    is_google_doc = mime == "application/vnd.google-apps.document"
    is_google_slide = mime == "application/vnd.google-apps.presentation"

    tabs: list[dict[str, Any]] = []
    text_content = ""
    kind = "document"

    if is_google_sheet:
        kind = "spreadsheet"
        xlsx_resp = _get_with_refresh(
            f"{_DRIVE_API_BASE}/files/{fid}/export",
            {"mimeType": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"},
        )
        if xlsx_resp.status_code == 200 and xlsx_resp.content:
            try:
                tabs = _parse_xlsx_bytes(xlsx_resp.content)
            except Exception:
                tabs = []
        if not tabs:
            csv_resp = _get_with_refresh(
                f"{_DRIVE_API_BASE}/files/{fid}/export",
                {"mimeType": "text/csv"},
            )
            if csv_resp.status_code == 200 and csv_resp.content:
                tabs = _parse_csv_bytes(csv_resp.content, name)
        text_content = _format_tabs_preview(tabs)
    elif is_xlsx:
        kind = "spreadsheet"
        dl_resp = _get_with_refresh(f"{_DRIVE_API_BASE}/files/{fid}", {"alt": "media"})
        if dl_resp.status_code == 200 and dl_resp.content:
            try:
                tabs = _parse_xlsx_bytes(dl_resp.content)
            except Exception:
                tabs = []
        text_content = _format_tabs_preview(tabs)
    elif is_csv:
        kind = "spreadsheet"
        dl_resp = _get_with_refresh(f"{_DRIVE_API_BASE}/files/{fid}", {"alt": "media"})
        if dl_resp.status_code == 200 and dl_resp.content:
            tabs = _parse_csv_bytes(dl_resp.content, name)
        text_content = _format_tabs_preview(tabs)
    elif is_google_doc or is_google_slide:
        exp_resp = _get_with_refresh(
            f"{_DRIVE_API_BASE}/files/{fid}/export",
            {"mimeType": "text/plain"},
        )
        if exp_resp.status_code == 200:
            text_content = normalize_whitespace(exp_resp.text)[:3000]
    else:
        dl_resp = _get_with_refresh(f"{_DRIVE_API_BASE}/files/{fid}", {"alt": "media"})
        if dl_resp.status_code == 200 and dl_resp.content and len(dl_resp.content) <= 6 * 1024 * 1024:
            try:
                from backend.ingest import extract_pages_from_upload

                pages = extract_pages_from_upload(name, mime or "text/plain", dl_resp.content)
                text_content = normalize_whitespace("\n\n".join(txt for _, txt in pages))[:3000]
            except Exception:
                pass

    owners = file_meta.get("owners") or []
    owner_names = ", ".join(
        str(o.get("displayName") or o.get("emailAddress") or "")
        for o in owners
        if isinstance(o, dict) and (o.get("displayName") or o.get("emailAddress"))
    ) or "Google Drive"

    return {
        "file_id": fid,
        "name": name,
        "mime_type": mime,
        "kind": kind,
        "modified_time": str(file_meta.get("modifiedTime") or ""),
        "source_url": str(file_meta.get("webViewLink") or f"https://drive.google.com/file/d/{fid}/view"),
        "owner": owner_names,
        "tabs": tabs,
        "text": text_content,
    }, cur_token


def analyze_spreadsheet_for_query(
    tabs: list[dict[str, Any]],
    question: str,
    entity_tokens: Optional[list[str]] = None,
) -> dict[str, Any]:
    """Deterministically inspect every row across all tabs, returning exact counts and status breakdowns."""
    targets = [t for t in (entity_tokens or []) if len(t) >= 2]
    all_rows: list[tuple[str, list[str], dict[str, Any]]] = []
    for tab in tabs:
        for r in tab.get("rows") or []:
            all_rows.append((str(tab.get("tab_name") or "Sheet1"), tab.get("headers") or [], r))

    def _row_norm_tokens(r: dict[str, Any]) -> list[str]:
        raw = " ".join(str(v) for v in (r.get("by_col") or {}).values())
        return [_normalize_name_token(t) for t in re.findall(r"[a-zA-Z0-9]+", raw) if _normalize_name_token(t)]

    matched: list[tuple[str, list[str], dict[str, Any]]] = []
    if targets:
        # First pass: rows containing ALL target entity tokens (ignoring 1-char initials in the sheet)
        for tab_name, headers, r in all_rows:
            r_tokens = set(_row_norm_tokens(r))
            if all(t in r_tokens or any(t in rt for rt in r_tokens if len(rt) >= 3) for t in targets):
                matched.append((tab_name, headers, r))
        # Forgiving fallback: if 0 full-phrase matches and multi-token target, match strongest non-honorific token (e.g. 'kavin')
        if not matched and len(targets) > 1:
            strongest = max((t for t in targets if t != "sri"), key=len, default=targets[-1])
            if len(strongest) >= 3:
                for tab_name, headers, r in all_rows:
                    r_tokens = set(_row_norm_tokens(r))
                    if strongest in r_tokens or any(strongest in rt for rt in r_tokens):
                        matched.append((tab_name, headers, r))
    else:
        matched = all_rows

    # Detect the Status / Result / Achievement column cleanly
    status_priority_words = ("status", "result", "achievement", "outcome", "position", "award", "prize", "remarks", "category")
    known_status_vals = {"participated", "finalist", "winner", "runner", "1st", "2nd", "3rd", "submitted", "completed", "selected"}

    status_breakdown: dict[str, int] = {}
    formatted_rows: list[str] = []

    for tab_name, headers, r in matched:
        by_col: dict[str, str] = r.get("by_col") or {}
        status_col: Optional[str] = None
        for pri in status_priority_words:
            for col in by_col.keys():
                if pri in col.lower():
                    status_col = col
                    break
            if status_col:
                break

        if not status_col:
            for col, val in by_col.items():
                val_low = val.lower()
                if any(sv in val_low for sv in known_status_vals):
                    status_col = col
                    break

        status_val = normalize_whitespace(by_col.get(status_col, "")) if status_col else "(Unspecified)"
        if not status_val:
            status_val = "(Unspecified)"
        status_breakdown[status_val] = status_breakdown.get(status_val, 0) + 1

        row_summary = " | ".join(f"{k}: {v}" for k, v in by_col.items())
        formatted_rows.append(f"[{tab_name}] Row {r['row_num']} | {row_summary}")

    breakdown_lines = [f"- {k}: {v}" for k, v in sorted(status_breakdown.items(), key=lambda kv: (-kv[1], kv[0]))]
    q_low = (question or "").lower()
    specific_status_notes: list[str] = []
    if "participat" in q_low and status_breakdown:
        exact_participated = sum(v for k, v in status_breakdown.items() if k.strip().lower() == "participated")
        other_awards = sum(v for k, v in status_breakdown.items() if k.strip().lower() != "participated")
        specific_status_notes.append(
            f'Rows explicitly marked "Participated": {exact_participated} (plus {other_awards} with other statuses such as finalist/winner/submitted).'
        )

    target_label = " ".join(entity_tokens or []) or "all rows"
    summary_parts = [
        f"VERIFIED PYTHON TABLE ANALYSIS (target filter: {target_label}):",
        f"- total_matching_rows: {len(matched)}",
        "- status_breakdown:\n" + ("\n".join(breakdown_lines) if breakdown_lines else "- None"),
    ]
    if specific_status_notes:
        summary_parts.extend(specific_status_notes)
    if formatted_rows:
        summary_parts.append("- matched_rows (full verified list):\n" + "\n".join(formatted_rows[:60]))
        if len(formatted_rows) > 60:
            summary_parts.append(f"... ({len(formatted_rows) - 60} additional matching rows omitted for length)")

    return {
        "total_matching_rows": len(matched),
        "status_breakdown": status_breakdown,
        "matched_rows": formatted_rows,
        "summary_text": "\n".join(summary_parts),
    }


def search_live_drive_files(
    question: str,
    retrieval_query: str = "",
    history: Optional[list[dict[str, str]]] = None,
    max_results: int = 3,
    team_id: Optional[str] = None,
) -> list[dict[str, Any]]:
    """Search Google Drive (My Drive + Shared with me) and parse Sheets/XLSX/Docs cleanly."""
    search_keywords, entity_tokens, doc_stems = _extract_drive_keywords(
        question, retrieval_query=retrieval_query, history=history
    )
    if not search_keywords and not entity_tokens and not doc_stems:
        return []

    persisted_rows = _load_all_app_integrations()
    drive_row = persisted_rows.get("google_drive")
    if isinstance(drive_row, dict) and "connected" in drive_row and not bool(drive_row.get("connected")):
        return []
    excluded_mimes = _get_excluded_drive_mimes(persisted_rows)

    row = _find_google_credentials_row(team_id=team_id)
    if not row:
        print('[DRIVE LIVE] q="" -> no Google/Drive credentials found')
        return []

    access_token = _decrypt_secret_optional(row.get("api_key"))
    refresh_token = _decrypt_secret_optional(row.get("refresh_token"))
    if not access_token and not refresh_token:
        return []

    if refresh_token and not access_token:
        try:
            refreshed = refresh_google_access_token(refresh_token=refresh_token)
            access_token = str(refreshed.get("access_token") or "")
        except Exception:
            return []

    def _query_drive(q_str: str, page_size: int = 20) -> list[dict[str, Any]]:
        nonlocal access_token
        params = {
            "q": q_str,
            "pageSize": str(page_size),
            "includeItemsFromAllDrives": "true",
            "supportsAllDrives": "true",
            "corpora": "allDrives",
            "fields": "files(id,name,mimeType,size,modifiedTime,webViewLink,owners)",
            "orderBy": "modifiedTime desc",
        }
        resp = http_request_with_retry(
            lambda: httpx.get(
                f"{_DRIVE_API_BASE}/files",
                headers={"Authorization": f"Bearer {access_token}", "Accept": "application/json"},
                params=params,
                timeout=15.0,
            )
        )
        if resp.status_code == 401 and refresh_token:
            try:
                refreshed = refresh_google_access_token(refresh_token=refresh_token)
                access_token = str(refreshed.get("access_token") or access_token)
                _upsert_app_integration_row(
                    {
                        **row,
                        "provider": row.get("provider") or "google_workspace",
                        "api_key": _encrypt_secret_optional(access_token),
                        "updated_at": datetime.now(timezone.utc).isoformat(),
                    }
                )
                resp = http_request_with_retry(
                    lambda: httpx.get(
                        f"{_DRIVE_API_BASE}/files",
                        headers={"Authorization": f"Bearer {access_token}", "Accept": "application/json"},
                        params=params,
                        timeout=15.0,
                    )
                )
            except Exception:
                return []
        if resp.status_code != 200:
            print(f'[DRIVE LIVE] q="{q_str}" -> HTTP {resp.status_code}')
            return []
        files = resp.json().get("files") or []
        print(f'[DRIVE LIVE] q="{q_str}" -> found {len(files)} files')
        return files

    base_filter = "trashed = false and mimeType != 'application/vnd.google-apps.folder'"
    raw_files: list[dict[str, Any]] = []
    seen_file_ids: set[str] = set()

    def _merge_drive_files(items: list[dict[str, Any]]) -> None:
        for item in items:
            fid = str(item.get("id") or "")
            if str(item.get("mimeType") or "") in excluded_mimes:
                continue
            if fid and fid not in seen_file_ids:
                seen_file_ids.add(fid)
                raw_files.append(item)

    # 1. Targeted filename search FIRST so matching spreadsheets (even older than top 20 recent files) are never crowded out
    name_terms = list(dict.fromkeys(doc_stems[:4] + search_keywords[:4]))
    if name_terms:
        name_clauses = [f"name contains '{_escape_drive_q(t)}'" for t in name_terms if t != "events"]
        if name_clauses:
            _merge_drive_files(_query_drive(f"{base_filter} and ({' or '.join(name_clauses)})", page_size=15))

    # 2. Supplement with fullText search for entity/person terms if needed
    fulltext_terms = [t for t in search_keywords[:4] if t not in {"events", "event", "list", "files"}]
    if len(raw_files) < 5 and fulltext_terms:
        ft_clauses = [f"fullText contains '{_escape_drive_q(t)}'" for t in fulltext_terms]
        _merge_drive_files(_query_drive(f"{base_filter} and ({' or '.join(ft_clauses)})", page_size=15))

    if not raw_files:
        recent_files = _query_drive(base_filter, page_size=25)
        norm_targets = set(entity_tokens) | {_normalize_name_token(k) for k in search_keywords if _normalize_name_token(k)}
        for f in recent_files:
            fname = str(f.get("name") or "").lower()
            fnorms = {_normalize_name_token(t) for t in re.findall(r"[a-zA-Z0-9]+", fname)}
            if any(t in fname for t in search_keywords + doc_stems) or bool(fnorms.intersection(norm_targets)):
                _merge_drive_files([f])

    if not raw_files:
        return []

    # Filter out non-document binaries (videos, audio, images, oversized blobs > 8 MB) BEFORE downloading
    scored: list[tuple[int, dict[str, Any]]] = []
    for f in raw_files:
        fname = str(f.get("name") or "").lower()
        mime = str(f.get("mimeType") or "")
        size_bytes = int(f.get("size") or 0)
        if mime in excluded_mimes:
            continue
        is_supported_ext = fname.endswith((".xlsx", ".csv", ".pdf", ".docx", ".txt", ".md"))
        if mime not in _READABLE_DRIVE_MIMES and not is_supported_ext:
            continue
        if size_bytes > 8 * 1024 * 1024 and not mime.startswith("application/vnd.google-apps."):
            continue

        score = 0
        for stem in doc_stems:
            if stem != "events" and stem in fname:
                score += 8
        for kw in search_keywords:
            if kw in fname:
                score += 5
        if mime in {
            "application/vnd.google-apps.spreadsheet",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "text/csv",
        } or fname.endswith((".xlsx", ".csv")):
            score += 4
        elif mime == "application/vnd.google-apps.document":
            score += 2
        elif mime == "application/pdf":
            score -= 1  # Prefer fast spreadsheets/docs over heavy PDFs when counting/listing
        scored.append((score, f))

    scored.sort(key=lambda item: (item[0], str(item[1].get("modifiedTime") or "")), reverse=True)

    results: list[dict[str, Any]] = []
    for _, fmeta in scored[: max_results + 2]:
        # Skip slow PDF downloads once we already found a spreadsheet with matching rows
        if (
            str(fmeta.get("mimeType") or "") == "application/pdf"
            and any(isinstance(r.get("analysis"), dict) and r["analysis"].get("total_matching_rows", 0) > 0 for r in results)
        ):
            continue
        parsed, access_token = _read_drive_file_content(fmeta, access_token, refresh_token, row)
        if parsed["kind"] == "spreadsheet" and parsed["tabs"]:
            analysis = analyze_spreadsheet_for_query(
                parsed["tabs"],
                question=question,
                entity_tokens=entity_tokens,
            )
            parsed["analysis"] = analysis
        else:
            parsed["analysis"] = None
        results.append(parsed)
        if (
            entity_tokens
            and isinstance(parsed.get("analysis"), dict)
            and parsed["analysis"].get("total_matching_rows", 0) > 0
            and len(results) >= 2
        ):
            break

    results.sort(
        key=lambda r: (
            1 if (isinstance(r.get("analysis"), dict) and r["analysis"].get("total_matching_rows", 0) > 0) else 0,
            str(r.get("modified_time") or ""),
        ),
        reverse=True,
    )
    return results[:max_results]

