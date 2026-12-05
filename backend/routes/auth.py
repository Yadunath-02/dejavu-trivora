"""Workspace session authentication routes."""

from __future__ import annotations

import hashlib
import hmac
from typing import Optional

from fastapi import APIRouter, HTTPException, Request, Response, status
from pydantic import BaseModel, Field

from backend.config import get_settings
from backend.security.auth import (
    SESSION_COOKIE_NAME,
    SESSION_TTL_SECONDS,
    ensure_workspace_record,
    issue_workspace_session_token,
    normalize_workspace_slug,
    resolve_workspace_context,
)

router = APIRouter(prefix="/auth", tags=["Workspace Auth"])


class WorkspaceLoginRequest(BaseModel):
    email: str = Field(..., min_length=3)
    workspace_name: str = Field(default="Team Workspace", min_length=2)
    passcode: Optional[str] = None


@router.get("/session")
def get_current_session(request: Request) -> dict:
    """Return the active verified workspace session without leaking secrets."""
    settings = get_settings()
    ctx = resolve_workspace_context(request)
    return {
        "authenticated": ctx.authenticated,
        "workspace_id": ctx.workspace_id,
        "workspace_name": ctx.workspace_name,
        "owner_id": ctx.owner_id,
        "email": ctx.email,
        "auth_method": ctx.auth_method,
        "passcode_required": bool(settings.WORKSPACE_PASSCODE),
        "session_secret_configured": bool(settings.AUTH_SESSION_SECRET),
    }


@router.post("/session")
def create_workspace_session(payload: WorkspaceLoginRequest, response: Response) -> dict:
    """Authenticate into an isolated workspace and issue a signed HttpOnly cookie + token."""
    settings = get_settings()
    if settings.WORKSPACE_PASSCODE:
        provided = (payload.passcode or "").encode("utf-8")
        expected = settings.WORKSPACE_PASSCODE.encode("utf-8")
        if not hmac.compare_digest(provided, expected):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid workspace passcode.",
            )
    elif settings.is_production:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="WORKSPACE_PASSCODE or Supabase Auth JWT is required in production.",
        )

    email_clean = payload.email.strip().lower()
    slug = normalize_workspace_slug(payload.workspace_name)
    owner_id = "usr_" + hashlib.sha256(email_clean.encode("utf-8")).hexdigest()[:16]
    workspace_id = f"ws_{slug}_{hashlib.sha256(email_clean.encode('utf-8')).hexdigest()[:8]}"

    token = issue_workspace_session_token(
        workspace_id=workspace_id,
        owner_id=owner_id,
        workspace_name=payload.workspace_name.strip(),
        email=email_clean,
    )

    from backend.security.auth import WorkspaceContext

    ctx = WorkspaceContext(
        workspace_id=workspace_id,
        owner_id=owner_id,
        workspace_name=payload.workspace_name.strip(),
        email=email_clean,
        authenticated=True,
        include_legacy_public=False,
        auth_method="workspace_session",
    )
    ensure_workspace_record(ctx)

    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        httponly=True,
        samesite="lax",
        secure=settings.is_production,
        max_age=SESSION_TTL_SECONDS,
        path="/",
    )

    return {
        "authenticated": True,
        "workspace_id": workspace_id,
        "workspace_name": ctx.workspace_name,
        "owner_id": owner_id,
        "email": email_clean,
        "token": token,
    }


@router.post("/logout")
def logout_workspace(response: Response) -> dict:
    """Clear the workspace session cookie."""
    response.delete_cookie(key=SESSION_COOKIE_NAME, path="/")
    return {"authenticated": False, "logged_out": True}
