"""Permission and tenant-isolation service for workspace integrations and synced records."""

from __future__ import annotations

from typing import Any

from fastapi import HTTPException, status

from backend.security.auth import WorkspaceContext


def assert_workspace_ownership(ctx: WorkspaceContext, row_workspace_id: str | None) -> None:
    """Raise 403 Forbidden if a workspace record belongs to a different workspace."""
    if not ctx.authenticated:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required.")
    if row_workspace_id != ctx.workspace_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to access resources from another workspace.",
        )


def can_view_record(ctx: WorkspaceContext, row: dict[str, Any]) -> bool:
    """Check whether the active WorkspaceContext may read a document/card/chunk row."""
    row_ws = row.get("workspace_id")
    if row_ws is None:
        return ctx.include_legacy_public
    if row_ws != ctx.workspace_id:
        return False
    visibility = str(row.get("visibility") or "workspace")
    if visibility == "private":
        return row.get("owner_id") == ctx.owner_id
    return True
