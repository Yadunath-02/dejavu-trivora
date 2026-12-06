"""Google Meet connector: ingests ONLY authorized existing transcripts/notes artifacts."""

from __future__ import annotations

from datetime import datetime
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

MEET_API_BASE = "https://meet.googleapis.com/v2"


def _parse_iso(raw: Optional[str]) -> Optional[datetime]:
    if not raw:
        return None
    try:
        return datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except Exception:
        return None


class GoogleMeetConnector(BaseConnector):
    """Ingests recorded Meet conference transcripts & Workspace meeting notes only (never synthetic transcripts)."""

    def capabilities(self) -> ProviderCapabilities:
        return ProviderCapabilities(
            provider="google_meet",
            display_name="Google Meet",
            category="Meetings & Transcripts",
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
            recommended_scopes=GOOGLE_PROVIDER_SCOPES["google_meet"],
            default_sync_interval_minutes=60,
            policy_notes=(
                "Requires recorded Google Meet transcripts/notes enabled by the Workspace host. "
                "Unrecorded meetings without transcripts are explicitly skipped."
            ),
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
            instructions = "Connected; syncs available Meet conference transcript & notes artifacts."
        elif db_status in {"token_expired", "error"}:
            status = db_status
            instructions = last_error or "Reconnect Google Meet."
        else:
            status = "disconnected"
            instructions = "Connect to import authorized Google Meet transcripts & notes."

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
        return build_google_authorization_url(provider="google_meet", state=state, code_challenge=code_challenge, extra_scopes=extra_scopes)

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
        limit: int = 15,
    ) -> SyncFetchResult:
        if not access_token:
            raise ConnectorError("Google Meet token missing.", status_code=401, code="token_missing")

        headers = {"Authorization": f"Bearer {access_token}"}
        bounded_limit = min(max(int(sync_config.get("limit") or limit), 1), 25)

        resp = http_request_with_retry(
            lambda: httpx.get(
                f"{MEET_API_BASE}/conferenceRecords",
                headers=headers,
                params={"pageSize": bounded_limit},
                timeout=12.0,
            )
        )
        if resp.status_code == 401:
            raise ConnectorError("Google Meet token expired.", status_code=401, code="token_expired")
        if resp.status_code == 403:
            raise ConnectorError(
                "Google Meet API access denied: `meetings.space.readonly` or Meet transcript policy may not be enabled for this account.",
                status_code=403,
                code="meet_scope_denied",
            )
        if resp.status_code != 200:
            raise ConnectorError(f"Google Meet listing failed ({resp.status_code}).", status_code=400)

        conferences = resp.json().get("conferenceRecords") or []
        records: list[NormalizedSourceRecord] = []
        skipped: list[dict[str, Any]] = []
        latest_end_time: Optional[str] = (sync_state or {}).get("cursor_value")

        for conf in conferences:
            conf_name = str(conf.get("name") or "")
            if not conf_name:
                continue
            start_time = conf.get("startTime")
            end_time = conf.get("endTime") or start_time
            if end_time and (not latest_end_time or str(end_time) > str(latest_end_time)):
                latest_end_time = str(end_time)

            t_resp = http_request_with_retry(
                lambda cname=conf_name: httpx.get(f"{MEET_API_BASE}/{cname}/transcripts", headers=headers, timeout=10.0)
            )
            transcripts = (t_resp.json().get("transcripts") or []) if t_resp.status_code == 200 else []
            if not transcripts:
                skipped.append({"external_id": conf_name, "reason": "no_recorded_transcript_artifact"})
                continue

            transcript_name = str(transcripts[0].get("name") or "")
            entries_resp = http_request_with_retry(
                lambda tname=transcript_name: httpx.get(
                    f"{MEET_API_BASE}/{tname}/entries", headers=headers, params={"pageSize": 100}, timeout=12.0
                )
            )
            entries = (entries_resp.json().get("transcriptEntries") or []) if entries_resp.status_code == 200 else []
            if not entries:
                skipped.append({"external_id": conf_name, "reason": "transcript_entries_empty"})
                continue

            speakers: list[str] = []
            lines: list[str] = []
            for entry in entries:
                speaker = str(entry.get("participant") or "Speaker")
                text = normalize_whitespace(str(entry.get("text") or ""))
                if speaker not in speakers:
                    speakers.append(speaker)
                if text:
                    lines.append(f"{speaker}: {text}")

            joined = "\n".join(lines)
            if not joined.strip():
                skipped.append({"external_id": conf_name, "reason": "empty_transcript_text"})
                continue

            title = f"Google Meet Transcript ({start_time[:10] if start_time else conf_name})"
            drive_doc_id = ((transcripts[0].get("docsDestination") or {}).get("document"))
            source_url = (
                f"https://docs.google.com/document/d/{drive_doc_id}/edit"
                if drive_doc_id
                else f"https://meet.google.com/"
            )
            records.append(
                NormalizedSourceRecord(
                    external_id=conf_name,
                    provider="google_meet",
                    source_type="meeting_transcript",
                    title=title,
                    author=speakers[0] if speakers else None,
                    participants=speakers,
                    project_hint=infer_project_from_text(title, joined, fallback="Meetings"),
                    source_url=source_url,
                    source_timestamp=_parse_iso(end_time),
                    content=f"Meeting Transcript: {title}\nDate: {start_time or ''}\n\n{joined}",
                    raw_metadata={"conference": conf_name, "transcript": transcript_name, "drive_doc_id": drive_doc_id},
                    visibility="workspace",
                )
            )

        return SyncFetchResult(
            records=records,
            skipped_items=skipped,
            scanned_count=len(conferences),
            cursor_type="meet_end_time" if latest_end_time else None,
            cursor_value=latest_end_time,
        )
