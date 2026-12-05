"""Slack connector with explicit Slack API data-retention & persistent archiving compliance gate."""

from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import hmac
import time
from typing import Any, Optional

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


def verify_slack_signature(
    *,
    raw_body: bytes,
    timestamp_header: Optional[str],
    signature_header: Optional[str],
    signing_secret: str,
) -> bool:
    """Verify Slack request HMAC-SHA256 signature with 5-minute replay window."""
    if not signing_secret or not timestamp_header or not signature_header:
        return False
    try:
        ts = int(timestamp_header)
    except ValueError:
        return False
    if abs(int(time.time()) - ts) > 300:
        return False
    base = f"v0:{timestamp_header}:".encode("utf-8") + raw_body
    expected = "v0=" + hmac.new(signing_secret.encode("utf-8"), base, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature_header.strip())


class SlackConnector(BaseConnector):
    """Policy-gated Slack connector respecting Slack workspace retention & archiving restrictions."""

    def capabilities(self) -> ProviderCapabilities:
        return ProviderCapabilities(
            provider="slack",
            display_name="Slack",
            category="Team Messaging",
            auth_type="policy_gated_oauth",
            supports_incremental_sync=True,
            supports_webhooks=True,
            supports_scope_preview=False,
            supports_selective_sync=True,
            required_env_vars=(
                "SLACK_CLIENT_ID",
                "SLACK_CLIENT_SECRET",
                "SLACK_SIGNING_SECRET",
                "SLACK_ALLOW_PERSISTENT_STORAGE=true (policy approval required)",
            ),
            recommended_scopes=("channels:history", "channels:read", "users:read"),
            default_sync_interval_minutes=60,
            policy_notes=(
                "Slack API terms restrict bulk persistent archiving or third-party AI model/vector indexing "
                "without explicit workspace owner policy approval. Disabled by default until approved."
            ),
        )

    def evaluate_readiness(self, stored_integration: Optional[dict[str, Any]] = None) -> ConnectorStatusReport:
        caps = self.capabilities()
        settings = get_settings()
        missing: list[str] = []
        if not settings.slack_oauth_configured:
            missing.extend(["SLACK_CLIENT_ID", "SLACK_CLIENT_SECRET"])

        policy_ok = settings.SLACK_ALLOW_PERSISTENT_STORAGE
        db_status = (stored_integration or {}).get("status") or "disconnected"

        if not policy_ok:
            status = "policy_restricted"
            instructions = (
                "Persistent indexing of Slack channel messages into external vector/LLM storage is gated by "
                "Slack API data-retention policy (`SLACK_ALLOW_PERSISTENT_STORAGE=false`). Review workspace "
                "enterprise compliance or continue using manual Slack exports."
            )
        elif missing:
            status = "setup_required"
            instructions = "Configure `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`, and `SLACK_SIGNING_SECRET`."
        elif db_status == "connected":
            status = "connected"
            instructions = "Connected with workspace retention policy enabled."
        else:
            status = "disconnected"
            instructions = "Ready to connect Slack workspace."

        return ConnectorStatusReport(
            provider=caps.provider,
            display_name=caps.display_name,
            status=status,
            configured=(not missing),
            policy_ok=policy_ok,
            account_label=(stored_integration or {}).get("account_label"),
            missing_requirements=missing + ([] if policy_ok else ["SLACK_ALLOW_PERSISTENT_STORAGE=true"]),
            setup_instructions=instructions,
            last_synced_at=(stored_integration or {}).get("last_synced_at"),
            sync_config=dict((stored_integration or {}).get("sync_config") or {}),
            last_error=(stored_integration or {}).get("last_error"),
            granted_scopes=list((stored_integration or {}).get("granted_scopes") or []),
            capabilities=caps,
        )

    def fetch_incremental(
        self,
        *,
        access_token: Optional[str],
        sync_state: Optional[dict[str, Any]],
        sync_config: dict[str, Any],
        limit: int = 20,
    ) -> SyncFetchResult:
        settings = get_settings()
        if not settings.SLACK_ALLOW_PERSISTENT_STORAGE:
            raise ConnectorError(
                "Slack persistent storage is disabled under Slack API retention policy (`SLACK_ALLOW_PERSISTENT_STORAGE=false`).",
                status_code=403,
                code="slack_policy_restricted",
            )
        if not access_token:
            raise ConnectorError("Slack token missing.", status_code=401, code="token_missing")

        channel_id = str(sync_config.get("channel_id") or "").strip()
        if not channel_id:
            raise ConnectorError("Specify a Slack `channel_id` to sync.", status_code=400)

        oldest = (sync_state or {}).get("cursor_value")
        params: dict[str, Any] = {"channel": channel_id, "limit": min(max(limit, 1), 50)}
        if oldest:
            params["oldest"] = oldest
        resp = http_request_with_retry(
            lambda: httpx.get(
                "https://slack.com/api/conversations.history",
                headers={"Authorization": f"Bearer {access_token}"},
                params=params,
                timeout=12.0,
            )
        )
        data = resp.json() if resp.status_code == 200 else {}
        if not data.get("ok"):
            raise ConnectorError(f"Slack API error: {data.get('error', resp.status_code)}", status_code=400)

        messages = data.get("messages") or []
        records: list[NormalizedSourceRecord] = []
        latest_ts = oldest
        for msg in messages:
            ts = str(msg.get("ts") or "")
            text = normalize_whitespace(str(msg.get("text") or ""))
            if not text or len(text) < 25:
                continue
            if ts and (not latest_ts or float(ts) > float(latest_ts)):
                latest_ts = ts
            dt = datetime.fromtimestamp(float(ts), tz=timezone.utc) if ts else None
            records.append(
                NormalizedSourceRecord(
                    external_id=f"slack:{channel_id}:{ts}",
                    provider="slack",
                    source_type="slack_thread",
                    title=f"Slack #{channel_id}: {text[:64]}",
                    author=msg.get("user"),
                    project_hint=infer_project_from_text("", text, fallback="Slack"),
                    source_timestamp=dt,
                    content=text,
                    raw_metadata={"channel": channel_id, "ts": ts},
                    visibility="workspace",
                )
            )
        return SyncFetchResult(
            records=records,
            scanned_count=len(messages),
            cursor_type="slack_ts" if latest_ts else None,
            cursor_value=latest_ts,
        )
