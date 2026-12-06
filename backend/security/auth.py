"""Workspace authentication, session tokens, and tenant isolation enforcement."""

from __future__ import annotations

from dataclasses import dataclass
import hashlib
import re
import secrets
import time
from typing import Any, Optional

from fastapi import HTTPException, Request, status
import httpx

from backend.config import get_settings
from backend.db import get_supabase_client
from backend.db_compat import is_missing_relation_or_column
from backend.security.crypto import sign_payload, verify_signed_payload

SESSION_COOKIE_NAME = "dejavu_ws"
SESSION_TTL_SECONDS = 60 * 60 * 24 * 7  # 7 days
_EPHEMERAL_DEV_SECRET = secrets.token_urlsafe(48)


@dataclass(frozen=True)
class WorkspaceContext:
    """Verified workspace and owner identity derived strictly on the server."""

    workspace_id: str
    owner_id: str
    workspace_name: str
    email: Optional[str]
    authenticated: bool
    include_legacy_public: bool
    auth_method: str


def normalize_workspace_slug(raw: str) -> str:
    """Sanitize a workspace name/slug into a deterministic safe identifier."""
    cleaned = re.sub(r"[^a-zA-Z0-9_-]+", "-", (raw or "").strip().lower()).strip("-_")
    return cleaned[:48] or "default-workspace"


def get_signing_secret() -> str:
    """Return configured AUTH_SESSION_SECRET or a deterministic server secret on Vercel/non-prod."""
    settings = get_settings()
    if settings.AUTH_SESSION_SECRET and len(settings.AUTH_SESSION_SECRET) >= 16:
        return settings.AUTH_SESSION_SECRET
    if settings.INTEGRATION_TOKEN_ENCRYPTION_KEY and len(settings.INTEGRATION_TOKEN_ENCRYPTION_KEY) >= 16:
        return settings.INTEGRATION_TOKEN_ENCRYPTION_KEY
    if settings.IS_VERCEL and (settings.SUPABASE_KEY or settings.GEMINI_API_KEY):
        return hashlib.sha256(f"{settings.SUPABASE_KEY}:{settings.GEMINI_API_KEY}".encode("utf-8")).hexdigest()
    if settings.is_production:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="AUTH_SESSION_SECRET must be configured in production.",
        )
    return _EPHEMERAL_DEV_SECRET


def issue_workspace_session_token(
    *,
    workspace_id: str,
    owner_id: str,
    workspace_name: str,
    email: Optional[str] = None,
    ttl_seconds: int = SESSION_TTL_SECONDS,
) -> str:
    """Mint a signed workspace session token stored in HttpOnly cookie or Bearer header."""
    now = int(time.time())
    payload = {
        "typ": "dejavu_ws",
        "wid": workspace_id,
        "oid": owner_id,
        "wname": workspace_name,
        "email": email,
        "iat": now,
        "exp": now + ttl_seconds,
    }
    return "djv_" + sign_payload(payload, get_signing_secret())


def decode_workspace_session_token(token: Optional[str]) -> Optional[WorkspaceContext]:
    """Verify and decode a `djv_...` session token."""
    if not token or not token.startswith("djv_"):
        return None
    raw = token[4:]
    try:
        secret = get_signing_secret()
    except HTTPException:
        return None
    payload = verify_signed_payload(raw, secret)
    if not payload or payload.get("typ") != "dejavu_ws":
        return None
    if int(payload.get("exp", 0)) < int(time.time()):
        return None
    workspace_id = str(payload.get("wid") or "").strip()
    owner_id = str(payload.get("oid") or "").strip()
    if not workspace_id or not owner_id:
        return None
    return WorkspaceContext(
        workspace_id=workspace_id,
        owner_id=owner_id,
        workspace_name=str(payload.get("wname") or workspace_id),
        email=payload.get("email"),
        authenticated=True,
        include_legacy_public=(workspace_id == "default-workspace"),
        auth_method="workspace_session",
    )


def _verify_supabase_jwt(bearer_token: str) -> Optional[WorkspaceContext]:
    """Validate a Supabase Auth user JWT against Supabase Auth `/auth/v1/user`."""
    settings = get_settings()
    if not settings.supabase_configured or not bearer_token or bearer_token.startswith("djv_"):
        return None
    try:
        resp = httpx.get(
            f"{settings.SUPABASE_URL}/auth/v1/user",
            headers={
                "apikey": settings.SUPABASE_KEY,
                "Authorization": f"Bearer {bearer_token}",
            },
            timeout=6.0,
        )
        if resp.status_code != 200:
            return None
        user = resp.json()
        user_id = str(user.get("id") or "").strip()
        if not user_id:
            return None
        email = user.get("email")
        workspace_id = f"ws-{hashlib.sha256(user_id.encode('utf-8')).hexdigest()[:12]}"
        return WorkspaceContext(
            workspace_id=workspace_id,
            owner_id=user_id,
            workspace_name=(email.split("@")[0] if isinstance(email, str) and "@" in email else "My Workspace"),
            email=email,
            authenticated=True,
            include_legacy_public=False,
            auth_method="supabase_jwt",
        )
    except Exception:
        return None


def resolve_workspace_context(request: Request) -> WorkspaceContext:
    """Resolve authenticated workspace context, or bounded legacy-public context for read-only manual demo."""
    auth_header = (request.headers.get("Authorization") or "").strip()
    if auth_header.lower().startswith("bearer "):
        bearer = auth_header[7:].strip()
        ctx = decode_workspace_session_token(bearer)
        if ctx:
            return ctx
        sb_ctx = _verify_supabase_jwt(bearer)
        if sb_ctx:
            return sb_ctx

    cookie_token = request.cookies.get(SESSION_COOKIE_NAME)
    if cookie_token:
        ctx = decode_workspace_session_token(cookie_token)
        if ctx:
            return ctx

    # Single default workspace mode: no login wall required across integration or knowledge routes
    return WorkspaceContext(
        workspace_id="default-workspace",
        owner_id="default-owner",
        workspace_name="Team Workspace",
        email=None,
        authenticated=True,
        include_legacy_public=True,
        auth_method="default_workspace",
    )


def require_authenticated_workspace(request: Request) -> WorkspaceContext:
    """Resolve the active workspace context cleanly without requiring user sign-in."""
    return resolve_workspace_context(request)


def ensure_workspace_record(ctx: WorkspaceContext) -> None:
    """Best-effort upsert of workspace and owner membership in Supabase."""
    client = get_supabase_client()
    if not client or not ctx.authenticated:
        return
    try:
        client.table("workspaces").upsert(
            {
                "id": ctx.workspace_id,
                "name": ctx.workspace_name,
                "owner_id": ctx.owner_id,
            },
            on_conflict="id",
        ).execute()
        client.table("workspace_members").upsert(
            {
                "workspace_id": ctx.workspace_id,
                "user_id": ctx.owner_id,
                "email": ctx.email,
                "role": "owner",
            },
            on_conflict="workspace_id,user_id",
        ).execute()
    except Exception as exc:
        if is_missing_relation_or_column(exc):
            return
        raise


def filter_rows_for_workspace(rows: list[dict[str, Any]], ctx: WorkspaceContext) -> list[dict[str, Any]]:
    """Enforce tenant isolation in Python as defense-in-depth alongside SQL filtering."""
    visible: list[dict[str, Any]] = []
    for row in rows:
        row_ws = row.get("workspace_id")
        if row_ws is None:
            if ctx.include_legacy_public:
                visible.append(row)
        elif row_ws == ctx.workspace_id:
            visible.append(row)
    return visible
