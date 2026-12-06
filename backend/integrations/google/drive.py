"""Google Drive connector: Drive v3 metadata, Google Docs/Sheets/Slides export, binary download & changes sync."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Optional

import httpx

from backend.ingest import extract_pages_from_upload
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

DRIVE_API_BASE = "https://www.googleapis.com/drive/v3"

_EXPORT_MIME_MAP: dict[str, tuple[str, str]] = {
    "application/vnd.google-apps.document": ("text/plain", "google_doc"),
    "application/vnd.google-apps.spreadsheet": ("text/csv", "google_sheet"),
    "application/vnd.google-apps.presentation": ("text/plain", "google_slide"),
}

_BINARY_EXT_MAP: dict[str, str] = {
    "application/pdf": ".pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
    "text/plain": ".txt",
    "text/markdown": ".md",
    "text/csv": ".csv",
    "application/json": ".json",
}

_MAX_FILE_BYTES = 8 * 1024 * 1024  # 8 MB cap for Render 512MB safety


def _parse_iso_dt(raw: Optional[str]) -> Optional[datetime]:
    if not raw:
        return None
    try:
        return datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except Exception:
        return None


class GoogleDriveConnector(BaseConnector):
    """Read-only Google Drive connector with native Workspace export & incremental changes tracking."""

    def capabilities(self) -> ProviderCapabilities:
        return ProviderCapabilities(
            provider="google_drive",
            display_name="Google Drive",
            category="Documents & Knowledge Bases",
            auth_type="oauth2",
            supports_incremental_sync=True,
            supports_webhooks=False,
            supports_scope_preview=True,
            supports_selective_sync=True,
            required_env_vars=(
                "GOOGLE_OAUTH_CLIENT_ID",
                "GOOGLE_OAUTH_CLIENT_SECRET",
                "GOOGLE_OAUTH_REDIRECT_URI",
                "INTEGRATION_TOKEN_ENCRYPTION_KEY",
            ),
            recommended_scopes=GOOGLE_PROVIDER_SCOPES["google_drive"],
            default_sync_interval_minutes=60,
            policy_notes="Uses least-privilege `drive.readonly`. Trashed or access-revoked files are soft-deleted.",
        )

    def evaluate_readiness(self, stored_integration: Optional[dict[str, Any]] = None) -> ConnectorStatusReport:
        caps = self.capabilities()
        missing = get_google_missing_requirements()
        db_status = (stored_integration or {}).get("status") or "disconnected"
        granted = list((stored_integration or {}).get("granted_scopes") or [])
        last_error = (stored_integration or {}).get("last_error")

        if missing:
            status = "setup_required"
            instructions = "Configure Google OAuth client env vars and `INTEGRATION_TOKEN_ENCRYPTION_KEY`."
        elif db_status == "connected":
            status = "connected"
            instructions = "Connected with read-only Drive scope & `changes` API tracking."
        elif db_status in {"token_expired", "error"}:
            status = db_status
            instructions = last_error or "Reconnect Google Drive."
        else:
            status = "disconnected"
            instructions = "Ready to connect via Google OAuth 2.0 (`drive.readonly`)."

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
            granted_scopes=granted,
            capabilities=caps,
        )

    def build_authorization_url(
        self, *, state: str, code_challenge: Optional[str] = None, extra_scopes: Optional[list[str]] = None
    ) -> str:
        if not code_challenge:
            raise ConnectorError("PKCE code_challenge is required.", status_code=400)
        return build_google_authorization_url(provider="google_drive", state=state, code_challenge=code_challenge, extra_scopes=extra_scopes)

    def exchange_code(self, *, code: str, code_verifier: Optional[str] = None) -> dict[str, Any]:
        return exchange_google_code(code=code, code_verifier=code_verifier)

    def refresh_credentials(self, *, refresh_token: str) -> dict[str, Any]:
        return refresh_google_access_token(refresh_token=refresh_token)

    def revoke_credentials(self, *, token: str) -> bool:
        return revoke_google_token(token=token)

    def _headers(self, access_token: str) -> dict[str, str]:
        return {"Authorization": f"Bearer {access_token}"}

    def preview_scope(self, *, access_token: str, sync_config: dict[str, Any]) -> dict[str, Any]:
        folder_id = str(sync_config.get("folder_id") or "").strip()
        q_parts = ["trashed = false", "mimeType != 'application/vnd.google-apps.folder'"]
        if folder_id:
            q_parts.append(f"'{folder_id}' in parents")
        resp = http_request_with_retry(
            lambda: httpx.get(
                f"{DRIVE_API_BASE}/files",
                headers=self._headers(access_token),
                params={
                    "q": " and ".join(q_parts),
                    "pageSize": min(int(sync_config.get("limit") or 15), 25),
                    "fields": "files(id,name,mimeType,modifiedTime,webViewLink,size)",
                    "orderBy": "modifiedTime desc",
                },
                timeout=12.0,
            )
        )
        if resp.status_code == 401:
            raise ConnectorError("Google Drive token expired.", status_code=401, code="token_expired")
        if resp.status_code != 200:
            raise ConnectorError(f"Drive listing failed ({resp.status_code}).", status_code=400)
        files = resp.json().get("files") or []
        return {"provider": "google_drive", "preview_items": files}

    def _get_start_page_token(self, access_token: str) -> Optional[str]:
        resp = http_request_with_retry(
            lambda: httpx.get(f"{DRIVE_API_BASE}/changes/startPageToken", headers=self._headers(access_token), timeout=10.0)
        )
        if resp.status_code == 200:
            return resp.json().get("startPageToken")
        return None

    def _download_file_text(self, access_token: str, file_meta: dict[str, Any]) -> tuple[Optional[str], str, Optional[str]]:
        """Return `(text, source_type, skip_reason)` using Drive export or binary parser."""
        file_id = str(file_meta.get("id") or "")
        name = str(file_meta.get("name") or "untitled")
        mime = str(file_meta.get("mimeType") or "")
        size_raw = file_meta.get("size")
        if size_raw and int(size_raw) > _MAX_FILE_BYTES:
            return None, "drive_file", "file_exceeds_8mb_limit"

        if mime in _EXPORT_MIME_MAP:
            export_mime, source_type = _EXPORT_MIME_MAP[mime]
            resp = http_request_with_retry(
                lambda: httpx.get(
                    f"{DRIVE_API_BASE}/files/{file_id}/export",
                    headers=self._headers(access_token),
                    params={"mimeType": export_mime},
                    timeout=20.0,
                )
            )
            if resp.status_code == 200:
                return normalize_whitespace(resp.text), source_type, None
            if resp.status_code in {403, 404}:
                return None, source_type, "permission_revoked_or_not_found"
            return None, source_type, f"drive_export_http_{resp.status_code}"

        if mime in _BINARY_EXT_MAP or name.lower().endswith((".md", ".txt", ".pdf", ".docx", ".csv", ".json")):
            resp = http_request_with_retry(
                lambda: httpx.get(
                    f"{DRIVE_API_BASE}/files/{file_id}",
                    headers=self._headers(access_token),
                    params={"alt": "media"},
                    timeout=25.0,
                )
            )
            if resp.status_code in {403, 404}:
                return None, "drive_file", "permission_revoked_or_not_found"
            if resp.status_code != 200:
                return None, "drive_file", f"drive_download_http_{resp.status_code}"
            ext = _BINARY_EXT_MAP.get(mime) or ""
            filename = name if "." in name else f"{name}{ext or '.txt'}"
            pages = extract_pages_from_upload(filename, resp.content)
            joined = "\n\n".join(text for _, text in pages)
            return normalize_whitespace(joined), "drive_file", (None if joined.strip() else "empty_extracted_text")

        return None, "drive_file", f"unsupported_mime_{mime or 'unknown'}"

    def fetch_incremental(
        self,
        *,
        access_token: Optional[str],
        sync_state: Optional[dict[str, Any]],
        sync_config: dict[str, Any],
        limit: int = 20,
    ) -> SyncFetchResult:
        if not access_token:
            raise ConnectorError("Google Drive token missing.", status_code=401, code="token_missing")

        bounded_limit = min(max(int(sync_config.get("limit") or limit), 1), 30)
        excluded_mimes = {str(m) for m in (sync_config.get("excluded_mimes") or []) if m}
        cursor_type = (sync_state or {}).get("cursor_type")
        cursor_value = (sync_state or {}).get("cursor_value")
        folder_id = str(sync_config.get("folder_id") or "").strip()

        files_to_process: list[dict[str, Any]] = []
        deleted_ids: list[str] = []
        new_cursor: Optional[str] = None

        if cursor_type == "drive_page_token" and cursor_value:
            resp = http_request_with_retry(
                lambda: httpx.get(
                    f"{DRIVE_API_BASE}/changes",
                    headers=self._headers(access_token),
                    params={
                        "pageToken": cursor_value,
                        "pageSize": bounded_limit,
                        "fields": "newStartPageToken,nextPageToken,changes(fileId,removed,file(id,name,mimeType,trashed,modifiedTime,webViewLink,parents,owners,size))",
                    },
                    timeout=15.0,
                )
            )
            if resp.status_code == 401:
                raise ConnectorError("Google Drive token expired.", status_code=401, code="token_expired")
            if resp.status_code != 200:
                raise ConnectorError(f"Google Drive changes listing failed ({resp.status_code}).", status_code=400)
            data = resp.json()
            new_cursor = data.get("newStartPageToken") or data.get("nextPageToken") or str(cursor_value)
            for ch in data.get("changes") or []:
                fid = str(ch.get("fileId") or "")
                fmeta = ch.get("file") or {}
                if ch.get("removed") or fmeta.get("trashed"):
                    if fid:
                        deleted_ids.append(f"drive:{fid}")
                    continue
                if fmeta and fmeta.get("mimeType") != "application/vnd.google-apps.folder":
                    if not folder_id or folder_id in (fmeta.get("parents") or []):
                        files_to_process.append(fmeta)
        else:
            q_parts = ["trashed = false", "mimeType != 'application/vnd.google-apps.folder'"]
            if folder_id:
                q_parts.append(f"'{folder_id}' in parents")
            resp = http_request_with_retry(
                lambda: httpx.get(
                    f"{DRIVE_API_BASE}/files",
                    headers=self._headers(access_token),
                    params={
                        "q": " and ".join(q_parts),
                        "pageSize": bounded_limit,
                        "orderBy": "modifiedTime desc",
                        "fields": "files(id,name,mimeType,modifiedTime,webViewLink,parents,owners,size)",
                    },
                    timeout=15.0,
                )
            )
            if resp.status_code == 401:
                raise ConnectorError("Google Drive token expired.", status_code=401, code="token_expired")
            if resp.status_code != 200:
                raise ConnectorError(f"Google Drive initial listing failed ({resp.status_code}).", status_code=400)
            files_to_process = resp.json().get("files") or []
            new_cursor = self._get_start_page_token(access_token)

        records: list[NormalizedSourceRecord] = []
        skipped: list[dict[str, Any]] = []
        for fmeta in files_to_process[:bounded_limit]:
            fid = str(fmeta.get("id") or "")
            name = str(fmeta.get("name") or "Untitled Drive Document")
            if str(fmeta.get("mimeType") or "") in excluded_mimes:
                continue
            text, source_type, skip_reason = self._download_file_text(access_token, fmeta)
            if skip_reason or not text:
                if skip_reason == "permission_revoked_or_not_found" and fid:
                    deleted_ids.append(f"drive:{fid}")
                skipped.append({"external_id": f"drive:{fid}", "title": name, "reason": skip_reason or "empty_content"})
                continue

            owners = [str(o.get("displayName") or o.get("emailAddress") or "") for o in (fmeta.get("owners") or [])]
            owners = [o for o in owners if o]
            records.append(
                NormalizedSourceRecord(
                    external_id=f"drive:{fid}",
                    provider="google_drive",
                    source_type=source_type,
                    title=name,
                    author=owners[0] if owners else None,
                    participants=owners,
                    project_hint=infer_project_from_text(name, text, fallback="Google Drive"),
                    source_url=fmeta.get("webViewLink") or f"https://drive.google.com/file/d/{fid}/view",
                    source_timestamp=_parse_iso_dt(fmeta.get("modifiedTime")),
                    content=f"Google Drive Document: {name}\nMIME: {fmeta.get('mimeType')}\n\n{text}",
                    raw_metadata={"file_id": fid, "mime_type": fmeta.get("mimeType"), "modified_time": fmeta.get("modifiedTime")},
                    visibility="workspace",
                )
            )

        return SyncFetchResult(
            records=records,
            deleted_external_ids=list(dict.fromkeys(deleted_ids)),
            skipped_items=skipped,
            scanned_count=len(files_to_process),
            cursor_type="drive_page_token" if new_cursor else None,
            cursor_value=new_cursor,
        )
