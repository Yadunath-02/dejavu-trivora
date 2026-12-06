"""FastAPI routes for proactive Radar alerts and workspace relationship graph."""

from __future__ import annotations

from typing import Any, Literal, Optional

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from pydantic import BaseModel

from backend.alerts_store import list_alerts_payload, resolve_alert_record
from backend.ingest import ingest_raw_text
from backend.security.auth import WorkspaceContext, require_authenticated_workspace, resolve_workspace_context
from backend.services.radar_trigger_service import list_workspace_alerts, update_workspace_alert_status
from backend.services.relationship_service import get_workspace_relationship_graph

router = APIRouter(tags=["Proactive Intelligence"])


class AlertStatusUpdateRequest(BaseModel):
    status: Literal["open", "reviewed", "dismissed"]


@router.get("/alerts")
def list_alerts_endpoint(
    status: Optional[str] = Query(default="all"),
    team_id: Optional[str] = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    ctx: WorkspaceContext = Depends(resolve_workspace_context),
) -> dict[str, Any]:
    """List cross-source Conflict Records and Repeat Alerts plus workspace Radar alerts."""
    payload = list_alerts_payload(team_id=team_id)
    if ctx.authenticated:
        alerts, schema_ready = list_workspace_alerts(ctx.workspace_id, status_filter=status, limit=limit)
    else:
        alerts, schema_ready = [], True
    return {
        **payload,
        "alerts": alerts,
        "schema_ready": schema_ready,
        "authenticated": ctx.authenticated,
    }


@router.post("/alerts/{alert_id}/resolve")
def resolve_alert_endpoint(alert_id: str) -> dict[str, Any]:
    """Mark a conflict or repeat alert as resolved, keeping the newer decision canonical."""
    resolved = resolve_alert_record(alert_id)
    if not resolved:
        raise HTTPException(status_code=404, detail="Alert not found.")
    return {"id": alert_id, "status": "resolved", "alert": resolved}


@router.post("/alerts/scan-text")
def scan_text_for_alerts_endpoint(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    """Ingest a chat/WhatsApp message through backend repeat and conflict detection."""
    text = str(payload.get("text") or "").strip()
    if not text:
        return {"cards_created": 0, "conflicts_detected": 0, "repeats_detected": 0}
    res = ingest_raw_text(
        title=str(payload.get("title") or "Team message"),
        text=text,
        source_type=str(payload.get("source_type") or "team_chat"),
        project=payload.get("project"),
        source_provider=str(payload.get("source_provider") or "whatsapp"),
    )
    return {
        "cards_created": res.cards_created,
        "conflicts_detected": res.conflicts_detected,
        "repeats_detected": res.repeats_detected,
    }


@router.post("/alerts/{alert_id}/status")
def update_alert_status_endpoint(
    alert_id: str,
    payload: AlertStatusUpdateRequest,
    ctx: WorkspaceContext = Depends(require_authenticated_workspace),
) -> dict[str, Any]:
    """Update review/dismissal state on a proactive Radar alert strictly inside workspace."""
    updated = update_workspace_alert_status(ctx.workspace_id, alert_id, payload.status)
    if not updated:
        raise HTTPException(status_code=404, detail="Alert not found in active workspace.")
    return updated


@router.get("/graph")
def relationship_graph_endpoint(
    ctx: WorkspaceContext = Depends(resolve_workspace_context),
) -> dict[str, Any]:
    """Return scoped Memory Card nodes and Memory Link edges for knowledge evolution visualization."""
    return get_workspace_relationship_graph(
        ctx.workspace_id,
        include_legacy_public=ctx.include_legacy_public,
    )
