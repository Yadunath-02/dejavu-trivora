"""Gmail API connector: OAuth scope preview, MIME thread parsing, relevance filtering & historyId sync."""

from __future__ import annotations

import base64
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
import re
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
from backend.integrations.google.oauth import (
    GOOGLE_PROVIDER_SCOPES,
    build_google_authorization_url,
    exchange_google_code,
    get_google_missing_requirements,
    refresh_google_access_token,
    revoke_google_token,
)
from backend.services.normalization_service import (
    html_to_clean_text,
    http_request_with_retry,
    infer_project_from_text,
    normalize_whitespace,
    strip_email_boilerplate,
)

GMAIL_API_BASE = "https://gmail.googleapis.com/gmail/v1/users/me"

_NOISE_SUBJECT_TERMS = (
    "otp",
    "verification code",
    "one-time password",
    "verify your email",
    "password reset",
    "unsubscribe",
    "receipt from",
    "your invoice",
    "weekly digest",
    "newsletter",
    "sale ends",
    "tracking number",
)

_HIGH_SIGNAL_TERMS = (
    "rfc",
    "postmortem",
    "incident",
    "outage",
    "decision",
    "architecture",
    "approved",
    "superseded",
    "migration",
    "latency",
    "rollback",
    "policy",
    "compliance",
    "root cause",
    "action items",
    "design doc",
)


def decode_base64url_bytes(encoded: str) -> str:
    """Decode RFC 4648 URL-safe base64 Gmail payload body safely."""
    if not encoded:
        return ""
    padded = encoded + "=" * (-len(encoded) % 4)
    raw = base64.urlsafe_b64decode(padded.encode("ascii"))
    return raw.decode("utf-8", errors="replace")


def extract_body_from_mime_payload(payload: dict[str, Any]) -> str:
    """Recursively extract normalized plain text from a Gmail MIME payload tree."""
    if not payload:
        return ""
    mime_type = (payload.get("mimeType") or "").lower()
    body_data = ((payload.get("body") or {}).get("data")) or ""

    if mime_type == "text/plain" and body_data:
        return strip_email_boilerplate(decode_base64url_bytes(body_data))

    parts = payload.get("parts") or []
    plain_parts: list[str] = []
    html_parts: list[str] = []
    for part in parts:
        p_mime = (part.get("mimeType") or "").lower()
        if p_mime.startswith("multipart/"):
            nested = extract_body_from_mime_payload(part)
            if nested:
                plain_parts.append(nested)
        elif p_mime == "text/plain":
            raw = ((part.get("body") or {}).get("data")) or ""
            if raw:
                plain_parts.append(strip_email_boilerplate(decode_base64url_bytes(raw)))
        elif p_mime == "text/html":
            raw = ((part.get("body") or {}).get("data")) or ""
            if raw:
                html_parts.append(strip_email_boilerplate(html_to_clean_text(decode_base64url_bytes(raw))))

    if plain_parts:
        return normalize_whitespace("\n\n".join(plain_parts))
    if html_parts:
        return normalize_whitespace("\n\n".join(html_parts))
    if mime_type == "text/html" and body_data:
        return strip_email_boilerplate(html_to_clean_text(decode_base64url_bytes(body_data)))
    return ""


def parse_headers_map(payload: dict[str, Any]) -> dict[str, str]:
    """Convert Gmail payload `headers` list into a lowercase-keyed dict."""
    headers: dict[str, str] = {}
    for item in payload.get("headers") or []:
        name = str(item.get("name") or "").strip().lower()
        value = str(item.get("value") or "").strip()
        if name and value:
            headers[name] = value
    return headers


def evaluate_email_relevance(
    *,
    subject: str,
    sender: str,
    body_text: str,
    headers: dict[str, str],
    label_ids: list[str],
) -> tuple[bool, float, Optional[str]]:
    """Determine if a Gmail thread carries organizational knowledge vs inbox noise."""
    labels_upper = {lbl.upper() for lbl in label_ids}
    if labels_upper.intersection({"CATEGORY_PROMOTIONS", "CATEGORY_SOCIAL", "SPAM", "TRASH"}):
        return False, 0.05, "promotional_or_spam_category"

    if headers.get("list-unsubscribe") or headers.get("precedence", "").lower() in {"bulk", "list", "junk"}:
        return False, 0.1, "automated_mailing_list_or_newsletter"

    if headers.get("auto-submitted", "").lower() not in {"", "no"}:
        return False, 0.1, "automated_auto_responder"

    sender_l = (sender or "").lower()
    if any(token in sender_l for token in ("noreply@", "no-reply@", "mailer-daemon@", "notifications@github.com")):
        # Allow automated alerts only if explicit high-signal keywords appear in subject
        subj_l = (subject or "").lower()
        if not any(term in subj_l for term in ("postmortem", "incident", "outage", "rfc")):
            return False, 0.2, "no_reply_automated_notification"

    combined_l = f"{subject} {body_text[:1000]}".lower()
    if any(term in combined_l for term in _NOISE_SUBJECT_TERMS):
        return False, 0.1, "verification_otp_or_transactional_receipt"

    if len(body_text.strip()) < 35:
        return False, 0.15, "insufficient_content_length"

    signal_hits = sum(1 for term in _HIGH_SIGNAL_TERMS if term in combined_l)
    score = min(1.0, 0.55 + signal_hits * 0.12)
    return True, score, None


def _parse_email_date(raw_date: Optional[str]) -> Optional[datetime]:
    if not raw_date:
        return None
    try:
        dt = parsedate_to_datetime(raw_date)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except Exception:
        return None


def _build_gmail_search_query(sync_config: dict[str, Any]) -> str:
    """Build a bounded Gmail search query from user-selected filters."""
    parts: list[str] = []
    if sync_config.get("exclude_promotions", True):
        parts.append("-category:promotions -category:social")
    after_date = str(sync_config.get("after_date") or "").strip()
    if re.match(r"^\d{4}-\d{2}-\d{2}$", after_date):
        parts.append(f"after:{after_date.replace('-', '/')}")
    custom_query = str(sync_config.get("query") or "").strip()
    if custom_query:
        parts.append(f"({custom_query})")
    return " ".join(parts).strip()


class GmailConnector(BaseConnector):
    """Official Gmail API connector with policy consent gate, preview, and historyId sync."""

    def capabilities(self) -> ProviderCapabilities:
        return ProviderCapabilities(
            provider="gmail",
            display_name="Gmail",
            category="Communication & Threads",
            auth_type="oauth2",
            supports_incremental_sync=True,
            supports_webhooks=True,
            supports_scope_preview=True,
            supports_selective_sync=True,
            required_env_vars=(
                "GOOGLE_OAUTH_CLIENT_ID",
                "GOOGLE_OAUTH_CLIENT_SECRET",
                "GOOGLE_OAUTH_REDIRECT_URI",
                "INTEGRATION_TOKEN_ENCRYPTION_KEY",
            ),
            recommended_scopes=GOOGLE_PROVIDER_SCOPES["gmail"],
            default_sync_interval_minutes=30,
            policy_notes=(
                "Gmail Workspace API Restricted Scope (`gmail.readonly`): email content is transmitted to "
                "Gemini & vector storage only after explicit workspace user authorization, policy consent, "
                "and selective label/date scope confirmation."
            ),
        )

    def evaluate_readiness(self, stored_integration: Optional[dict[str, Any]] = None) -> ConnectorStatusReport:
        caps = self.capabilities()
        missing = get_google_missing_requirements()
        settings = get_settings()
        sync_config = dict((stored_integration or {}).get("sync_config") or {})
        granted_scopes = list((stored_integration or {}).get("granted_scopes") or [])
        last_error = (stored_integration or {}).get("last_error")
        db_status = (stored_integration or {}).get("status") or "disconnected"

        consent_accepted = bool(sync_config.get("policy_consent_accepted")) or settings.GMAIL_POLICY_MODE == "workspace_approved"

        if missing:
            status = "setup_required"
            instructions = (
                "Configure Google Cloud OAuth 2.0 Web Client (`GOOGLE_OAUTH_CLIENT_ID`, "
                "`GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_REDIRECT_URI`) with `gmail.readonly` enabled, "
                "plus `INTEGRATION_TOKEN_ENCRYPTION_KEY` in `.env`."
            )
            policy_ok = consent_accepted
        elif db_status == "connected":
            if not consent_accepted:
                status = "consent_required"
                instructions = "Review and accept the Gmail data-processing consent in Scope Settings before syncing."
                policy_ok = False
            elif GOOGLE_PROVIDER_SCOPES["gmail"][0] not in granted_scopes:
                status = "consent_required"
                instructions = "Required read-only Gmail scope was not granted. Reconnect with `gmail.readonly`."
                policy_ok = False
            else:
                status = "connected"
                instructions = "Connected with read-only OAuth 2.0 + incremental `historyId` sync."
                policy_ok = True
        elif db_status in {"token_expired", "error"}:
            status = db_status
            instructions = last_error or "Reconnect Gmail to restore synchronization."
            policy_ok = consent_accepted
        else:
            status = "disconnected"
            instructions = "Ready to connect via Google OAuth 2.0 (`gmail.readonly`)."
            policy_ok = consent_accepted

        return ConnectorStatusReport(
            provider=caps.provider,
            display_name=caps.display_name,
            status=status,
            configured=not missing,
            policy_ok=policy_ok,
            account_label=(stored_integration or {}).get("account_label"),
            missing_requirements=missing,
            setup_instructions=instructions,
            last_synced_at=(stored_integration or {}).get("last_synced_at"),
            sync_config=sync_config,
            last_error=last_error,
            granted_scopes=granted_scopes,
            capabilities=caps,
        )

    def build_authorization_url(
        self,
        *,
        state: str,
        code_challenge: Optional[str] = None,
        extra_scopes: Optional[list[str]] = None,
    ) -> str:
        if not code_challenge:
            raise ConnectorError("PKCE code_challenge is required for Google OAuth.", status_code=400)
        return build_google_authorization_url(
            provider="gmail",
            state=state,
            code_challenge=code_challenge,
            extra_scopes=extra_scopes,
        )

    def exchange_code(self, *, code: str, code_verifier: Optional[str] = None) -> dict[str, Any]:
        return exchange_google_code(code=code, code_verifier=code_verifier)

    def refresh_credentials(self, *, refresh_token: str) -> dict[str, Any]:
        return refresh_google_access_token(refresh_token=refresh_token)

    def revoke_credentials(self, *, token: str) -> bool:
        return revoke_google_token(token=token)

    def _headers(self, access_token: str) -> dict[str, str]:
        return {"Authorization": f"Bearer {access_token}", "Accept": "application/json"}

    def _list_labels(self, access_token: str) -> list[dict[str, Any]]:
        resp = http_request_with_retry(
            lambda: httpx.get(f"{GMAIL_API_BASE}/labels", headers=self._headers(access_token), timeout=10.0)
        )
        if resp.status_code != 200:
            return []
        return [
            {"id": lbl.get("id"), "name": lbl.get("name"), "type": lbl.get("type")}
            for lbl in (resp.json().get("labels") or [])
            if lbl.get("id")
        ]

    def preview_scope(self, *, access_token: str, sync_config: dict[str, Any]) -> dict[str, Any]:
        """List matching labels & sample message metadata without ingesting or calling Gemini."""
        if not access_token:
            raise ConnectorError("Gmail account must be connected to preview scope.", status_code=401)

        labels = self._list_labels(access_token)
        label_ids = [str(x) for x in (sync_config.get("label_ids") or []) if x]
        query = _build_gmail_search_query(sync_config)
        max_preview = min(int(sync_config.get("limit") or 15), 25)

        params: list[tuple[str, Any]] = [("maxResults", max_preview)]
        if query:
            params.append(("q", query))
        for lid in label_ids:
            params.append(("labelIds", lid))

        list_resp = http_request_with_retry(
            lambda: httpx.get(
                f"{GMAIL_API_BASE}/messages",
                headers=self._headers(access_token),
                params=params,
                timeout=12.0,
            )
        )
        if list_resp.status_code == 401:
            raise ConnectorError("Gmail token expired or revoked.", status_code=401, code="token_expired")
        if list_resp.status_code != 200:
            raise ConnectorError(f"Gmail message listing failed ({list_resp.status_code}).", status_code=400)

        msg_refs = list_resp.json().get("messages") or []
        previews: list[dict[str, Any]] = []
        for ref in msg_refs[:10]:
            msg_id = ref.get("id")
            if not msg_id:
                continue
            meta_resp = http_request_with_retry(
                lambda mid=msg_id: httpx.get(
                    f"{GMAIL_API_BASE}/messages/{mid}",
                    headers=self._headers(access_token),
                    params=[
                        ("format", "metadata"),
                        ("metadataHeaders", "Subject"),
                        ("metadataHeaders", "From"),
                        ("metadataHeaders", "Date"),
                        ("metadataHeaders", "List-Unsubscribe"),
                    ],
                    timeout=10.0,
                )
            )
            if meta_resp.status_code != 200:
                continue
            data = meta_resp.json()
            headers = parse_headers_map(data.get("payload") or {})
            snippet = normalize_whitespace(data.get("snippet") or "")
            relevant, score, skip_reason = evaluate_email_relevance(
                subject=headers.get("subject", "(No subject)"),
                sender=headers.get("from", ""),
                body_text=snippet if len(snippet) >= 40 else f"{headers.get('subject', '')} {snippet} {headers.get('from', '')}",
                headers=headers,
                label_ids=data.get("labelIds") or [],
            )
            previews.append(
                {
                    "id": msg_id,
                    "thread_id": data.get("threadId"),
                    "subject": headers.get("subject", "(No subject)"),
                    "sender": headers.get("from", "Unknown"),
                    "date": headers.get("date", ""),
                    "likely_relevant": relevant,
                    "skip_reason": skip_reason,
                    "relevance_score": round(score, 2),
                }
            )

        return {
            "provider": "gmail",
            "available_labels": labels,
            "query_applied": query,
            "result_size_estimate": list_resp.json().get("resultSizeEstimate", len(msg_refs)),
            "preview_items": previews,
        }

    def _fetch_profile_history_id(self, access_token: str) -> Optional[str]:
        resp = http_request_with_retry(
            lambda: httpx.get(f"{GMAIL_API_BASE}/profile", headers=self._headers(access_token), timeout=10.0)
        )
        if resp.status_code == 200:
            hid = resp.json().get("historyId")
            return str(hid) if hid else None
        return None

    def _collect_thread_ids_from_history(
        self,
        access_token: str,
        start_history_id: str,
        limit: int,
    ) -> tuple[list[str], list[str], Optional[str], bool]:
        """Return `(thread_ids, deleted_message_ids, latest_history_id, expired)`."""
        thread_ids: list[str] = []
        deleted_ids: list[str] = []
        seen_threads: set[str] = set()
        page_token: Optional[str] = None
        latest_hid: Optional[str] = start_history_id

        while len(thread_ids) < limit:
            params: list[tuple[str, Any]] = [
                ("startHistoryId", start_history_id),
                ("historyTypes", "messageAdded"),
                ("historyTypes", "messageDeleted"),
                ("maxResults", min(50, limit)),
            ]
            if page_token:
                params.append(("pageToken", page_token))
            resp = http_request_with_retry(
                lambda p=params: httpx.get(
                    f"{GMAIL_API_BASE}/history",
                    headers=self._headers(access_token),
                    params=p,
                    timeout=12.0,
                )
            )
            if resp.status_code == 404:
                return [], [], None, True
            if resp.status_code == 401:
                raise ConnectorError("Gmail token expired or revoked.", status_code=401, code="token_expired")
            if resp.status_code != 200:
                raise ConnectorError(f"Gmail history sync failed ({resp.status_code}).", status_code=400)

            payload = resp.json()
            if payload.get("historyId"):
                latest_hid = str(payload["historyId"])
            for entry in payload.get("history") or []:
                for added in entry.get("messagesAdded") or []:
                    msg = added.get("message") or {}
                    tid = msg.get("threadId")
                    if tid and tid not in seen_threads:
                        seen_threads.add(tid)
                        thread_ids.append(tid)
                for removed in entry.get("messagesDeleted") or []:
                    msg = removed.get("message") or {}
                    tid = msg.get("threadId")
                    if tid:
                        deleted_ids.append(f"thread:{tid}")

            page_token = payload.get("nextPageToken")
            if not page_token:
                break

        return thread_ids[:limit], list(dict.fromkeys(deleted_ids)), latest_hid, False

    def _collect_thread_ids_initial(
        self,
        access_token: str,
        sync_config: dict[str, Any],
        limit: int,
    ) -> tuple[list[str], Optional[str]]:
        """List bounded recent Gmail messages and deduplicate by `threadId`."""
        label_ids = [str(x) for x in (sync_config.get("label_ids") or []) if x]
        query = _build_gmail_search_query(sync_config)
        params: list[tuple[str, Any]] = [("maxResults", min(max(limit, 1), 50))]
        if query:
            params.append(("q", query))
        for lid in label_ids:
            params.append(("labelIds", lid))

        resp = http_request_with_retry(
            lambda: httpx.get(
                f"{GMAIL_API_BASE}/messages",
                headers=self._headers(access_token),
                params=params,
                timeout=15.0,
            )
        )
        if resp.status_code == 401:
            raise ConnectorError("Gmail token expired or revoked.", status_code=401, code="token_expired")
        if resp.status_code != 200:
            raise ConnectorError(f"Gmail initial listing failed ({resp.status_code}).", status_code=400)

        thread_ids: list[str] = []
        seen: set[str] = set()
        for msg in resp.json().get("messages") or []:
            tid = msg.get("threadId")
            if tid and tid not in seen:
                seen.add(tid)
                thread_ids.append(tid)
                if len(thread_ids) >= limit:
                    break
        latest_hid = self._fetch_profile_history_id(access_token)
        return thread_ids, latest_hid

    def _fetch_and_normalize_thread(
        self,
        *,
        access_token: str,
        thread_id: str,
        required_labels: set[str],
    ) -> tuple[Optional[NormalizedSourceRecord], Optional[dict[str, Any]], Optional[str]]:
        """Fetch full Gmail thread, normalize messages chronologically, and check relevance."""
        resp = http_request_with_retry(
            lambda: httpx.get(
                f"{GMAIL_API_BASE}/threads/{thread_id}",
                headers=self._headers(access_token),
                params={"format": "full"},
                timeout=15.0,
            )
        )
        if resp.status_code == 404:
            return None, {"external_id": f"thread:{thread_id}", "reason": "thread_not_found_or_deleted"}, None
        if resp.status_code != 200:
            raise ConnectorError(f"Failed to fetch Gmail thread {thread_id} ({resp.status_code}).", status_code=400)

        thread_data = resp.json()
        messages = thread_data.get("messages") or []
        if not messages:
            return None, {"external_id": f"thread:{thread_id}", "reason": "empty_thread"}, None

        # Check label filter if specified during incremental history sync
        if required_labels:
            thread_labels = {lbl for m in messages for lbl in (m.get("labelIds") or [])}
            if not thread_labels.intersection(required_labels):
                return None, {"external_id": f"thread:{thread_id}", "reason": "outside_selected_labels"}, None

        subject = "(Untitled Email Thread)"
        participants: list[str] = []
        latest_dt: Optional[datetime] = None
        latest_hid: Optional[str] = None
        turns: list[str] = []
        first_headers: dict[str, str] = {}
        first_labels: list[str] = []

        for idx, msg in enumerate(messages):
            payload = msg.get("payload") or {}
            headers = parse_headers_map(payload)
            labels = msg.get("labelIds") or []
            if idx == 0:
                first_headers = headers
                first_labels = labels
                subject = headers.get("subject") or subject
            sender = headers.get("from") or "Unknown"
            to_field = headers.get("to") or ""
            for person in [sender] + [p.strip() for p in to_field.split(",") if p.strip()]:
                if person and person not in participants:
                    participants.append(person)
            msg_dt = _parse_email_date(headers.get("date"))
            if msg_dt and (latest_dt is None or msg_dt > latest_dt):
                latest_dt = msg_dt
            if msg.get("historyId"):
                latest_hid = str(msg["historyId"])

            body = extract_body_from_mime_payload(payload)
            if not body:
                body = normalize_whitespace(msg.get("snippet") or "")
            if body:
                ts_label = msg_dt.strftime("%Y-%m-%d %H:%M UTC") if msg_dt else headers.get("date", "")
                turns.append(f"[{ts_label}] {sender}:\n{body}")

        combined_body = normalize_whitespace("\n\n---\n\n".join(turns))
        primary_author = first_headers.get("from") or (participants[0] if participants else None)
        relevant, score, skip_reason = evaluate_email_relevance(
            subject=subject,
            sender=primary_author or "",
            body_text=combined_body,
            headers=first_headers,
            label_ids=first_labels,
        )
        if not relevant:
            return None, {"external_id": f"thread:{thread_id}", "title": subject, "reason": skip_reason}, latest_hid

        record = NormalizedSourceRecord(
            external_id=f"thread:{thread_id}",
            thread_id=thread_id,
            provider="gmail",
            source_type="email_thread",
            title=subject,
            author=primary_author,
            participants=participants[:15],
            project_hint=infer_project_from_text(subject, combined_body, fallback="Gmail Threads"),
            source_url=f"https://mail.google.com/mail/u/0/#all/{thread_id}",
            source_timestamp=latest_dt,
            content=f"Email Thread Subject: {subject}\nParticipants: {', '.join(participants[:8])}\n\n{combined_body}",
            raw_metadata={
                "thread_id": thread_id,
                "message_count": len(messages),
                "labels": sorted({lbl for m in messages for lbl in (m.get("labelIds") or [])}),
            },
            visibility="workspace",
            relevance_score=score,
        )
        return record, None, latest_hid

    def fetch_incremental(
        self,
        *,
        access_token: Optional[str],
        sync_state: Optional[dict[str, Any]],
        sync_config: dict[str, Any],
        limit: int = 25,
    ) -> SyncFetchResult:
        if not access_token:
            raise ConnectorError("Gmail access token is missing; connect Gmail first.", status_code=401, code="token_missing")

        settings = get_settings()
        consent_ok = bool(sync_config.get("policy_consent_accepted")) or settings.GMAIL_POLICY_MODE == "workspace_approved"
        if not consent_ok:
            raise ConnectorError(
                "Gmail policy consent has not been accepted for this workspace.",
                status_code=403,
                code="gmail_consent_required",
            )

        bounded_limit = min(max(int(sync_config.get("limit") or limit), 1), 50)
        cursor_value = (sync_state or {}).get("cursor_value")
        cursor_type = (sync_state or {}).get("cursor_type")
        resynced = False
        deleted_ids: list[str] = []
        latest_hid: Optional[str] = None

        if cursor_type == "history_id" and cursor_value:
            thread_ids, deleted_ids, latest_hid, expired = self._collect_thread_ids_from_history(
                access_token, str(cursor_value), bounded_limit
            )
            if expired:
                resynced = True
                thread_ids, latest_hid = self._collect_thread_ids_initial(access_token, sync_config, bounded_limit)
        else:
            thread_ids, latest_hid = self._collect_thread_ids_initial(access_token, sync_config, bounded_limit)

        required_labels = {str(x) for x in (sync_config.get("label_ids") or []) if x}
        records: list[NormalizedSourceRecord] = []
        skipped: list[dict[str, Any]] = []

        for tid in thread_ids:
            record, skipped_info, msg_hid = self._fetch_and_normalize_thread(
                access_token=access_token,
                thread_id=tid,
                required_labels=required_labels,
            )
            if msg_hid and (not latest_hid or (msg_hid.isdigit() and latest_hid.isdigit() and int(msg_hid) > int(latest_hid))):
                latest_hid = msg_hid
            if record:
                records.append(record)
            elif skipped_info:
                skipped.append(skipped_info)

        return SyncFetchResult(
            records=records,
            deleted_external_ids=deleted_ids,
            skipped_items=skipped,
            scanned_count=len(thread_ids),
            cursor_type="history_id" if latest_hid else None,
            cursor_value=latest_hid,
            metadata_updates={"resynced_from_expired_history": resynced},
        )
