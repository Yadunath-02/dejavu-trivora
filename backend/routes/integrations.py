"""FastAPI routes for direct API Key / Access Token integrations and live sync."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from backend.integrations.base import ConnectorError
from backend.services.api_key_integrations import (
    connect_with_api_key,
    disconnect_api_key_provider,
    get_integrations_status,
    sync_api_key_provider,
)

router = APIRouter(prefix="/integrations", tags=["Connected Apps"])


class ApiKeyConnectRequest(BaseModel):
    api_key: str = Field(..., min_length=1)


@router.get("/status")
def get_integrations_status_endpoint() -> dict[str, Any]:
    """Return connection status, masked keys, and synced counts for all 7 apps."""
    return get_integrations_status()


@router.get("")
def list_integrations_endpoint() -> dict[str, Any]:
    """Alias returning the unified integration status payload."""
    return get_integrations_status()


@router.post("/{provider}/connect")
def connect_provider_endpoint(provider: str, payload: ApiKeyConnectRequest) -> dict[str, Any]:
    """Save an API Key or Access Token directly for the chosen provider."""
    try:
        return connect_with_api_key(provider, payload.api_key)
    except ConnectorError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@router.post("/{provider}/disconnect")
def disconnect_provider_endpoint(provider: str) -> dict[str, Any]:
    """Clear the saved key/token and mark the provider disconnected."""
    try:
        return disconnect_api_key_provider(provider)
    except ConnectorError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@router.post("/{provider}/sync")
def sync_provider_endpoint(provider: str) -> dict[str, Any]:
    """Sync records for a connected app through the real DejaVu ingest pipeline."""
    try:
        return sync_api_key_provider(provider)
    except ConnectorError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
