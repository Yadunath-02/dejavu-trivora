"""FastAPI routes for proactive Radar alerts and workspace relationship graph."""

from __future__ import annotations

from typing import Any, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from backend.security.auth import WorkspaceContext, require_authenticated_workspace, resolve_workspace_context
from backend.services.radar_trigger_service import list_workspace_alerts, update_workspace_alert_status
from backend.services.relationship_service import get_workspace_relationship_graph

router = APIRouter(tags=["Proactive Intelligence"])


class AlertStatusUpdateRequest(BaseModel):
    status: Literal["open", "reviewed", "dismissed"]


@router.get("/alerts")
def list_alerts_endpoint(
    status: Optional[str] = Query(default="all"),
    limit: int = Query(default=50, ge=1, le=200),
    ctx: WorkspaceContext = Depends(resolve_workspace_context),
) -> dict[str, Any]:
    """List workspace proactive Radar alerts (returns empty cleanly when public/unmigrated)."""
    if not ctx.authenticated:
        return {"alerts": [], "schema_ready": True, "authenticated": False}
    alerts, schema_ready = list_workspace_alerts(ctx.workspace_id, status_filter=status, limit=limit)
    return {"alerts": alerts, "schema_ready": schema_ready, "authenticated": True}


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
