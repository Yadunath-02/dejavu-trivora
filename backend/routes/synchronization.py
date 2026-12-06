"""FastAPI routes for incremental sync triggers, job logs, Render cron endpoint & verified webhooks."""

from __future__ import annotations

import hmac
from typing import Any, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, status
from pydantic import BaseModel, Field

from backend.config import get_settings
from backend.db import require_supabase_client
from backend.integrations.base import ConnectorError
from backend.integrations.github import verify_github_webhook_signature
from backend.integrations.slack import verify_slack_signature
from backend.security.auth import WorkspaceContext, require_authenticated_workspace
from backend.services.api_key_integrations import sync_api_key_provider
from backend.services.sync_service import list_workspace_sync_jobs, run_connector_sync

router = APIRouter(tags=["Synchronization & Webhooks"])


class ManualSyncRequest(BaseModel):
    limit: int = Field(default=25, ge=1, le=50)


@router.get("/sync/jobs")
def list_sync_jobs_endpoint(
    limit: int = Query(default=25, ge=1, le=100),
    ctx: WorkspaceContext = Depends(require_authenticated_workspace),
) -> list[dict[str, Any]]:
    """Return persistent sync job history for the authenticated workspace."""
    return list_workspace_sync_jobs(ctx.workspace_id, limit=limit)


@router.post("/sync/scheduled")
def run_scheduled_sync_endpoint(
    x_sync_secret: Optional[str] = Header(default=None, alias="X-Sync-Secret"),
    limit: int = Query(default=20, ge=1, le=50),
) -> dict[str, Any]:
    """External scheduler entrypoint (Render Cron / GitHub Action) gated by SYNC_ENDPOINT_SECRET."""
    settings = get_settings()
    if not settings.SYNC_ENDPOINT_SECRET:
        raise HTTPException(status_code=503, detail="SYNC_ENDPOINT_SECRET is not configured.")
    if not x_sync_secret or not hmac.compare_digest(x_sync_secret, settings.SYNC_ENDPOINT_SECRET):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid X-Sync-Secret.")

    supabase = require_supabase_client()
    connected = supabase.table("integrations").select("*").eq("status", "connected").execute().data or []
    results: list[dict[str, Any]] = []
    for row in connected[:10]:
        try:
            job = run_connector_sync(
                workspace_id=str(row["workspace_id"]),
                owner_id=str(row["owner_id"]),
                provider=str(row["provider"]),
                trigger_type="scheduled",
                limit=limit,
            )
            results.append({"provider": row["provider"], "workspace_id": row["workspace_id"], "status": job.get("status")})
        except HTTPException as exc:
            results.append({"provider": row["provider"], "workspace_id": row["workspace_id"], "status": "skipped", "reason": str(exc.detail)})
    return {"processed": len(results), "results": results}


@router.post("/sync/{provider}")
def trigger_manual_sync_endpoint(provider: str) -> dict[str, Any]:
    """Run one sync job for the selected connected provider."""
    try:
        return sync_api_key_provider(provider)
    except ConnectorError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@router.post("/webhooks/github")
async def github_webhook_endpoint(
    request: Request,
    x_hub_signature_256: Optional[str] = Header(default=None, alias="X-Hub-Signature-256"),
    x_github_event: Optional[str] = Header(default="ping", alias="X-GitHub-Event"),
) -> dict[str, Any]:
    """Verify GitHub HMAC-SHA256 webhook signature before accepting event payload."""
    settings = get_settings()
    if not settings.GITHUB_WEBHOOK_SECRET:
        raise HTTPException(status_code=503, detail="GITHUB_WEBHOOK_SECRET is not configured.")
    raw = await request.body()
    if not verify_github_webhook_signature(raw, x_hub_signature_256, settings.GITHUB_WEBHOOK_SECRET):
        raise HTTPException(status_code=401, detail="Invalid GitHub webhook signature.")
    return {"accepted": True, "event": x_github_event}


@router.post("/webhooks/google/gmail")
async def gmail_push_webhook_endpoint(
    request: Request,
    token: Optional[str] = Query(default=None),
) -> dict[str, Any]:
    """Verify Google Pub/Sub push verification token before accepting Gmail notification."""
    settings = get_settings()
    if not settings.GOOGLE_PUBSUB_VERIFICATION_TOKEN:
        raise HTTPException(status_code=503, detail="GOOGLE_PUBSUB_VERIFICATION_TOKEN is not configured.")
    if not token or not hmac.compare_digest(token, settings.GOOGLE_PUBSUB_VERIFICATION_TOKEN):
        raise HTTPException(status_code=401, detail="Invalid Google Pub/Sub verification token.")
    body = await request.json()
    return {"accepted": True, "message_id": (body.get("message") or {}).get("messageId")}


@router.post("/webhooks/slack")
async def slack_webhook_endpoint(
    request: Request,
    x_slack_request_timestamp: Optional[str] = Header(default=None, alias="X-Slack-Request-Timestamp"),
    x_slack_signature: Optional[str] = Header(default=None, alias="X-Slack-Signature"),
) -> dict[str, Any]:
    """Verify Slack HMAC-SHA256 signature & replay window cleanly."""
    settings = get_settings()
    if not settings.SLACK_SIGNING_SECRET:
        raise HTTPException(status_code=503, detail="SLACK_SIGNING_SECRET is not configured.")
    raw = await request.body()
    if not verify_slack_signature(
        raw_body=raw,
        timestamp_header=x_slack_request_timestamp,
        signature_header=x_slack_signature,
        signing_secret=settings.SLACK_SIGNING_SECRET,
    ):
        raise HTTPException(status_code=401, detail="Invalid Slack signature or expired timestamp.")
    payload = await request.json()
    if payload.get("type") == "url_verification":
        return {"challenge": payload.get("challenge")}
    return {"accepted": True}
