"""Google Calendar connector: read-only incremental `syncToken` meeting schedule context."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Optional

import httpx

from backend.integrations.base import (
    BaseConnector,
    ConnectorError,
    ConnectorStatusReport,
    NormalizedSourceRecord,
    ProviderCapabilities,
    SyncFetchResult,
)
from backend.integrations.google.oauth import (
    GOOGLE_PROVIDER_SCOPES,
    build_google_authorization_url,
    exchange_google_code,
    get_google_missing_requirements,
    refresh_google_access_token,
    revoke_google_token,
)
from backend.services.normalization_service import (
    http_request_with_retry,
    infer_project_from_text,
    normalize_whitespace,
)

CALENDAR_API_BASE = "https://www.googleapis.com/calendar/v3"


def _parse_event_dt(raw: dict[str, Any]) -> Optional[datetime]:
    val = raw.get("dateTime") or raw.get("date")
    if not val:
        return None
    try:
        if len(val) == 10:
            return datetime.fromisoformat(val + "T00:00:00+00:00")
        return datetime.fromisoformat(val.replace("Z", "+00:00"))
    except Exception:
        return None


class GoogleCalendarConnector(BaseConnector):
    """Read-only Google Calendar connector providing meeting & incident review context."""

    def capabilities(self) -> ProviderCapabilities:
        return ProviderCapabilities(
            provider="google_calendar",
            display_name="Google Calendar",
            category="Meetings & Schedule Context",
            auth_type="oauth2",
            supports_incremental_sync=True,
            supports_webhooks=False,
            supports_scope_preview=False,
            supports_selective_sync=True,
            required_env_vars=(
                "GOOGLE_OAUTH_CLIENT_ID",
                "GOOGLE_OAUTH_CLIENT_SECRET",
                "GOOGLE_OAUTH_REDIRECT_URI",
                "INTEGRATION_TOKEN_ENCRYPTION_KEY",
            ),
            recommended_scopes=GOOGLE_PROVIDER_SCOPES["google_calendar"],
            default_sync_interval_minutes=60,
            policy_notes="Read-only `calendar.readonly` context sync. Never fabricates unrecorded meeting outcomes.",
        )

    def evaluate_readiness(self, stored_integration: Optional[dict[str, Any]] = None) -> ConnectorStatusReport:
        caps = self.capabilities()
        missing = get_google_missing_requirements()
        db_status = (stored_integration or {}).get("status") or "disconnected"
        last_error = (stored_integration or {}).get("last_error")

        if missing:
            status = "setup_required"
            instructions = "Configure Google OAuth client credentials and token encryption key."
        elif db_status == "connected":
            status = "connected"
            instructions = "Connected with incremental `syncToken` calendar tracking."
        elif db_status in {"token_expired", "error"}:
            status = db_status
            instructions = last_error or "Reconnect Google Calendar."
        else:
            status = "disconnected"
            instructions = "Ready to connect via Google OAuth 2.0 (`calendar.readonly`)."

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
            last_error=last_error,
            granted_scopes=list((stored_integration or {}).get("granted_scopes") or []),
            capabilities=caps,
        )

    def build_authorization_url(
        self, *, state: str, code_challenge: Optional[str] = None, extra_scopes: Optional[list[str]] = None
    ) -> str:
        if not code_challenge:
            raise ConnectorError("PKCE code_challenge is required.", status_code=400)
        return build_google_authorization_url(provider="google_calendar", state=state, code_challenge=code_challenge, extra_scopes=extra_scopes)

    def exchange_code(self, *, code: str, code_verifier: Optional[str] = None) -> dict[str, Any]:
        return exchange_google_code(code=code, code_verifier=code_verifier)

    def refresh_credentials(self, *, refresh_token: str) -> dict[str, Any]:
        return refresh_google_access_token(refresh_token=refresh_token)

    def revoke_credentials(self, *, token: str) -> bool:
        return revoke_google_token(token=token)

    def fetch_incremental(
        self,
        *,
        access_token: Optional[str],
        sync_state: Optional[dict[str, Any]],
        sync_config: dict[str, Any],
        limit: int = 25,
    ) -> SyncFetchResult:
        if not access_token:
            raise ConnectorError("Google Calendar token missing.", status_code=401, code="token_missing")

        headers = {"Authorization": f"Bearer {access_token}"}
        bounded_limit = min(max(int(sync_config.get("limit") or limit), 1), 50)
        sync_token = (sync_state or {}).get("cursor_value") if (sync_state or {}).get("cursor_type") == "calendar_sync_token" else None

        params: dict[str, Any] = {"maxResults": bounded_limit, "singleEvents": "true"}
        if sync_token:
            params["syncToken"] = sync_token
        else:
            lookback = datetime.now(timezone.utc) - timedelta(days=int(sync_config.get("lookback_days") or 30))
            params["timeMin"] = lookback.isoformat()

        resp = http_request_with_retry(
            lambda p=params: httpx.get(f"{CALENDAR_API_BASE}/calendars/primary/events", headers=headers, params=p, timeout=12.0)
        )
        if resp.status_code == 410:
            # Google syncToken invalidated — controlled full resync
            lookback = datetime.now(timezone.utc) - timedelta(days=int(sync_config.get("lookback_days") or 30))
            resp = http_request_with_retry(
                lambda: httpx.get(
                    f"{CALENDAR_API_BASE}/calendars/primary/events",
                    headers=headers,
                    params={"maxResults": bounded_limit, "singleEvents": "true", "timeMin": lookback.isoformat()},
                    timeout=12.0,
                )
            )
        if resp.status_code == 401:
            raise ConnectorError("Google Calendar token expired.", status_code=401, code="token_expired")
        if resp.status_code != 200:
            raise ConnectorError(f"Google Calendar sync failed ({resp.status_code}).", status_code=400)

        payload = resp.json()
        items = payload.get("items") or []
        records: list[NormalizedSourceRecord] = []
        deleted_ids: list[str] = []
        skipped: list[dict[str, Any]] = []

        for ev in items:
            ev_id = str(ev.get("id") or "")
            if ev.get("status") == "cancelled":
                if ev_id:
                    deleted_ids.append(f"gcal:{ev_id}")
                continue
            summary = normalize_whitespace(str(ev.get("summary") or ""))
            desc = normalize_whitespace(str(ev.get("description") or ""))
            attendees = [
                str(a.get("email") or a.get("displayName") or "")
                for a in (ev.get("attendees") or [])
                if a.get("email") or a.get("displayName")
            ]
            # Skip solo personal blocks lacking descriptions or collaborative context
            if not desc and len(attendees) < 2:
                skipped.append({"external_id": f"gcal:{ev_id}", "title": summary, "reason": "low_organizational_context"})
                continue

            organizer = str((ev.get("organizer") or {}).get("email") or "")
            start_dt = _parse_event_dt(ev.get("start") or {})
            body = (
                f"Calendar Meeting: {summary or '(Untitled Meeting)'}\n"
                f"Organizer: {organizer}\n"
                f"Participants: {', '.join(attendees[:12])}\n"
                f"Scheduled: {start_dt.isoformat() if start_dt else 'Unknown'}\n\n"
                f"Agenda / Notes:\n{desc or 'No written agenda attached (schedule context only).'}"
            )
            records.append(
                NormalizedSourceRecord(
                    external_id=f"gcal:{ev_id}",
                    provider="google_calendar",
                    source_type="calendar_event",
                    title=summary or "Calendar Meeting",
                    author=organizer or None,
                    participants=attendees,
                    project_hint=infer_project_from_text(summary, body, fallback="Meetings"),
                    source_url=ev.get("htmlLink"),
                    source_timestamp=start_dt,
                    content=body,
                    raw_metadata={"event_id": ev_id, "attendee_count": len(attendees)},
                    visibility="workspace",
                )
            )

        next_sync_token = payload.get("nextSyncToken")
        return SyncFetchResult(
            records=records,
            deleted_external_ids=deleted_ids,
            skipped_items=skipped,
            scanned_count=len(items),
            cursor_type="calendar_sync_token" if next_sync_token else None,
            cursor_value=next_sync_token,
        )
