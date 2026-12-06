"""Microsoft Teams / Microsoft Graph least-privilege connector."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Optional
from urllib.parse import urlencode

import httpx

from backend.config import get_settings
from backend.integrations.base import (
    BaseConnector,
    ConnectorError,
    ConnectorStatusReport,
    NormalizedSourceRecord,
    ProviderCapabilities,
    SyncFetchResult,
)
from backend.services.normalization_service import http_request_with_retry, infer_project_from_text, normalize_whitespace


class MicrosoftTeamsConnector(BaseConnector):
    """Read-only Microsoft Graph connector for Teams channels & meeting artifacts."""

    def capabilities(self) -> ProviderCapabilities:
        return ProviderCapabilities(
            provider="microsoft_teams",
            display_name="Microsoft Teams",
            category="Meetings & Channels",
            auth_type="oauth2",
            supports_incremental_sync=True,
            supports_webhooks=False,
            supports_scope_preview=False,
            supports_selective_sync=True,
            required_env_vars=(
                "MICROSOFT_CLIENT_ID",
                "MICROSOFT_CLIENT_SECRET",
                "MICROSOFT_TENANT_ID",
                "MICROSOFT_REDIRECT_URI",
            ),
            recommended_scopes=("ChannelMessage.Read.All", "Team.ReadBasic.All", "offline_access"),
            default_sync_interval_minutes=60,
            policy_notes="Requires Microsoft Entra ID app registration & tenant admin consent for Graph scopes.",
        )

    def evaluate_readiness(self, stored_integration: Optional[dict[str, Any]] = None) -> ConnectorStatusReport:
        caps = self.capabilities()
        settings = get_settings()
        missing: list[str] = []
        if not settings.MICROSOFT_CLIENT_ID:
            missing.append("MICROSOFT_CLIENT_ID")
        if not settings.MICROSOFT_CLIENT_SECRET:
            missing.append("MICROSOFT_CLIENT_SECRET")
        if not settings.MICROSOFT_TENANT_ID:
            missing.append("MICROSOFT_TENANT_ID")
        if not settings.token_encryption_configured:
            missing.append("INTEGRATION_TOKEN_ENCRYPTION_KEY")

        db_status = (stored_integration or {}).get("status") or "disconnected"
        if missing:
            status = "setup_required"
            instructions = "Microsoft Entra tenant credentials (`MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `MICROSOFT_TENANT_ID`) and admin consent are required."
        elif db_status == "connected":
            status = "connected"
            instructions = "Connected via Microsoft Graph read-only scopes."
        else:
            status = "disconnected"
            instructions = "Ready to connect Microsoft Teams."

        return ConnectorStatusReport(
            provider=caps.provider,
            display_name=caps.display_name,
            status=status,
            configured=not missing,
            policy_ok=True,
            account_label=(stored_integration or {}).get("account_label"),
            missing_requirements=missing,
            setup_instructions=instructions,
            last_synced_at=(stored_integration or {}).get("last_synced_at"),
            sync_config=dict((stored_integration or {}).get("sync_config") or {}),
            last_error=(stored_integration or {}).get("last_error"),
            granted_scopes=list((stored_integration or {}).get("granted_scopes") or []),
            capabilities=caps,
        )

    def build_authorization_url(
        self, *, state: str, code_challenge: Optional[str] = None, extra_scopes: Optional[list[str]] = None
    ) -> str:
        settings = get_settings()
        if not settings.microsoft_oauth_configured:
            raise ConnectorError("Microsoft Entra ID credentials are not configured.", status_code=400)
        tenant = settings.MICROSOFT_TENANT_ID
        params = {
            "client_id": settings.MICROSOFT_CLIENT_ID,
            "response_type": "code",
            "redirect_uri": settings.MICROSOFT_REDIRECT_URI,
            "scope": " ".join(extra_scopes or list(self.capabilities().recommended_scopes)),
            "state": state,
        }
        if code_challenge:
            params["code_challenge"] = code_challenge
            params["code_challenge_method"] = "S256"
        return f"https://login.microsoftonline.com/{tenant}/oauth2/v2.0/authorize?{urlencode(params)}"

    def fetch_incremental(
        self,
        *,
        access_token: Optional[str],
        sync_state: Optional[dict[str, Any]],
        sync_config: dict[str, Any],
        limit: int = 20,
    ) -> SyncFetchResult:
        if not access_token:
            raise ConnectorError("Microsoft Teams OAuth token missing.", status_code=401, code="token_missing")
        team_id = str(sync_config.get("team_id") or "").strip()
        channel_id = str(sync_config.get("channel_id") or "").strip()
        if not team_id or not channel_id:
            raise ConnectorError("Configure `team_id` and `channel_id` in Teams sync settings.", status_code=400)

        resp = http_request_with_retry(
            lambda: httpx.get(
                f"https://graph.microsoft.com/v1.0/teams/{team_id}/channels/{channel_id}/messages",
                headers={"Authorization": f"Bearer {access_token}"},
                params={"$top": min(max(limit, 1), 25)},
                timeout=12.0,
            )
        )
        if resp.status_code == 401:
            raise ConnectorError("Microsoft Teams token expired.", status_code=401, code="token_expired")
        if resp.status_code != 200:
            raise ConnectorError(f"Microsoft Graph Teams API error ({resp.status_code}).", status_code=400)

        values = resp.json().get("value") or []
        records: list[NormalizedSourceRecord] = []
        for item in values:
            msg_id = str(item.get("id") or "")
            body_html = str((item.get("body") or {}).get("content") or "")
            text = normalize_whitespace(body_html)
            if len(text) < 25:
                continue
            created = item.get("createdDateTime")
            sender = str((((item.get("from") or {}).get("user") or {}).get("displayName")) or "")
            records.append(
                NormalizedSourceRecord(
                    external_id=f"teams:{team_id}:{channel_id}:{msg_id}",
                    provider="microsoft_teams",
                    source_type="teams_message",
                    title=str(item.get("subject") or f"Teams Discussion: {text[:60]}"),
                    author=sender or None,
                    project_hint=infer_project_from_text("", text, fallback="Microsoft Teams"),
                    source_url=item.get("webUrl"),
                    source_timestamp=datetime.fromisoformat(created.replace("Z", "+00:00")) if created else None,
                    content=text,
                    raw_metadata={"team_id": team_id, "channel_id": channel_id},
                    visibility="workspace",
                )
            )
        return SyncFetchResult(records=records, scanned_count=len(values))
