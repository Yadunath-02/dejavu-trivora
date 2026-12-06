"""FastAPI routes for Google & GitHub OAuth 2.0, direct tokens, and live sync."""

from __future__ import annotations

from typing import Any, Optional
from urllib.parse import urlencode

from fastapi import APIRouter, BackgroundTasks, HTTPException, Query
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field

from backend.config import get_settings
from backend.integrations.base import ConnectorError
from backend.services.api_key_integrations import (
    GOOGLE_WORKSPACE_APPS,
    build_github_auth_url,
    build_google_provider_auth_url,
    complete_github_oauth_callback,
    complete_google_oauth_callback,
    configure_connector,
    connect_with_api_key,
    delete_connector_configuration,
    disconnect_api_key_provider,
    get_integrations_status,
    run_provider_sync_with_lock,
    sync_api_key_provider,
    sync_google_workspace,
    toggle_google_workspace_app,
)

router = APIRouter(prefix="/integrations", tags=["Connected Apps"])


class ApiKeyConnectRequest(BaseModel):
    api_key: str = Field(..., min_length=1)


class ConnectorConfigFields(BaseModel):
    api_token: Optional[str] = None
    base_url: Optional[str] = None
    domain: Optional[str] = None
    email: Optional[str] = None
    extra: Optional[str] = None
    name: Optional[str] = None
    description: Optional[str] = None


class ConfigureConnectorRequest(BaseModel):
    team_id: Optional[str] = None
    connector_id: str = Field(..., min_length=1)
    config: ConnectorConfigFields = Field(default_factory=ConnectorConfigFields)
    name: Optional[str] = None
    description: Optional[str] = None


class ToggleAppRequest(BaseModel):
    enabled: bool
    redirect_after: Optional[str] = None


@router.get("/status")
def get_integrations_status_endpoint() -> dict[str, Any]:
    """Return persistent connection status for all connectors and Google Workspace app toggles."""
    return get_integrations_status()


@router.post("/configure")
def configure_connector_endpoint(payload: ConfigureConnectorRequest) -> dict[str, Any]:
    """Persist credentials and settings for any catalog or custom connector."""
    return configure_connector(
        connector_id=payload.connector_id,
        config=payload.config.model_dump(exclude_none=True),
        team_id=payload.team_id,
        name=payload.name,
        description=payload.description,
    )


@router.delete("/{connector_id}")
def delete_connector_endpoint(connector_id: str) -> dict[str, Any]:
    """Disconnect and remove stored credentials for the specified connector."""
    return delete_connector_configuration(connector_id)


@router.get("")
def list_integrations_endpoint() -> dict[str, Any]:
    """Alias returning the unified integration status payload."""
    return get_integrations_status()


def _append_query_param(base_url: str, key: str, value: str) -> str:
    sep = "&" if "?" in base_url else "?"
    return f"{base_url}{sep}{urlencode({key: value})}"


@router.get("/github/auth-url")
def github_auth_url_endpoint(redirect_after: Optional[str] = Query(default=None)) -> dict[str, str]:
    """Return isolated GitHub OAuth 2.0 authorization URL (`read:user repo`)."""
    return build_github_auth_url(redirect_after=redirect_after)


@router.get("/github/callback")
def github_oauth_callback_endpoint(
    background_tasks: BackgroundTasks,
    code: Optional[str] = Query(default=None),
    state: Optional[str] = Query(default=None),
    error: Optional[str] = Query(default=None),
) -> RedirectResponse:
    """Exchange GitHub authorization code, persist token & username, and redirect to UI."""
    settings = get_settings()
    frontend = settings.FRONTEND_URL.rstrip("/")
    try:
        res = complete_github_oauth_callback(code=code, state=state, error=error)
        background_tasks.add_task(run_provider_sync_with_lock, "github")
        target = res.get("redirect_after") or frontend
        return RedirectResponse(url=_append_query_param(target, "connected", "github"), status_code=302)
    except HTTPException as exc:
        return RedirectResponse(url=_append_query_param(frontend, "oauth_error", str(exc.detail)), status_code=302)


@router.post("/github/sync")
def sync_github_endpoint() -> dict[str, Any]:
    """Fetch recent GitHub repos, issues, and PR discussions into Memory Cards."""
    try:
        return sync_api_key_provider("github")
    except ConnectorError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@router.get("/google_workspace/auth-url")
def google_workspace_auth_url_endpoint(redirect_after: Optional[str] = Query(default=None)) -> dict[str, str]:
    """Return unified Google Workspace OAuth 2.0 URL (Gmail + Drive + Calendar)."""
    return build_google_provider_auth_url("google_workspace", redirect_after=redirect_after)


@router.post("/google_workspace/sync")
def sync_google_workspace_endpoint() -> dict[str, Any]:
    """Sync Gmail, Google Drive, and Google Calendar in a single pass."""
    try:
        return sync_google_workspace()
    except ConnectorError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@router.post("/google_workspace/toggle/{app_name}")
def toggle_google_workspace_app_endpoint(
    app_name: str,
    payload: ToggleAppRequest,
    background_tasks: BackgroundTasks,
) -> dict[str, Any]:
    """Enable or disable an individual Google Workspace app and trigger background sync if enabled."""
    res = toggle_google_workspace_app(app_name, payload.enabled, redirect_after=payload.redirect_after)
    if res.get("should_sync"):
        background_tasks.add_task(run_provider_sync_with_lock, app_name)
    return res


@router.post("/google_workspace/disconnect")
def disconnect_google_workspace_endpoint() -> dict[str, Any]:
    """Disconnect Google Workspace and all bundled Google apps."""
    return disconnect_api_key_provider("google_workspace")


@router.get("/{provider}/auth-url")
def google_provider_auth_url_endpoint(
    provider: str,
    redirect_after: Optional[str] = Query(default=None),
) -> dict[str, str]:
    """Return Google OAuth 2.0 authorization URL for Gmail, Drive, or Calendar."""
    return build_google_provider_auth_url(provider, redirect_after=redirect_after)


@router.get("/{provider}/callback")
def google_provider_callback_endpoint(
    provider: str,
    background_tasks: BackgroundTasks,
    code: Optional[str] = Query(default=None),
    state: Optional[str] = Query(default=None),
    error: Optional[str] = Query(default=None),
) -> RedirectResponse:
    """Exchange Google authorization code, persist tokens permanently & redirect to UI."""
    settings = get_settings()
    frontend = settings.FRONTEND_URL.rstrip("/")
    try:
        result = complete_google_oauth_callback(route_provider=provider, code=code, state=state, error=error)
        connected_provider = result["provider"]
        if connected_provider == "google_workspace":
            for sub_app in GOOGLE_WORKSPACE_APPS:
                background_tasks.add_task(run_provider_sync_with_lock, sub_app)
        else:
            background_tasks.add_task(run_provider_sync_with_lock, connected_provider)
        target = result.get("redirect_after") or frontend
        return RedirectResponse(url=_append_query_param(target, "connected", connected_provider), status_code=302)
    except HTTPException as exc:
        return RedirectResponse(url=_append_query_param(frontend, "oauth_error", str(exc.detail)), status_code=302)


@router.post("/gmail/sync")
def sync_gmail_endpoint() -> dict[str, Any]:
    """Fetch recent Gmail threads, extract Memory Cards, and detect cross-email links."""
    try:
        return sync_api_key_provider("gmail")
    except ConnectorError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@router.post("/{provider}/connect")
def connect_provider_endpoint(
    provider: str,
    payload: ApiKeyConnectRequest,
    background_tasks: BackgroundTasks,
) -> dict[str, Any]:
    """Save an API Key or Access Token directly for the chosen provider."""
    try:
        res = connect_with_api_key(provider, payload.api_key)
        background_tasks.add_task(run_provider_sync_with_lock, provider)
        return res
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
