"""Integration lifecycle, OAuth PKCE state management, encrypted credential persistence & token refresh."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import secrets
from typing import Any, Optional

from fastapi import HTTPException, status

from backend.config import get_settings
from backend.db import get_supabase_client, require_supabase_client
from backend.db_compat import is_missing_relation_or_column, safe_select_all
from backend.integrations.base import ConnectorError
from backend.integrations.registry import get_connector, list_connectors
from backend.security.auth import WorkspaceContext, ensure_workspace_record, get_signing_secret
from backend.security.crypto import (
    CryptoConfigurationError,
    decrypt_secret,
    encrypt_secret,
    generate_pkce_pair,
    sign_payload,
    verify_signed_payload,
)

OAUTH_STATE_TTL_SECONDS = 600


def _ensure_crypto_and_db() -> tuple[Any, str]:
    settings = get_settings()
    if not settings.token_encryption_configured:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "INTEGRATION_TOKEN_ENCRYPTION_KEY is missing or too short. "
                "Generate a 32-byte Fernet key in `.env` before storing OAuth credentials."
            ),
        )
    return require_supabase_client(), settings.INTEGRATION_TOKEN_ENCRYPTION_KEY


def get_workspace_integrations_overview(ctx: WorkspaceContext) -> dict[str, Any]:
    """Return all 7 connectors with live readiness, sync status, jobs, and alert summary."""
    supabase = get_supabase_client()
    settings = get_settings()

    integrations_by_provider: dict[str, dict[str, Any]] = {}
    sync_states_by_provider: dict[str, dict[str, Any]] = {}
    migration_ready = True
    recent_jobs: list[dict[str, Any]] = []
    synced_records_count = 0
    open_alerts_count = 0

    if supabase and ctx.authenticated:
        ensure_workspace_record(ctx)
        rows, ok_int = safe_select_all(
            supabase, "integrations", filters={"workspace_id": ctx.workspace_id}
        )
        migration_ready = migration_ready and ok_int
        for row in rows:
            integrations_by_provider[str(row.get("provider"))] = row

        states, ok_state = safe_select_all(
            supabase, "sync_state", filters={"workspace_id": ctx.workspace_id}
        )
        migration_ready = migration_ready and ok_state
        for st in states:
            sync_states_by_provider[str(st.get("provider"))] = st

        jobs, ok_jobs = safe_select_all(
            supabase,
            "sync_jobs",
            filters={"workspace_id": ctx.workspace_id},
            order_desc_col="started_at",
            limit=12,
        )
        migration_ready = migration_ready and ok_jobs
        recent_jobs = jobs

        recs, ok_recs = safe_select_all(
            supabase, "source_records", filters={"workspace_id": ctx.workspace_id, "deleted_at": None}
        )
        migration_ready = migration_ready and ok_recs
        synced_records_count = len(recs)

        alerts, ok_alerts = safe_select_all(
            supabase, "radar_alerts", filters={"workspace_id": ctx.workspace_id, "status": "open"}
        )
        migration_ready = migration_ready and ok_alerts
        open_alerts_count = len(alerts)

    connectors_out: list[dict[str, Any]] = []
    connected_count = 0
    for connector in list_connectors():
        caps = connector.capabilities()
        stored = integrations_by_provider.get(caps.provider)
        report = connector.evaluate_readiness(stored)
        state_row = sync_states_by_provider.get(caps.provider)
        if report.status == "connected":
            connected_count += 1
        connectors_out.append(
            {
                "provider": report.provider,
                "display_name": report.display_name,
                "category": caps.category,
                "auth_type": caps.auth_type,
                "status": report.status,
                "configured": report.configured,
                "policy_ok": report.policy_ok,
                "account_label": report.account_label,
                "missing_requirements": report.missing_requirements,
                "setup_instructions": report.setup_instructions,
                "policy_notes": caps.policy_notes,
                "last_synced_at": report.last_synced_at,
                "sync_config": report.sync_config,
                "last_error": report.last_error,
                "granted_scopes": report.granted_scopes,
                "cursor_type": (state_row or {}).get("cursor_type"),
                "cursor_value": (state_row or {}).get("cursor_value"),
                "supports_incremental_sync": caps.supports_incremental_sync,
                "supports_scope_preview": caps.supports_scope_preview,
                "supports_webhooks": caps.supports_webhooks,
            }
        )

    return {
        "authenticated": ctx.authenticated,
        "workspace_id": ctx.workspace_id,
        "workspace_name": ctx.workspace_name,
        "migration_ready": migration_ready,
        "token_encryption_configured": settings.token_encryption_configured,
        "connected_count": connected_count,
        "total_connectors": len(connectors_out),
        "synced_records_count": synced_records_count,
        "open_alerts_count": open_alerts_count,
        "connectors": connectors_out,
        "recent_jobs": recent_jobs,
    }


def initiate_oauth_connect(
    ctx: WorkspaceContext,
    provider: str,
    *,
    redirect_after: Optional[str] = None,
    extra_scopes: Optional[list[str]] = None,
) -> dict[str, Any]:
    """Generate cryptographic CSRF state + PKCE verifier, persist it, and return provider auth URL."""
    supabase, _ = _ensure_crypto_and_db()
    connector = get_connector(provider)
    caps = connector.capabilities()

    verifier, challenge = generate_pkce_pair()
    nonce = secrets.token_urlsafe(24)
    exp = int((datetime.now(timezone.utc) + timedelta(seconds=OAUTH_STATE_TTL_SECONDS)).timestamp())
    state_token = sign_payload(
        {
            "n": nonce,
            "wid": ctx.workspace_id,
            "oid": ctx.owner_id,
            "p": caps.provider,
            "v": verifier,
            "ra": redirect_after or "",
            "exp": exp,
        },
        get_signing_secret(),
    )

    try:
        supabase.table("oauth_states").insert(
            {
                "state": nonce,
                "workspace_id": ctx.workspace_id,
                "owner_id": ctx.owner_id,
                "provider": caps.provider,
                "code_verifier": verifier,
                "redirect_after": redirect_after or "",
                "scopes": extra_scopes or list(caps.recommended_scopes),
                "expires_at": datetime.fromtimestamp(exp, tz=timezone.utc).isoformat(),
                "used": False,
            }
        ).execute()
    except Exception as exc:
        if is_missing_relation_or_column(exc):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Run migrations/002_connected_sources.sql in Supabase SQL Editor before connecting OAuth sources.",
            ) from exc
        raise

    try:
        auth_url = connector.build_authorization_url(
            state=state_token,
            code_challenge=challenge,
            extra_scopes=extra_scopes,
        )
    except ConnectorError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    return {"provider": caps.provider, "authorization_url": auth_url, "expires_in": OAUTH_STATE_TTL_SECONDS}


def complete_oauth_callback(
    *,
    route_provider: str,
    code: Optional[str],
    state: Optional[str],
    error: Optional[str] = None,
) -> dict[str, Any]:
    """Verify OAuth state, exchange authorization code on server, encrypt & persist tokens."""
    if error:
        raise HTTPException(status_code=400, detail=f"OAuth provider returned an error: {error}")
    if not code or not state:
        raise HTTPException(status_code=400, detail="Missing required OAuth `code` or `state` parameter.")

    payload = verify_signed_payload(state, get_signing_secret())
    if not payload:
        raise HTTPException(status_code=400, detail="Invalid OAuth state signature.")
    if int(payload.get("exp", 0)) < int(datetime.now(timezone.utc).timestamp()):
        raise HTTPException(status_code=400, detail="OAuth state has expired. Please retry connection.")

    state_provider = str(payload.get("p") or "")
    # Allow shared `/integrations/google/callback` for all Google Workspace providers
    if route_provider != "google" and route_provider != state_provider:
        raise HTTPException(status_code=400, detail="OAuth callback provider mismatch.")

    supabase, enc_key = _ensure_crypto_and_db()
    nonce = str(payload.get("n") or "")
    state_res = supabase.table("oauth_states").select("*").eq("state", nonce).limit(1).execute()
    if not state_res.data:
        raise HTTPException(status_code=400, detail="OAuth state record not found.")
    st_row = state_res.data[0]
    if st_row.get("used"):
        raise HTTPException(status_code=400, detail="OAuth state has already been consumed.")

    # Mark consumed immediately to guarantee single-use
    supabase.table("oauth_states").update({"used": True}).eq("state", nonce).execute()

    workspace_id = str(st_row["workspace_id"])
    owner_id = str(st_row["owner_id"])
    verifier = st_row.get("code_verifier") or payload.get("v")
    connector = get_connector(state_provider)

    try:
        token_bundle = connector.exchange_code(code=code, code_verifier=verifier)
    except ConnectorError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    existing_int = (
        supabase.table("integrations")
        .select("*")
        .eq("workspace_id", workspace_id)
        .eq("provider", state_provider)
        .limit(1)
        .execute()
    )
    existing_cfg = dict((existing_int.data[0].get("sync_config") or {}) if existing_int.data else {})

    int_row_payload = {
        "workspace_id": workspace_id,
        "owner_id": owner_id,
        "provider": state_provider,
        "status": "connected",
        "account_label": token_bundle.get("account_label"),
        "external_account_id": token_bundle.get("external_account_id"),
        "granted_scopes": token_bundle.get("scopes") or [],
        "sync_config": existing_cfg,
        "policy_status": "consent_pending" if state_provider == "gmail" and not existing_cfg.get("policy_consent_accepted") else "approved",
        "last_error": None,
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    int_res = (
        supabase.table("integrations")
        .upsert(int_row_payload, on_conflict="workspace_id,provider")
        .execute()
    )
    integration_row = int_res.data[0]
    integration_id = str(integration_row["id"])

    enc_access = encrypt_secret(token_bundle.get("access_token"), enc_key)
    enc_refresh = encrypt_secret(token_bundle.get("refresh_token"), enc_key)

    existing_cred = (
        supabase.table("integration_credentials")
        .select("encrypted_refresh_token, token_version")
        .eq("integration_id", integration_id)
        .limit(1)
        .execute()
    )
    if not enc_refresh and existing_cred.data:
        enc_refresh = existing_cred.data[0].get("encrypted_refresh_token")
    next_version = int((existing_cred.data[0].get("token_version") or 0) if existing_cred.data else 0) + 1

    supabase.table("integration_credentials").upsert(
        {
            "integration_id": integration_id,
            "workspace_id": workspace_id,
            "owner_id": owner_id,
            "provider": state_provider,
            "encrypted_access_token": enc_access,
            "encrypted_refresh_token": enc_refresh,
            "token_type": token_bundle.get("token_type", "Bearer"),
            "expires_at": token_bundle.get("expires_at"),
            "scopes": token_bundle.get("scopes") or [],
            "token_version": next_version,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        },
        on_conflict="integration_id",
    ).execute()

    return {
        "provider": state_provider,
        "workspace_id": workspace_id,
        "account_label": token_bundle.get("account_label"),
        "status": "connected",
        "redirect_after": st_row.get("redirect_after") or "",
    }


def ensure_valid_access_token(integration_row: dict[str, Any]) -> Optional[str]:
    """Decrypt stored access token and transparently refresh if near expiry."""
    settings = get_settings()
    provider = str(integration_row["provider"])
    integration_id = str(integration_row["id"])
    connector = get_connector(provider)

    if not settings.token_encryption_configured:
        if provider == "github" and settings.github_pat_configured:
            return settings.GITHUB_TOKEN
        raise ConnectorError("INTEGRATION_TOKEN_ENCRYPTION_KEY is not configured.", status_code=400)

    supabase = require_supabase_client()
    cred_res = (
        supabase.table("integration_credentials")
        .select("*")
        .eq("integration_id", integration_id)
        .limit(1)
        .execute()
    )
    if not cred_res.data:
        if provider == "github" and settings.github_pat_configured:
            return settings.GITHUB_TOKEN
        return None

    cred = cred_res.data[0]
    try:
        access_token = decrypt_secret(cred.get("encrypted_access_token"), settings.INTEGRATION_TOKEN_ENCRYPTION_KEY)
        refresh_token = decrypt_secret(cred.get("encrypted_refresh_token"), settings.INTEGRATION_TOKEN_ENCRYPTION_KEY)
    except CryptoConfigurationError as exc:
        raise ConnectorError(str(exc), status_code=500, code="decryption_failed") from exc

    expires_raw = cred.get("expires_at")
    needs_refresh = False
    if expires_raw:
        try:
            exp_dt = datetime.fromisoformat(str(expires_raw).replace("Z", "+00:00"))
            if exp_dt <= datetime.now(timezone.utc) + timedelta(seconds=90):
                needs_refresh = True
        except Exception:
            pass

    if not needs_refresh and access_token:
        return access_token

    if not refresh_token:
        supabase.table("integrations").update(
            {"status": "token_expired", "last_error": "Access token expired and no refresh token is available."}
        ).eq("id", integration_id).execute()
        raise ConnectorError("Access token expired. Reconnect this account.", status_code=401, code="token_expired")

    try:
        refreshed = connector.refresh_credentials(refresh_token=refresh_token)
    except ConnectorError as exc:
        supabase.table("integrations").update({"status": "token_expired", "last_error": str(exc)}).eq("id", integration_id).execute()
        raise

    new_access = refreshed["access_token"]
    new_refresh = refreshed.get("refresh_token") or refresh_token
    enc_access = encrypt_secret(new_access, settings.INTEGRATION_TOKEN_ENCRYPTION_KEY)
    enc_refresh = encrypt_secret(new_refresh, settings.INTEGRATION_TOKEN_ENCRYPTION_KEY)

    supabase.table("integration_credentials").update(
        {
            "encrypted_access_token": enc_access,
            "encrypted_refresh_token": enc_refresh,
            "expires_at": refreshed.get("expires_at"),
            "token_version": int(cred.get("token_version") or 1) + 1,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
    ).eq("id", integration_id).execute()

    return new_access


def update_integration_sync_config(
    ctx: WorkspaceContext, provider: str, sync_config: dict[str, Any]
) -> dict[str, Any]:
    """Update selective filters & consent flags for a workspace connector."""
    supabase = require_supabase_client()
    connector = get_connector(provider)
    caps = connector.capabilities()
    ensure_workspace_record(ctx)

    try:
        res = (
            supabase.table("integrations")
            .select("*")
            .eq("workspace_id", ctx.workspace_id)
            .eq("provider", caps.provider)
            .limit(1)
            .execute()
        )
    except Exception as exc:
        if is_missing_relation_or_column(exc):
            raise HTTPException(
                status_code=400,
                detail="Run migrations/002_connected_sources.sql in Supabase SQL Editor first.",
            ) from exc
        raise

    if res.data:
        existing = res.data[0]
        merged = {**(existing.get("sync_config") or {}), **(sync_config or {})}
        updated = (
            supabase.table("integrations")
            .update(
                {
                    "sync_config": merged,
                    "policy_status": "approved" if merged.get("policy_consent_accepted") else existing.get("policy_status", "unknown"),
                    "updated_at": datetime.now(timezone.utc).isoformat(),
                }
            )
            .eq("id", existing["id"])
            .execute()
        )
        return updated.data[0]

    # Create configuration row even before OAuth connect (e.g. GitHub repo or pre-saved filters)
    created = (
        supabase.table("integrations")
        .upsert(
            {
                "workspace_id": ctx.workspace_id,
                "owner_id": ctx.owner_id,
                "provider": caps.provider,
                "status": "disconnected",
                "sync_config": sync_config or {},
                "policy_status": "approved" if (sync_config or {}).get("policy_consent_accepted") else "unknown",
            },
            on_conflict="workspace_id,provider",
        )
        .execute()
    )
    return created.data[0]


def disconnect_workspace_integration(ctx: WorkspaceContext, provider: str) -> dict[str, Any]:
    """Revoke provider OAuth tokens, purge stored credentials, and mark disconnected."""
    supabase = require_supabase_client()
    settings = get_settings()
    connector = get_connector(provider)
    caps = connector.capabilities()

    res = (
        supabase.table("integrations")
        .select("*")
        .eq("workspace_id", ctx.workspace_id)
        .eq("provider", caps.provider)
        .limit(1)
        .execute()
    )
    if not res.data:
        return {"provider": caps.provider, "status": "disconnected", "revoked": False}

    integration_row = res.data[0]
    integration_id = str(integration_row["id"])
    revoked = False

    if settings.token_encryption_configured:
        cred_res = (
            supabase.table("integration_credentials")
            .select("encrypted_access_token, encrypted_refresh_token")
            .eq("integration_id", integration_id)
            .limit(1)
            .execute()
        )
        if cred_res.data:
            cred = cred_res.data[0]
            try:
                tok = decrypt_secret(
                    cred.get("encrypted_refresh_token") or cred.get("encrypted_access_token"),
                    settings.INTEGRATION_TOKEN_ENCRYPTION_KEY,
                )
                if tok:
                    revoked = connector.revoke_credentials(token=tok)
            except Exception:
                pass

    supabase.table("integration_credentials").delete().eq("integration_id", integration_id).execute()
    supabase.table("integrations").update(
        {
            "status": "disconnected",
            "account_label": None,
            "granted_scopes": [],
            "last_error": None,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
    ).eq("id", integration_id).execute()

    return {"provider": caps.provider, "status": "disconnected", "revoked": revoked}
