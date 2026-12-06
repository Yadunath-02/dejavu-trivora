"""Unified Live Connector Query Router for Ask DejaVu across Google Workspace, GitHub, and all catalog connectors."""

from __future__ import annotations

import base64
from datetime import datetime, timedelta
import re
from typing import Any, Callable, Optional
from zoneinfo import ZoneInfo

import httpx

from backend.ai import generate_json
from backend.integrations.google.oauth import refresh_google_access_token
from backend.models import Citation, QAResponse
from backend.services.api_key_integrations import (
    _decrypt_secret_optional,
    _encrypt_secret_optional,
    _escape_drive_q,
    _find_google_credentials_row,
    _load_all_app_integrations,
    _upsert_app_integration_row,
    get_integrations_status,
)
from backend.services.normalization_service import http_request_with_retry, normalize_whitespace

IST = ZoneInfo("Asia/Kolkata")
_DRIVE_API_BASE = "https://www.googleapis.com/drive/v3"
_CALENDAR_API_BASE = "https://www.googleapis.com/calendar/v3"


class _AuthExpiredError(Exception):
    """Raised when a connected integration returns 401/403 or invalid_auth."""


def _connector_display_name(cid: str, custom_name: Optional[str] = None) -> str:
    if custom_name:
        return custom_name
    labels = {
        "google_workspace": "Google Workspace",
        "gmail": "Gmail",
        "google_calendar": "Google Calendar",
        "google_drive": "Google Drive",
        "google_docs": "Google Docs",
        "google_sheets": "Google Sheets",
        "google_slides": "Google Slides",
        "github": "GitHub",
        "slack": "Slack",
        "notion": "Notion",
        "linear": "Linear",
        "jira": "Jira",
        "figma": "Figma",
        "canva": "Canva",
        "microsoft_teams": "Microsoft Teams",
        "dropbox": "Dropbox",
        "supabase": "Supabase",
        "firebase": "Firebase",
        "zoho_crm": "Zoho CRM",
        "zoho_desk": "Zoho Desk",
    }
    return labels.get(cid, cid.replace("_", " ").title())


def _extract_suggestions(answer_text: str) -> tuple[str, list[str]]:
    import json

    raw = (answer_text or "").strip()
    if not raw:
        return "", []
    match = re.search(r"(?:^|\n)\s*SUGGESTIONS\s*:\s*(\[[\s\S]*?\])\s*$", raw, flags=re.IGNORECASE)
    if not match:
        return raw, []
    clean = raw[: match.start()].rstrip()
    parsed: list[str] = []
    try:
        arr = json.loads(match.group(1))
        if isinstance(arr, list):
            parsed = [str(x).strip() for x in arr if str(x).strip()][:2]
    except Exception:
        parsed = []
    return clean, parsed


def _make_direct_response(
    *,
    supabase: Any,
    persist_fn: Optional[Callable[..., None]],
    question: str,
    answer: str,
    session_id: Optional[str],
    retrieval_query: str,
    evidence_status: str = "sufficient",
    confidence_note: str = "",
    citations: Optional[list[Citation]] = None,
    suggestions: Optional[list[str]] = None,
) -> QAResponse:
    resp = QAResponse(
        question=question,
        answer=answer,
        evidence_status=evidence_status,  # type: ignore[arg-type]
        evidence_sufficiency=evidence_status,  # type: ignore[arg-type]
        confidence_note=confidence_note,
        proactive_insight="",
        suggested_followups=(suggestions or [])[:2],
        suggestions=(suggestions or [])[:2],
        resolved_query=(retrieval_query if retrieval_query != question else None),
        session_id=session_id,
        citations=citations or [],
        conflicts_found=[],
        related_people=[],
    )
    if persist_fn and supabase:
        persist_fn(supabase, session_id, question, resp.answer, resp.citations)
    return resp


def _synthesize_live_response(
    *,
    supabase: Any,
    persist_fn: Optional[Callable[..., None]],
    connector_id: str,
    connector_name: str,
    question: str,
    retrieval_query: str,
    session_id: Optional[str],
    history: Optional[list[dict[str, str]]],
    verified_block: str,
    fallback_answer: str,
    citations: list[Citation],
    default_suggestions: list[str],
) -> QAResponse:
    history_block = "\n".join(
        f"User: {h['question']}\nDejaVu: {h['answer'][:450]}"
        for h in (history or [])
    )
    prompt = (
        f"User Question: {question}\n"
        f"Resolved Query: {retrieval_query}\n\n"
        f"<conversation_history>\n{history_block if history_block else 'None'}\n</conversation_history>\n\n"
        f"The verified data below came directly from the user's connected **{connector_name}** integration.\n"
        "All counts and breakdowns are pre-computed in Python—state those exact numbers without altering them.\n"
        "Respond with clean, natural Gemini-grade Markdown, cite inline with [1], [2], and append "
        "`SUGGESTIONS: [\"...\", \"...\"]` at the end.\n\n"
        f"{verified_block}\n\n"
        "Return strict JSON with keys: answer, evidence_status ('sufficient'), confidence_note."
    )
    try:
        llm_res = generate_json(
            prompt=prompt,
            system_instruction=(
                "You are DejaVu, a sharp, helpful conversational AI assistant. "
                "Report only verified facts and exact Python counts from the connected integration payload. "
                "Never extrapolate or invent records, counts, dates, or links."
            ),
            default={"answer": "", "evidence_status": "sufficient", "confidence_note": f"Answered from live {connector_name} API."},
            temperature=0.0,
        )
    except Exception:
        llm_res = {}

    raw_status = str(llm_res.get("evidence_status") or "").strip().lower() if isinstance(llm_res, dict) else ""
    answer_text = str(llm_res.get("answer") or "").strip() if isinstance(llm_res, dict) else ""
    answer_text, suggestions = _extract_suggestions(answer_text)

    if not answer_text or raw_status == "insufficient":
        answer_text = fallback_answer
    if not suggestions:
        suggestions = default_suggestions

    referenced = {int(n) for n in re.findall(r"\[(\d+)\]", answer_text)}
    filtered_cites = [c for c in citations if c.ref in referenced] or citations[:4]
    return _make_direct_response(
        supabase=supabase,
        persist_fn=persist_fn,
        question=question,
        answer=answer_text,
        session_id=session_id,
        retrieval_query=retrieval_query,
        evidence_status="sufficient",
        confidence_note=str(
            (llm_res.get("confidence_note") if isinstance(llm_res, dict) else None)
            or f"Answered via live read-only {connector_name} query."
        ),
        citations=filtered_cites,
        suggestions=suggestions[:2],
    )


def _find_connector_row(connector_id: str, team_id: Optional[str] = None) -> dict[str, Any]:
    """Look up a stored connector row (team-scoped first, then global)."""
    all_rows = _load_all_app_integrations()
    keys: list[str] = []
    if team_id:
        keys.extend([f"{team_id}:{connector_id}", f"{connector_id}:{team_id}"])
    keys.append(connector_id)
    for k in keys:
        row = all_rows.get(k)
        if isinstance(row, dict) and row.get("connected") is True:
            return row
    for k, row in all_rows.items():
        if isinstance(row, dict) and (k == connector_id or k.endswith(f":{connector_id}")) and row.get("connected") is True:
            return row
    return {}


def _get_google_oauth_bundle(team_id: Optional[str] = None) -> tuple[str, str, dict[str, Any]]:
    row = _find_google_credentials_row(team_id=team_id)
    if not row:
        return "", "", {}
    access_token = _decrypt_secret_optional(row.get("api_key"))
    refresh_token = _decrypt_secret_optional(row.get("refresh_token"))
    if refresh_token and not access_token:
        try:
            refreshed = refresh_google_access_token(refresh_token=refresh_token)
            access_token = str(refreshed.get("access_token") or "")
        except Exception:
            access_token = ""
    return access_token, refresh_token, row


def _google_get_with_refresh(
    url: str,
    access_token: str,
    refresh_token: str,
    row: dict[str, Any],
    *,
    params: Optional[dict[str, Any]] = None,
    timeout: float = 15.0,
) -> tuple[httpx.Response, str]:
    tok = access_token

    def _send(bearer: str) -> httpx.Response:
        return http_request_with_retry(
            lambda: httpx.get(
                url,
                headers={"Authorization": f"Bearer {bearer}", "Accept": "application/json"},
                params=params,
                timeout=timeout,
            )
        )

    resp = _send(tok)
    if resp.status_code == 401 and refresh_token:
        try:
            refreshed = refresh_google_access_token(refresh_token=refresh_token)
            tok = str(refreshed.get("access_token") or tok)
            from datetime import timezone as _tz

            _upsert_app_integration_row(
                {
                    **row,
                    "provider": row.get("provider") or "google_workspace",
                    "api_key": _encrypt_secret_optional(tok),
                    "updated_at": datetime.now(_tz.utc).isoformat(),
                }
            )
        except Exception as exc:
            raise _AuthExpiredError("Google OAuth token expired.") from exc
        resp = _send(tok)
    if resp.status_code in {401, 403}:
        raise _AuthExpiredError("Google OAuth token expired or lacks required scope.")
    return resp, tok


# ---------------- Google Workspace Live Adapters ---------------- #


def _format_ist_dt(raw: str) -> str:
    s = (raw or "").strip()
    if not s:
        return ""
    if len(s) == 10 and re.match(r"^\d{4}-\d{2}-\d{2}$", s):
        return f"{s} (All day)"
    try:
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=IST)
        else:
            dt = dt.astimezone(IST)
        return dt.strftime("%a, %d %b %Y, %I:%M %p IST")
    except Exception:
        return s


def _handle_google_calendar(
    *,
    supabase: Any,
    persist_fn: Optional[Callable[..., None]],
    question: str,
    retrieval_query: str,
    session_id: Optional[str],
    history: Optional[list[dict[str, str]]],
    team_id: Optional[str],
    return_none_if_empty: bool = False,
) -> Optional[QAResponse]:
    access_token, refresh_token, row = _get_google_oauth_bundle(team_id)
    if not access_token and not refresh_token:
        return None

    q_lower = f"{question} {retrieval_query}".lower()
    now_ist = datetime.now(IST)
    start_today = now_ist.replace(hour=0, minute=0, second=0, microsecond=0)

    params: dict[str, Any] = {
        "singleEvents": "true",
        "orderBy": "startTime",
        "maxResults": 50,
    }
    window_label = "Upcoming 30 days"
    if "today" in q_lower:
        params["timeMin"] = start_today.isoformat()
        params["timeMax"] = (start_today + timedelta(days=1)).isoformat()
        window_label = f"Today ({start_today.strftime('%d %b %Y')})"
    elif "tomorrow" in q_lower:
        tmw = start_today + timedelta(days=1)
        params["timeMin"] = tmw.isoformat()
        params["timeMax"] = (tmw + timedelta(days=1)).isoformat()
        window_label = f"Tomorrow ({tmw.strftime('%d %b %Y')})"
    elif "this week" in q_lower:
        params["timeMin"] = start_today.isoformat()
        params["timeMax"] = (start_today + timedelta(days=7)).isoformat()
        window_label = "This week (next 7 days)"
    elif "next week" in q_lower:
        nw = start_today + timedelta(days=7)
        params["timeMin"] = nw.isoformat()
        params["timeMax"] = (nw + timedelta(days=7)).isoformat()
        window_label = "Next week"
    else:
        params["timeMin"] = (start_today - timedelta(days=1)).isoformat()
        params["timeMax"] = (start_today + timedelta(days=30)).isoformat()

    stop = {
        "a", "an", "and", "are", "any", "about", "at", "be", "calendar", "check", "deadline",
        "do", "does", "event", "events", "for", "from", "google", "have", "how", "i", "in",
        "is", "list", "many", "meeting", "meetings", "my", "next", "of", "on", "schedule",
        "scheduled", "show", "this", "to", "today", "tomorrow", "upcoming", "week", "what",
        "when", "which", "with", "you",
    }
    kw = [t for t in re.findall(r"[a-zA-Z0-9_-]+", retrieval_query or question) if t.lower() not in stop and len(t) >= 3]
    if kw:
        params["q"] = " ".join(kw[:4])

    resp, access_token = _google_get_with_refresh(
        f"{_CALENDAR_API_BASE}/calendars/primary/events",
        access_token,
        refresh_token,
        row,
        params=params,
    )
    if resp.status_code != 200:
        return None
    items = resp.json().get("items") or []
    if not items and "q" in params:
        # Retry without narrow q filter in case user asked e.g. "status"
        params.pop("q", None)
        resp, _ = _google_get_with_refresh(
            f"{_CALENDAR_API_BASE}/calendars/primary/events",
            access_token,
            refresh_token,
            row,
            params=params,
        )
        if resp.status_code == 200:
            items = resp.json().get("items") or []

    print(f"[CONNECTOR LIVE] google_calendar -> {len(items)} items")

    if not items:
        return _make_direct_response(
            supabase=supabase,
            persist_fn=persist_fn,
            question=question,
            answer=f"You have **0 events** on your primary Google Calendar for **{window_label}**.",
            session_id=session_id,
            retrieval_query=retrieval_query,
            confidence_note="Checked live Google Calendar API.",
            suggestions=["Show all upcoming events this week", "Check my unread Gmail messages"],
        )

    lines: list[str] = []
    citations: list[Citation] = []
    for idx, ev in enumerate(items[:25], start=1):
        title = str(ev.get("summary") or "(No title)")
        start_raw = str((ev.get("start") or {}).get("dateTime") or (ev.get("start") or {}).get("date") or "")
        end_raw = str((ev.get("end") or {}).get("dateTime") or (ev.get("end") or {}).get("date") or "")
        when_str = _format_ist_dt(start_raw)
        end_str = _format_ist_dt(end_raw)
        loc = str(ev.get("location") or ev.get("hangoutLink") or "").strip()
        attendees = [
            str(a.get("email") or a.get("displayName") or "")
            for a in (ev.get("attendees") or [])[:6]
            if isinstance(a, dict)
        ]
        url = str(ev.get("htmlLink") or "https://calendar.google.com")
        lines.append(
            f"[{idx}] {title} | Start: {when_str}"
            + (f" | End: {end_str}" if end_str else "")
            + (f" | Where: {loc}" if loc else "")
            + (f" | Attendees: {', '.join(a for a in attendees if a)}" if attendees else "")
        )
        if len(citations) < 6:
            citations.append(
                Citation(
                    ref=idx,
                    doc_title=title,
                    page=1,
                    quote=f"{when_str}" + (f" · {loc}" if loc else ""),
                    source_type="calendar_event",
                    similarity=0.96,
                    source_provider="google_calendar",
                    source_url=url,
                    sender=str(((ev.get("organizer") or {}).get("email")) or "Google Calendar"),
                    date=when_str,
                )
            )

    verified = (
        f"VERIFIED GOOGLE CALENDAR SUMMARY ({window_label})\n"
        f"- Exact matching event count: {len(items)}\n\n"
        + "\n".join(lines)
    )
    fallback_lines = [f"You have **{len(items)} events** on Google Calendar ({window_label}):", ""]
    for idx, ev in enumerate(items[:8], start=1):
        title = str(ev.get("summary") or "(No title)")
        when_str = _format_ist_dt(str((ev.get("start") or {}).get("dateTime") or (ev.get("start") or {}).get("date") or ""))
        ref_tag = f" [{idx}]" if idx <= len(citations) else ""
        fallback_lines.append(f"- **{title}**{ref_tag} — {when_str}")

    return _synthesize_live_response(
        supabase=supabase,
        persist_fn=persist_fn,
        connector_id="google_calendar",
        connector_name="Google Calendar",
        question=question,
        retrieval_query=retrieval_query,
        session_id=session_id,
        history=history,
        verified_block=verified,
        fallback_answer="\n".join(fallback_lines),
        citations=citations,
        default_suggestions=["What meetings do I have tomorrow?", "Show my schedule for this week"],
    )


def _handle_google_drive_filtered(
    *,
    supabase: Any,
    persist_fn: Optional[Callable[..., None]],
    connector_id: str,
    connector_name: str,
    target_mime: str,
    question: str,
    retrieval_query: str,
    session_id: Optional[str],
    history: Optional[list[dict[str, str]]],
    team_id: Optional[str],
    return_none_if_empty: bool = False,
) -> Optional[QAResponse]:
    access_token, refresh_token, row = _get_google_oauth_bundle(team_id)
    if not access_token and not refresh_token:
        return None

    stop = {
        "a", "an", "and", "are", "about", "any", "check", "circular", "deck", "doc", "docs",
        "document", "documents", "find", "for", "from", "google", "have", "how", "i", "in",
        "is", "list", "many", "my", "notes", "of", "on", "pitch", "ppt", "presentation",
        "read", "report", "shared", "show", "slide", "slides", "spec", "summarize", "the",
        "this", "to", "what", "which", "with", "you",
    }
    terms = [
        t for t in re.findall(r"[a-zA-Z0-9_-]+", f"{question} {retrieval_query}")
        if t.lower() not in stop and len(t) >= 3
    ][:5]

    base = f"trashed = false and mimeType = '{target_mime}'"
    q_str = base
    if terms:
        clauses = [f"(name contains '{_escape_drive_q(t)}' or fullText contains '{_escape_drive_q(t)}')" for t in terms[:3]]
        q_str = f"{base} and ({' or '.join(clauses)})"

    params = {
        "q": q_str,
        "pageSize": "20",
        "includeItemsFromAllDrives": "true",
        "supportsAllDrives": "true",
        "corpora": "allDrives",
        "fields": "files(id,name,mimeType,modifiedTime,webViewLink,owners)",
        "orderBy": "modifiedTime desc",
    }
    resp, access_token = _google_get_with_refresh(
        f"{_DRIVE_API_BASE}/files", access_token, refresh_token, row, params=params
    )
    files = (resp.json().get("files") or []) if resp.status_code == 200 else []
    if not files and terms:
        params["q"] = base
        resp, access_token = _google_get_with_refresh(
            f"{_DRIVE_API_BASE}/files", access_token, refresh_token, row, params=params
        )
        files = (resp.json().get("files") or []) if resp.status_code == 200 else []

    print(f"[CONNECTOR LIVE] {connector_id} -> {len(files)} items")

    if not files:
        if return_none_if_empty:
            return None
        return _make_direct_response(
            supabase=supabase,
            persist_fn=persist_fn,
            question=question,
            answer=f"No matching files were found in your connected **{connector_name}**.",
            session_id=session_id,
            retrieval_query=retrieval_query,
            confidence_note=f"Checked live {connector_name} via Google Drive API.",
        )

    blocks: list[str] = []
    citations: list[Citation] = []
    for idx, f in enumerate(files[:5], start=1):
        fid = str(f.get("id") or "")
        name = str(f.get("name") or "Untitled")
        mod = str(f.get("modifiedTime") or "")[:10]
        url = str(f.get("webViewLink") or f"https://drive.google.com/file/d/{fid}/view")
        owners = ", ".join(
            str(o.get("displayName") or o.get("emailAddress") or "")
            for o in (f.get("owners") or [])
            if isinstance(o, dict)
        ) or connector_name
        exp_resp, access_token = _google_get_with_refresh(
            f"{_DRIVE_API_BASE}/files/{fid}/export",
            access_token,
            refresh_token,
            row,
            params={"mimeType": "text/plain"},
            timeout=20.0,
        )
        body = normalize_whitespace(exp_resp.text)[:3000] if exp_resp.status_code == 200 else "(Empty file)"
        blocks.append(f"[{idx}] {name} | Owner: {owners} | Modified: {mod}\n{body}")
        citations.append(
            Citation(
                ref=idx,
                doc_title=name,
                page=1,
                quote=body[:300],
                source_type=connector_id,
                similarity=0.95,
                source_provider="google_drive",
                source_url=url,
                sender=owners,
                date=mod,
            )
        )

    verified = (
        f"VERIFIED {connector_name.upper()} RESULTS\n"
        f"- Matching files found: {len(files)}\n\n"
        + "\n\n".join(blocks)
    )
    fallback = (
        f"I found **{len(files)} {connector_name}** file(s) matching your query, led by **{files[0].get('name')}** [1].\n\n"
        + "\n".join(
            f"- **{f.get('name')}** [{i}] — modified {str(f.get('modifiedTime') or '')[:10]}"
            for i, f in enumerate(files[:5], start=1)
        )
    )
    return _synthesize_live_response(
        supabase=supabase,
        persist_fn=persist_fn,
        connector_id=connector_id,
        connector_name=connector_name,
        question=question,
        retrieval_query=retrieval_query,
        session_id=session_id,
        history=history,
        verified_block=verified,
        fallback_answer=fallback,
        citations=citations,
        default_suggestions=[f"Summarize {files[0].get('name', 'the latest file')}", "List other recent files in Google Drive"],
    )


# ---------------- Third-Party & Custom Live Adapters ---------------- #


def _search_terms(question: str, retrieval_query: str) -> str:
    stop = {
        "a", "an", "and", "any", "are", "about", "canva", "channel", "channels", "crm", "deals",
        "design", "designs", "desk", "dropbox", "figma", "find", "firebase", "firestore", "for",
        "from", "have", "how", "i", "in", "is", "issue", "issues", "jira", "leads", "linear",
        "list", "many", "messages", "microsoft", "my", "notion", "of", "on", "open", "page",
        "pages", "pr", "prs", "recent", "repo", "show", "slack", "supabase", "table", "tables",
        "teams", "the", "this", "ticket", "tickets", "to", "what", "which", "with", "zoho",
    }
    words = [w for w in re.findall(r"[a-zA-Z0-9_-]+", f"{question} {retrieval_query}") if w.lower() not in stop and len(w) >= 2]
    return " ".join(words[:5])


def _handle_slack(row: dict[str, Any], token: str, question: str, rq: str) -> dict[str, Any]:
    headers = {"Authorization": f"Bearer {token}", "Accept": "application/json"}
    ch_resp = http_request_with_retry(
        lambda: httpx.get("https://slack.com/api/conversations.list", headers=headers, params={"types": "public_channel,private_channel", "limit": 30}, timeout=12.0)
    )
    if ch_resp.status_code in {401, 403}:
        raise _AuthExpiredError("Slack auth failed")
    ch_json = ch_resp.json() if ch_resp.status_code == 200 else {}
    if ch_json.get("error") in {"invalid_auth", "token_revoked", "account_inactive", "not_authed"}:
        raise _AuthExpiredError(ch_json.get("error"))
    channels = ch_json.get("channels") or []

    msgs: list[dict[str, str]] = []
    q_terms = _search_terms(question, rq)
    if q_terms:
        s_resp = http_request_with_retry(
            lambda: httpx.get("https://slack.com/api/search.messages", headers=headers, params={"query": q_terms, "count": 15}, timeout=12.0)
        )
        s_json = s_resp.json() if s_resp.status_code == 200 else {}
        if s_json.get("ok"):
            for m in ((s_json.get("messages") or {}).get("matches") or [])[:15]:
                msgs.append({
                    "channel": str((m.get("channel") or {}).get("name") or "general"),
                    "user": str(m.get("username") or m.get("user") or "member"),
                    "text": normalize_whitespace(str(m.get("text") or ""))[:400],
                    "url": str(m.get("permalink") or "https://slack.com"),
                })

    if not msgs and channels:
        for ch in channels[:3]:
            cid = str(ch.get("id") or "")
            cname = str(ch.get("name") or cid)
            h_resp = http_request_with_retry(
                lambda c=cid: httpx.get("https://slack.com/api/conversations.history", headers=headers, params={"channel": c, "limit": 8}, timeout=10.0)
            )
            h_json = h_resp.json() if h_resp.status_code == 200 else {}
            if h_json.get("ok"):
                for m in (h_json.get("messages") or [])[:6]:
                    txt = normalize_whitespace(str(m.get("text") or ""))
                    if txt:
                        msgs.append({"channel": cname, "user": str(m.get("user") or "member"), "text": txt[:400], "url": "https://slack.com"})

    total = len(msgs) or len(channels)
    print(f"[CONNECTOR LIVE] slack -> {total} items")
    cites = [
        Citation(ref=i, doc_title=f"#{m['channel']} ({m['user']})", page=1, quote=m["text"][:280], source_type="slack_message", similarity=0.95, source_provider="slack", source_url=m["url"], sender=m["user"])
        for i, m in enumerate(msgs[:5], start=1)
    ] or [Citation(ref=1, doc_title="Slack Workspace", page=1, quote=f"{len(channels)} accessible channels", source_type="slack_channel", similarity=0.9, source_provider="slack", source_url="https://slack.com")]
    verified = (
        f"VERIFIED SLACK DATA\n- Channels accessible: {len(channels)}\n- Matching/recent messages retrieved: {len(msgs)}\n\n"
        + ("\n".join(f"[{i}] #{m['channel']} ({m['user']}): {m['text']}" for i, m in enumerate(msgs[:15], start=1))
           or f"Channels: {', '.join('#' + str(c.get('name')) for c in channels[:15])}")
    )
    fallback = f"Connected to Slack with **{len(channels)} accessible channels** and **{len(msgs)} matching messages** [1]."
    return {"verified": verified, "fallback": fallback, "citations": cites, "suggestions": ["Summarize recent Slack channel decisions", "Search Slack for blockers or releases"]}


def _handle_notion(row: dict[str, Any], token: str, question: str, rq: str) -> dict[str, Any]:
    headers = {"Authorization": f"Bearer {token}", "Notion-Version": "2022-06-28", "Content-Type": "application/json"}
    q_terms = _search_terms(question, rq)
    payload: dict[str, Any] = {"page_size": 15}
    if q_terms:
        payload["query"] = q_terms
    resp = http_request_with_retry(
        lambda: httpx.post("https://api.notion.com/v1/search", headers=headers, json=payload, timeout=15.0)
    )
    if resp.status_code in {401, 403}:
        raise _AuthExpiredError("Notion auth failed")
    results = (resp.json().get("results") or []) if resp.status_code == 200 else []
    if not results and q_terms:
        resp2 = http_request_with_retry(
            lambda: httpx.post("https://api.notion.com/v1/search", headers=headers, json={"page_size": 15}, timeout=15.0)
        )
        results = (resp2.json().get("results") or []) if resp2.status_code == 200 else []

    print(f"[CONNECTOR LIVE] notion -> {len(results)} items")
    items_out: list[str] = []
    cites: list[Citation] = []
    for idx, r in enumerate(results[:8], start=1):
        rid = str(r.get("id") or "")
        obj = str(r.get("object") or "page")
        url = str(r.get("url") or "https://www.notion.so")
        title = "Untitled"
        props = r.get("properties") or {}
        if obj == "database" and r.get("title"):
            title = "".join(t.get("plain_text", "") for t in (r.get("title") or [])) or "Untitled Database"
        elif isinstance(props, dict):
            for pval in props.values():
                if isinstance(pval, dict) and pval.get("type") == "title":
                    title = "".join(t.get("plain_text", "") for t in (pval.get("title") or [])) or title
                    break
        snippet = ""
        if idx <= 3 and obj == "page" and rid:
            b_resp = http_request_with_retry(
                lambda pid=rid: httpx.get(f"https://api.notion.com/v1/blocks/{pid}/children", headers=headers, params={"page_size": 30}, timeout=10.0)
            )
            if b_resp.status_code == 200:
                texts: list[str] = []
                for blk in b_resp.json().get("results") or []:
                    btype = blk.get("type")
                    rich = (blk.get(btype) or {}).get("rich_text") if isinstance(blk.get(btype), dict) else None
                    if isinstance(rich, list):
                        line = "".join(rt.get("plain_text", "") for rt in rich)
                        if line.strip():
                            texts.append(line.strip())
                snippet = normalize_whitespace(" ".join(texts))[:1200]
        items_out.append(f"[{idx}] ({obj}) {title} | {url}\n{snippet}" if snippet else f"[{idx}] ({obj}) {title} | {url}")
        if idx <= 5:
            cites.append(Citation(ref=idx, doc_title=title, page=1, quote=(snippet or f"Notion {obj}")[:280], source_type="notion_page", similarity=0.95, source_provider="notion", source_url=url))

    verified = f"VERIFIED NOTION RESULTS\n- Matching pages/databases: {len(results)}\n\n" + ("\n\n".join(items_out) or "No pages returned.")
    fallback = f"Found **{len(results)} Notion items**" + (f", led by **{cites[0].doc_title}** [1]." if cites else ".")
    return {"verified": verified, "fallback": fallback, "citations": cites, "suggestions": ["Summarize the top Notion page", "Search Notion for runbooks or ADRs"]}


def _handle_linear(row: dict[str, Any], token: str, question: str, rq: str) -> dict[str, Any]:
    auth_val = token if token.startswith("lin_api_") else f"Bearer {token}"
    headers = {"Authorization": auth_val, "Content-Type": "application/json"}
    gql = {
        "query": "{ viewer { name email } teams { nodes { key name } } issues(first: 50, orderBy: updatedAt) { nodes { identifier title priorityLabel state { name type } assignee { name } url updatedAt } } }"
    }
    resp = http_request_with_retry(
        lambda: httpx.post("https://api.linear.app/graphql", headers=headers, json=gql, timeout=15.0)
    )
    if resp.status_code in {401, 403}:
        raise _AuthExpiredError("Linear auth failed")
    data = (resp.json().get("data") or {}) if resp.status_code == 200 else {}
    if resp.json().get("errors") and not data:
        raise _AuthExpiredError("Linear API error or invalid token")

    issues = ((data.get("issues") or {}).get("nodes") or [])
    teams = ((data.get("teams") or {}).get("nodes") or [])
    status_counts: dict[str, int] = {}
    for iss in issues:
        st = str(((iss.get("state") or {}).get("name")) or "Unknown")
        status_counts[st] = status_counts.get(st, 0) + 1

    print(f"[CONNECTOR LIVE] linear -> {len(issues)} items")
    lines: list[str] = []
    cites: list[Citation] = []
    for idx, iss in enumerate(issues[:20], start=1):
        ident = str(iss.get("identifier") or "")
        title = str(iss.get("title") or "")
        st = str(((iss.get("state") or {}).get("name")) or "")
        prio = str(iss.get("priorityLabel") or "")
        assignee = str(((iss.get("assignee") or {}).get("name")) or "Unassigned")
        url = str(iss.get("url") or "https://linear.app")
        upd = str(iss.get("updatedAt") or "")[:10]
        lines.append(f"[{idx}] {ident}: {title} | State: {st} | Priority: {prio} | Assignee: {assignee} | Updated: {upd}")
        if idx <= 5:
            cites.append(Citation(ref=idx, doc_title=f"{ident}: {title}", page=1, quote=f"{st} · {prio} · {assignee}", source_type="linear_issue", similarity=0.95, source_provider="linear", source_url=url, sender=assignee, date=upd))

    verified = (
        f"VERIFIED LINEAR DATA\n- Teams: {', '.join(t.get('name', '') for t in teams) or 'None'}\n"
        f"- Issues retrieved: {len(issues)}\n- Status counts: {status_counts}\n\n" + "\n".join(lines)
    )
    breakdown = ", ".join(f"**{k}**: {v}" for k, v in status_counts.items()) or "None"
    fallback = f"Found **{len(issues)} Linear issues** ({breakdown}) [1]."
    return {"verified": verified, "fallback": fallback, "citations": cites, "suggestions": ["Show open high-priority Linear issues", "Group Linear issues by assignee"]}


def _handle_jira(row: dict[str, Any], token: str, question: str, rq: str) -> dict[str, Any]:
    cfg = row.get("config") or {}
    domain = str(cfg.get("domain") or cfg.get("base_url") or "").strip().replace("https://", "").replace("http://", "").rstrip("/")
    email = str(cfg.get("email") or "").strip()
    if not domain:
        raise ValueError("Jira site domain is missing. Add your Atlassian site domain (e.g. company.atlassian.net) under Connectors -> Jira.")
    if email:
        basic = base64.b64encode(f"{email}:{token}".encode("utf-8")).decode("ascii")
        auth_header = f"Basic {basic}"
    else:
        auth_header = f"Bearer {token}"
    headers = {"Authorization": auth_header, "Accept": "application/json"}
    resp = http_request_with_retry(
        lambda: httpx.get(
            f"https://{domain}/rest/api/3/search/jql",
            headers=headers,
            params={"jql": "ORDER BY updated DESC", "maxResults": 40, "fields": "summary,status,assignee,priority,updated,issuetype"},
            timeout=15.0,
        )
    )
    if resp.status_code in {401, 403}:
        raise _AuthExpiredError("Jira auth failed")
    issues = (resp.json().get("issues") or []) if resp.status_code == 200 else []
    status_counts: dict[str, int] = {}
    for iss in issues:
        st = str((((iss.get("fields") or {}).get("status") or {}).get("name")) or "Unknown")
        status_counts[st] = status_counts.get(st, 0) + 1

    print(f"[CONNECTOR LIVE] jira -> {len(issues)} items")
    lines: list[str] = []
    cites: list[Citation] = []
    for idx, iss in enumerate(issues[:20], start=1):
        key = str(iss.get("key") or "")
        flds = iss.get("fields") or {}
        summary = str(flds.get("summary") or "")
        st = str(((flds.get("status") or {}).get("name")) or "")
        assignee = str(((flds.get("assignee") or {}).get("displayName")) or "Unassigned")
        upd = str(flds.get("updated") or "")[:10]
        url = f"https://{domain}/browse/{key}"
        lines.append(f"[{idx}] {key}: {summary} | Status: {st} | Assignee: {assignee} | Updated: {upd}")
        if idx <= 5:
            cites.append(Citation(ref=idx, doc_title=f"{key}: {summary}", page=1, quote=f"{st} · {assignee}", source_type="jira_issue", similarity=0.95, source_provider="jira", source_url=url, sender=assignee, date=upd))

    verified = f"VERIFIED JIRA DATA ({domain})\n- Total retrieved issues: {len(issues)}\n- Status counts: {status_counts}\n\n" + "\n".join(lines)
    breakdown = ", ".join(f"**{k}**: {v}" for k, v in status_counts.items()) or "None"
    fallback = f"Found **{len(issues)} Jira issues** on `{domain}` ({breakdown}) [1]."
    return {"verified": verified, "fallback": fallback, "citations": cites, "suggestions": ["Show In Progress Jira tickets", "Summarize recent bug fixes in Jira"]}


def _handle_figma(row: dict[str, Any], token: str, question: str, rq: str) -> dict[str, Any]:
    headers = {"X-Figma-Token": token}
    me_resp = http_request_with_retry(lambda: httpx.get("https://api.figma.com/v1/me", headers=headers, timeout=12.0))
    if me_resp.status_code in {401, 403}:
        raise _AuthExpiredError("Figma auth failed")
    me = me_resp.json() if me_resp.status_code == 200 else {}
    handle = str(me.get("handle") or me.get("email") or "Figma user")
    cfg = row.get("config") or {}
    file_hint = str(cfg.get("extra") or cfg.get("base_url") or "")
    file_match = re.search(r"(?:file/|design/)?([a-zA-Z0-9]{15,30})", file_hint) or re.search(r"(?:file/|design/)([a-zA-Z0-9]{15,30})", question)
    details: list[str] = []
    cites = [Citation(ref=1, doc_title=f"Figma Account ({handle})", page=1, quote=f"Connected Figma profile {handle}", source_type="figma", similarity=0.95, source_provider="figma", source_url="https://www.figma.com")]
    item_count = 1
    if file_match:
        fkey = file_match.group(1)
        f_resp = http_request_with_retry(lambda: httpx.get(f"https://api.figma.com/v1/files/{fkey}", headers=headers, params={"depth": 1}, timeout=12.0))
        if f_resp.status_code == 200:
            fdata = f_resp.json()
            fname = str(fdata.get("name") or fkey)
            details.append(f"File: {fname} (last modified {str(fdata.get('lastModified') or '')[:10]})")
            c_resp = http_request_with_retry(lambda: httpx.get(f"https://api.figma.com/v1/files/{fkey}/comments", headers=headers, timeout=12.0))
            comments = (c_resp.json().get("comments") or []) if c_resp.status_code == 200 else []
            item_count = max(1, len(comments))
            for idx, cm in enumerate(comments[:10], start=2):
                author = str(((cm.get("user") or {}).get("handle")) or "designer")
                msg = normalize_whitespace(str(cm.get("message") or ""))
                details.append(f"[{idx}] {author}: {msg}")
            cites.append(Citation(ref=2, doc_title=fname, page=1, quote=f"{len(comments)} comments retrieved", source_type="figma_file", similarity=0.96, source_provider="figma", source_url=f"https://www.figma.com/file/{fkey}"))
    print(f"[CONNECTOR LIVE] figma -> {item_count} items")
    verified = f"VERIFIED FIGMA DATA (@{handle})\n" + ("\n".join(details) if details else "Connected account verified. Pass a Figma file key or URL in the question or connector settings to inspect file comments.")
    fallback = f"Connected to **Figma** (`@{handle}`) [1]." + (f" Retrieved {len(details)} updates/comments." if details else "")
    return {"verified": verified, "fallback": fallback, "citations": cites, "suggestions": ["Check recent UX comments in a Figma file URL"]}


def _handle_microsoft_teams(row: dict[str, Any], token: str, question: str, rq: str) -> dict[str, Any]:
    headers = {"Authorization": f"Bearer {token}", "Accept": "application/json"}
    teams_resp = http_request_with_retry(lambda: httpx.get("https://graph.microsoft.com/v1.0/me/joinedTeams", headers=headers, timeout=12.0))
    if teams_resp.status_code in {401, 403}:
        raise _AuthExpiredError("Microsoft Teams auth failed")
    teams = (teams_resp.json().get("value") or []) if teams_resp.status_code == 200 else []
    chats_resp = http_request_with_retry(lambda: httpx.get("https://graph.microsoft.com/v1.0/me/chats", headers=headers, params={"$top": 15, "$expand": "lastMessagePreview"}, timeout=12.0))
    chats = (chats_resp.json().get("value") or []) if chats_resp.status_code == 200 else []
    print(f"[CONNECTOR LIVE] microsoft_teams -> {len(teams) + len(chats)} items")
    lines = [f"- Team: {t.get('displayName')}" for t in teams[:10]]
    for idx, ch in enumerate(chats[:10], start=1):
        prev = normalize_whitespace(str(((ch.get("lastMessagePreview") or {}).get("body") or {}).get("content") or ""))
        lines.append(f"[{idx}] Chat ({ch.get('topic') or ch.get('chatType')}): {prev[:250]}")
    cites = [Citation(ref=1, doc_title="Microsoft Teams", page=1, quote=f"{len(teams)} teams, {len(chats)} recent chats", source_type="teams_message", similarity=0.95, source_provider="microsoft_teams", source_url="https://teams.microsoft.com")]
    verified = f"VERIFIED MICROSOFT TEAMS DATA\n- Joined Teams: {len(teams)}\n- Recent Chats: {len(chats)}\n\n" + "\n".join(lines)
    fallback = f"Connected to **Microsoft Teams**: found **{len(teams)} teams** and **{len(chats)} recent chats** [1]."
    return {"verified": verified, "fallback": fallback, "citations": cites, "suggestions": ["Summarize recent Microsoft Teams messages"]}


def _handle_dropbox(row: dict[str, Any], token: str, question: str, rq: str) -> dict[str, Any]:
    headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}
    q_terms = _search_terms(question, rq)
    entries: list[dict[str, Any]] = []
    if q_terms:
        s_resp = http_request_with_retry(
            lambda: httpx.post("https://api.dropboxapi.com/2/files/search_v2", headers=headers, json={"query": q_terms, "options": {"max_results": 20}}, timeout=12.0)
        )
        if s_resp.status_code in {401, 403}:
            raise _AuthExpiredError("Dropbox auth failed")
        if s_resp.status_code == 200:
            for m in s_resp.json().get("matches") or []:
                meta = ((m.get("metadata") or {}).get("metadata") or {})
                if meta:
                    entries.append(meta)
    if not entries:
        l_resp = http_request_with_retry(
            lambda: httpx.post("https://api.dropboxapi.com/2/files/list_folder", headers=headers, json={"path": "", "limit": 30}, timeout=12.0)
        )
        if l_resp.status_code in {401, 403}:
            raise _AuthExpiredError("Dropbox auth failed")
        entries = (l_resp.json().get("entries") or []) if l_resp.status_code == 200 else []
    print(f"[CONNECTOR LIVE] dropbox -> {len(entries)} items")
    cites = [
        Citation(ref=i, doc_title=str(e.get("name") or "Dropbox item"), page=1, quote=str(e.get("path_display") or ""), source_type="dropbox_file", similarity=0.95, source_provider="dropbox", source_url="https://www.dropbox.com/home")
        for i, e in enumerate(entries[:5], start=1)
    ]
    verified = f"VERIFIED DROPBOX FILES\n- Count: {len(entries)}\n\n" + "\n".join(f"- {e.get('name')} ({e.get('path_display')})" for e in entries[:25])
    fallback = f"Found **{len(entries)} files/folders** in Dropbox [1]."
    return {"verified": verified, "fallback": fallback, "citations": cites, "suggestions": ["List files in my Dropbox root folder"]}


def _handle_supabase(row: dict[str, Any], token: str, question: str, rq: str) -> dict[str, Any]:
    cfg = row.get("config") or {}
    base_url = str(cfg.get("base_url") or cfg.get("domain") or "").strip().rstrip("/")
    if not base_url:
        raise ValueError("Supabase Project URL is missing. Add it under Connectors -> Supabase.")
    if not base_url.startswith("http"):
        base_url = f"https://{base_url}.supabase.co"
    headers = {"apikey": token, "Authorization": f"Bearer {token}", "Accept": "application/openapi+json"}
    resp = http_request_with_retry(lambda: httpx.get(f"{base_url}/rest/v1/", headers=headers, timeout=12.0))
    if resp.status_code in {401, 403}:
        raise _AuthExpiredError("Supabase auth failed")
    spec = resp.json() if resp.status_code == 200 else {}
    defs = spec.get("definitions") or (spec.get("components") or {}).get("schemas") or {}
    tables = sorted(defs.keys()) if isinstance(defs, dict) else []
    print(f"[CONNECTOR LIVE] supabase -> {len(tables)} items")
    lines = [f"- `{t}` ({len((defs[t].get('properties') or {}).keys())} columns)" for t in tables[:30]]
    cites = [Citation(ref=1, doc_title="Supabase REST Schema", page=1, quote=f"{len(tables)} tables exposed", source_type="supabase_schema", similarity=0.95, source_provider="supabase", source_url=base_url)]
    verified = f"VERIFIED SUPABASE SCHEMA ({base_url})\n- Total tables: {len(tables)}\n\n" + "\n".join(lines)
    fallback = f"Your connected **Supabase** project exposes **{len(tables)} tables** [1]: {', '.join(f'`{t}`' for t in tables[:12])}."
    return {"verified": verified, "fallback": fallback, "citations": cites, "suggestions": ["Inspect columns for a Supabase table"]}


def _handle_canva(row: dict[str, Any], token: str, question: str, rq: str) -> dict[str, Any]:
    headers = {"Authorization": f"Bearer {token}", "Accept": "application/json"}
    resp = http_request_with_retry(lambda: httpx.get("https://api.canva.com/rest/v1/designs", headers=headers, timeout=12.0))
    if resp.status_code in {401, 403}:
        raise _AuthExpiredError("Canva auth failed")
    items = (resp.json().get("items") or []) if resp.status_code == 200 else []
    print(f"[CONNECTOR LIVE] canva -> {len(items)} items")
    cites = [
        Citation(ref=i, doc_title=str(d.get("title") or "Untitled Design"), page=1, quote="Canva Design", source_type="canva_design", similarity=0.95, source_provider="canva", source_url=str((d.get("urls") or {}).get("view_url") or "https://www.canva.com"))
        for i, d in enumerate(items[:5], start=1)
    ]
    verified = f"VERIFIED CANVA DESIGNS\n- Total retrieved: {len(items)}\n\n" + "\n".join(f"- {d.get('title') or 'Untitled'}" for d in items[:20])
    fallback = f"Found **{len(items)} Canva designs** [1]."
    return {"verified": verified, "fallback": fallback, "citations": cites, "suggestions": ["List recent Canva pitch decks"]}


def _handle_firebase(row: dict[str, Any], token: str, question: str, rq: str) -> dict[str, Any]:
    cfg = row.get("config") or {}
    raw_target = str(cfg.get("base_url") or cfg.get("domain") or cfg.get("extra") or "").strip().rstrip("/")
    if not raw_target:
        raise ValueError("Firebase Project ID or Firestore URL is missing. Add it under Connectors -> Firebase.")
    url = raw_target if raw_target.startswith("http") else f"https://firestore.googleapis.com/v1/projects/{raw_target}/databases/(default)/documents"
    headers = {"Authorization": f"Bearer {token}", "Accept": "application/json"}
    resp = http_request_with_retry(lambda: httpx.get(url, headers=headers, params={"pageSize": 25}, timeout=12.0))
    if resp.status_code in {401, 403}:
        raise _AuthExpiredError("Firebase auth failed")
    docs = (resp.json().get("documents") or []) if resp.status_code == 200 else []
    print(f"[CONNECTOR LIVE] firebase -> {len(docs)} items")
    cites = [Citation(ref=1, doc_title="Firebase / Firestore", page=1, quote=f"{len(docs)} documents returned", source_type="firebase", similarity=0.95, source_provider="firebase", source_url="https://console.firebase.google.com")]
    verified = f"VERIFIED FIREBASE DATA\n- Endpoint: {url}\n- Documents returned: {len(docs)}\n\n" + "\n".join(f"- {d.get('name')}" for d in docs[:20])
    fallback = f"Connected to **Firebase**: found **{len(docs)} Firestore documents** [1]."
    return {"verified": verified, "fallback": fallback, "citations": cites, "suggestions": ["Inspect Firebase collections"]}


def _handle_zoho_crm(row: dict[str, Any], token: str, question: str, rq: str) -> dict[str, Any]:
    cfg = row.get("config") or {}
    base = str(cfg.get("domain") or cfg.get("base_url") or "https://www.zohoapis.com").strip().rstrip("/")
    if not base.startswith("http"):
        base = f"https://{base}"
    module = "Leads" if "lead" in f"{question} {rq}".lower() else "Deals"
    headers = {"Authorization": f"Zoho-oauthtoken {token}"}
    resp = http_request_with_retry(lambda: httpx.get(f"{base}/crm/v2/{module}", headers=headers, params={"per_page": 25}, timeout=12.0))
    if resp.status_code in {401, 403}:
        raise _AuthExpiredError("Zoho CRM auth failed")
    records = (resp.json().get("data") or []) if resp.status_code == 200 else []
    print(f"[CONNECTOR LIVE] zoho_crm -> {len(records)} items")
    cites = [Citation(ref=1, doc_title=f"Zoho CRM {module}", page=1, quote=f"{len(records)} records retrieved", source_type="zoho_crm", similarity=0.95, source_provider="zoho_crm", source_url="https://crm.zoho.com")]
    verified = f"VERIFIED ZOHO CRM {module.upper()}\n- Count: {len(records)}\n\n" + "\n".join(f"- {r.get('Deal_Name') or r.get('Full_Name') or r.get('Last_Name') or r.get('id')} ({r.get('Stage') or r.get('Lead_Status') or ''})" for r in records[:20])
    fallback = f"Found **{len(records)} {module}** in Zoho CRM [1]."
    return {"verified": verified, "fallback": fallback, "citations": cites, "suggestions": ["Show recent Zoho CRM deals"]}


def _handle_zoho_desk(row: dict[str, Any], token: str, question: str, rq: str) -> dict[str, Any]:
    cfg = row.get("config") or {}
    base = str(cfg.get("domain") or cfg.get("base_url") or "https://desk.zoho.com").strip().rstrip("/")
    if not base.startswith("http"):
        base = f"https://{base}"
    headers = {"Authorization": f"Zoho-oauthtoken {token}"}
    if cfg.get("extra"):
        headers["orgId"] = str(cfg["extra"])
    resp = http_request_with_retry(lambda: httpx.get(f"{base}/api/v1/tickets", headers=headers, params={"limit": 25}, timeout=12.0))
    if resp.status_code in {401, 403}:
        raise _AuthExpiredError("Zoho Desk auth failed")
    tickets = (resp.json().get("data") or []) if resp.status_code == 200 else []
    print(f"[CONNECTOR LIVE] zoho_desk -> {len(tickets)} items")
    cites = [Citation(ref=1, doc_title="Zoho Desk Tickets", page=1, quote=f"{len(tickets)} tickets retrieved", source_type="zoho_desk", similarity=0.95, source_provider="zoho_desk", source_url="https://desk.zoho.com")]
    verified = f"VERIFIED ZOHO DESK TICKETS\n- Count: {len(tickets)}\n\n" + "\n".join(f"- #{t.get('ticketNumber')}: {t.get('subject')} [{t.get('status')}]" for t in tickets[:20])
    fallback = f"Found **{len(tickets)} tickets** in Zoho Desk [1]."
    return {"verified": verified, "fallback": fallback, "citations": cites, "suggestions": ["Show open Zoho Desk escalations"]}


def _handle_custom_connector(cid: str, row: dict[str, Any], token: str, question: str, rq: str) -> dict[str, Any]:
    cfg = row.get("config") or {}
    base_url = str(cfg.get("base_url") or "").strip()
    if not base_url:
        raise ValueError("Custom connector endpoint URL is missing.")
    headers: dict[str, str] = {"Accept": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    resp = http_request_with_retry(lambda: httpx.get(base_url, headers=headers, params={"q": rq or question}, timeout=12.0))
    if resp.status_code == 405:
        resp = http_request_with_retry(lambda: httpx.post(base_url, headers=headers, json={"query": rq or question}, timeout=12.0))
    if resp.status_code in {401, 403}:
        raise _AuthExpiredError("Custom connector auth failed")
    txt = normalize_whitespace(resp.text)[:3500]
    name = str(row.get("name") or "Custom Connector")
    print(f"[CONNECTOR LIVE] {cid} -> 1 items")
    cites = [Citation(ref=1, doc_title=name, page=1, quote=txt[:280], source_type="custom_connector", similarity=0.94, source_provider="custom", source_url=base_url)]
    return {"verified": f"VERIFIED RESPONSE FROM {name.upper()} ({base_url})\n{txt}", "fallback": f"Response from **{name}** [1]:\n\n{txt[:700]}", "citations": cites, "suggestions": [f"Query {name} again"]}


_ADAPTERS: dict[str, tuple[str, Callable[[dict[str, Any], str, str, str], dict[str, Any]]]] = {
    "slack": ("Slack", _handle_slack),
    "notion": ("Notion", _handle_notion),
    "linear": ("Linear", _handle_linear),
    "jira": ("Jira", _handle_jira),
    "figma": ("Figma", _handle_figma),
    "microsoft_teams": ("Microsoft Teams", _handle_microsoft_teams),
    "dropbox": ("Dropbox", _handle_dropbox),
    "supabase": ("Supabase", _handle_supabase),
    "canva": ("Canva", _handle_canva),
    "firebase": ("Firebase", _handle_firebase),
    "zoho_crm": ("Zoho CRM", _handle_zoho_crm),
    "zoho_desk": ("Zoho Desk", _handle_zoho_desk),
}

_CONNECTOR_PATTERNS: list[tuple[str, re.Pattern[str], bool]] = [
    # (connector_id, regex, is_explicit_app_only)
    ("slack", re.compile(r"\b(slack|slack\s+channel|slack\s+thread|slack\s+message)\b", re.I), True),
    ("notion", re.compile(r"\b(notion|notion\s+page|notion\s+database|notion\s+wiki)\b", re.I), True),
    ("linear", re.compile(r"\b(linear|linear\s+issue|linear\s+ticket)\b", re.I), True),
    ("jira", re.compile(r"\b(jira|jql|atlassian)\b", re.I), True),
    ("figma", re.compile(r"\b(figma|design\s+file|ux\s+review)\b", re.I), True),
    ("canva", re.compile(r"\b(canva|brand\s+kit)\b", re.I), True),
    ("microsoft_teams", re.compile(r"\b(microsoft\s+teams|ms\s+teams|teams\s+channel|teams\s+chat|teams\s+message)\b", re.I), True),
    ("dropbox", re.compile(r"\b(dropbox)\b", re.I), True),
    ("supabase", re.compile(r"\b(supabase|rls\s+policy)\b", re.I), True),
    ("firebase", re.compile(r"\b(firebase|firestore|crashlytics|remote\s+config)\b", re.I), True),
    ("zoho_crm", re.compile(r"\b(zoho\s+crm|crm\s+deals?|crm\s+leads?)\b", re.I), True),
    ("zoho_desk", re.compile(r"\b(zoho\s+desk|desk\s+tickets?)\b", re.I), True),
]


def _is_connector_status_query(question: str) -> bool:
    q = (question or "").strip().lower()
    if re.search(r"\b(which|what)\s+(connectors?|integrations?|apps?|tools?)\s+(are\s+)?(connected|active|enabled|available|have\s+access)\b", q):
        return True
    if re.search(r"\bwhat\s+apps\s+do\s+you\s+have\s+access\s+to\b", q):
        return True
    if re.search(r"\b(connected\s+apps|list\s+connectors|connector\s+status)\b", q):
        return True
    return False


def _handle_connector_status_query(
    *,
    supabase: Any,
    persist_fn: Optional[Callable[..., None]],
    question: str,
    session_id: Optional[str],
    retrieval_query: str,
) -> QAResponse:
    status = get_integrations_status()
    gw = status.get("google_workspace") or {}
    gw_connected = bool(gw.get("connected"))
    gw_email = str(gw.get("account_email") or "").strip()
    gw_apps = gw.get("apps") or []
    conns = status.get("connectors") or []

    connected_lines: list[str] = []
    if gw_connected:
        app_badges = []
        for a in gw_apps:
            state = "ON" if a.get("connected") else "OFF"
            app_badges.append(f"{a.get('display_name')}: **{state}**")
        acct = f" (`{gw_email}`)" if gw_email else ""
        connected_lines.append(f"- **Google Workspace**{acct} — " + ", ".join(app_badges))

    gw_sub_ids = {"gmail", "google_calendar", "google_drive", "google_docs", "google_sheets", "google_slides"}
    available_names: list[str] = []
    if not gw_connected:
        available_names.append("Google Workspace")

    for c in conns:
        pid = str(c.get("provider") or "")
        if pid in gw_sub_ids:
            continue
        name = str(c.get("display_name") or _connector_display_name(pid))
        if c.get("connected"):
            acct = c.get("account_email") or c.get("masked_key") or "Connected"
            connected_lines.append(f"- **{name}** (`{acct}`)")
        else:
            available_names.append(name)

    lines: list[str] = []
    if connected_lines:
        lines.append(f"You currently have **{len(connected_lines)} connected integration(s)**:")
        lines.append("")
        lines.extend(connected_lines)
    else:
        lines.append("No connectors are currently connected.")
    if available_names:
        lines.append("")
        lines.append(f"**Available to connect:** {', '.join(available_names)}")

    return _make_direct_response(
        supabase=supabase,
        persist_fn=persist_fn,
        question=question,
        answer="\n".join(lines),
        session_id=session_id,
        retrieval_query=retrieval_query,
        evidence_status="sufficient",
        confidence_note="Read live connector states from integrations_store.json.",
        suggestions=["Check my upcoming Google Calendar events", "How many repos do I have in GitHub?"],
    )


def _google_app_toggle_state(app_id: str) -> tuple[bool, bool]:
    """Return (workspace_connected, app_enabled) cleanly."""
    status = get_integrations_status()
    gw = status.get("google_workspace") or {}
    ws_connected = bool(gw.get("connected"))
    if not ws_connected:
        return False, False
    apps = {str(a.get("provider")): bool(a.get("connected")) for a in (gw.get("apps") or [])}
    return True, apps.get(app_id, False)


def _toggle_off_response(
    *,
    supabase: Any,
    persist_fn: Optional[Callable[..., None]],
    app_name: str,
    domain_noun: str,
    question: str,
    session_id: Optional[str],
    retrieval_query: str,
) -> QAResponse:
    return _make_direct_response(
        supabase=supabase,
        persist_fn=persist_fn,
        question=question,
        answer=(
            f"**{app_name}** is currently switched off in your workspace settings. "
            f"Turn it on under **Connectors → Google Workspace** to search your {domain_noun}."
        ),
        session_id=session_id,
        retrieval_query=retrieval_query,
        evidence_status="insufficient",
        confidence_note=f"{app_name} toggle is disabled.",
        suggestions=["Which connectors are connected?", "Check my other connected apps"],
    )


def _not_connected_response(
    *,
    supabase: Any,
    persist_fn: Optional[Callable[..., None]],
    connector_name: str,
    question: str,
    session_id: Optional[str],
    retrieval_query: str,
) -> QAResponse:
    return _make_direct_response(
        supabase=supabase,
        persist_fn=persist_fn,
        question=question,
        answer=(
            f"**{connector_name}** isn't connected yet. Open **Connectors → {connector_name}** "
            "to add your credentials, and I'll be able to query it live."
        ),
        session_id=session_id,
        retrieval_query=retrieval_query,
        evidence_status="insufficient",
        confidence_note=f"{connector_name} is not connected.",
        suggestions=["Which connectors are connected?"],
    )


def _auth_expired_response(
    *,
    supabase: Any,
    persist_fn: Optional[Callable[..., None]],
    connector_name: str,
    question: str,
    session_id: Optional[str],
    retrieval_query: str,
) -> QAResponse:
    return _make_direct_response(
        supabase=supabase,
        persist_fn=persist_fn,
        question=question,
        answer=(
            f"**{connector_name}** credentials expired or lack read permission. "
            f"Please reconnect **{connector_name}** under **Connectors**."
        ),
        session_id=session_id,
        retrieval_query=retrieval_query,
        evidence_status="insufficient",
        confidence_note=f"{connector_name} returned an authentication error.",
        suggestions=["Which connectors are connected?"],
    )


def route_connector_query(
    *,
    supabase: Any,
    persist_fn: Optional[Callable[..., None]],
    question: str,
    session_id: Optional[str],
    retrieval_query: str,
    history: Optional[list[dict[str, str]]] = None,
    team_id: Optional[str] = None,
    is_github_query_fn: Optional[Callable[..., bool]] = None,
    try_github_fn: Optional[Callable[..., Optional[QAResponse]]] = None,
    is_drive_explicit_fn: Optional[Callable[[str], bool]] = None,
    try_drive_fn: Optional[Callable[..., Optional[QAResponse]]] = None,
    try_gmail_fn: Optional[Callable[..., Optional[QAResponse]]] = None,
) -> Optional[QAResponse]:
    """Route live connector questions across Google Workspace, GitHub, all 12 catalog apps, and custom connectors."""
    cleaned = (question or "").strip()
    if not cleaned:
        return None

    # 1. Meta-awareness: Which connectors are connected?
    if _is_connector_status_query(cleaned):
        return _handle_connector_status_query(
            supabase=supabase,
            persist_fn=persist_fn,
            question=cleaned,
            session_id=session_id,
            retrieval_query=retrieval_query,
        )

    direct_text = f"{cleaned} {retrieval_query}".lower()
    prev_text = str(history[-1].get("question") or "").lower() if history else ""
    q_words = re.findall(r"[a-z0-9]+", cleaned.lower())
    is_followup = len(q_words) <= 8
    check_text = f"{direct_text} {prev_text}" if is_followup else direct_text

    # 2. Custom connectors configured in integrations_store.json
    all_rows = _load_all_app_integrations()
    for cid, row in all_rows.items():
        if not str(cid).startswith("custom_") or not isinstance(row, dict) or not row.get("connected"):
            continue
        cname = str(row.get("name") or "").strip()
        if cname and cname.lower() in check_text:
            token = _decrypt_secret_optional(row.get("api_key"))
            try:
                res = _handle_custom_connector(cid, row, token, cleaned, retrieval_query)
                return _synthesize_live_response(
                    supabase=supabase,
                    persist_fn=persist_fn,
                    connector_id=cid,
                    connector_name=cname,
                    question=cleaned,
                    retrieval_query=retrieval_query,
                    session_id=session_id,
                    history=history,
                    verified_block=res["verified"],
                    fallback_answer=res["fallback"],
                    citations=res["citations"],
                    default_suggestions=res["suggestions"],
                )
            except _AuthExpiredError:
                return _auth_expired_response(
                    supabase=supabase, persist_fn=persist_fn, connector_name=cname,
                    question=cleaned, session_id=session_id, retrieval_query=retrieval_query,
                )
            except Exception as exc:
                return _make_direct_response(
                    supabase=supabase, persist_fn=persist_fn, question=cleaned,
                    answer=f"Could not reach **{cname}**: {exc}",
                    session_id=session_id, retrieval_query=retrieval_query,
                    evidence_status="insufficient",
                )

    # 3. Third-party catalog connectors (Slack, Notion, Linear, Jira, Figma, Canva, Teams, Dropbox, Supabase, Firebase, Zoho)
    for cid, pattern, _ in _CONNECTOR_PATTERNS:
        if pattern.search(check_text):
            cname, adapter = _ADAPTERS[cid]
            row = _find_connector_row(cid, team_id)
            if not row:
                return _not_connected_response(
                    supabase=supabase, persist_fn=persist_fn, connector_name=cname,
                    question=cleaned, session_id=session_id, retrieval_query=retrieval_query,
                )
            token = _decrypt_secret_optional(row.get("api_key"))
            try:
                res = adapter(row, token, cleaned, retrieval_query)
                return _synthesize_live_response(
                    supabase=supabase,
                    persist_fn=persist_fn,
                    connector_id=cid,
                    connector_name=cname,
                    question=cleaned,
                    retrieval_query=retrieval_query,
                    session_id=session_id,
                    history=history,
                    verified_block=res["verified"],
                    fallback_answer=res["fallback"],
                    citations=res["citations"],
                    default_suggestions=res["suggestions"],
                )
            except _AuthExpiredError:
                return _auth_expired_response(
                    supabase=supabase, persist_fn=persist_fn, connector_name=cname,
                    question=cleaned, session_id=session_id, retrieval_query=retrieval_query,
                )
            except ValueError as exc:
                return _make_direct_response(
                    supabase=supabase, persist_fn=persist_fn, question=cleaned,
                    answer=str(exc), session_id=session_id, retrieval_query=retrieval_query,
                    evidence_status="insufficient",
                )

    # 4. GitHub
    if is_github_query_fn and is_github_query_fn(cleaned, history=history, retrieval_query=retrieval_query):
        if try_github_fn:
            gh_resp = try_github_fn(
                supabase=supabase,
                question=cleaned,
                session_id=session_id,
                retrieval_query=retrieval_query,
                history=history,
                team_id=team_id,
            )
            if gh_resp is not None:
                return gh_resp
        if re.search(r"\bgithub\b", check_text):
            return _not_connected_response(
                supabase=supabase, persist_fn=persist_fn, connector_name="GitHub",
                question=cleaned, session_id=session_id, retrieval_query=retrieval_query,
            )

    # 5. Google Calendar
    cal_explicit = bool(re.search(r"\b(google\s+calendar|calendar|schedule|appointment|appointments|upcoming)\b", check_text))
    cal_hint = cal_explicit or bool(re.search(r"\b(event|events|meeting|meetings|today|tomorrow|this\s+week|reminder|deadline)\b", direct_text))
    if cal_hint and not (re.search(r"\b(mail|email|emails|gmail|inbox|sheet|spreadsheet|slide|slides)\b", direct_text)):
        ws_on, cal_on = _google_app_toggle_state("google_calendar")
        if ws_on and not cal_on:
            return _toggle_off_response(
                supabase=supabase, persist_fn=persist_fn, app_name="Google Calendar", domain_noun="calendar",
                question=cleaned, session_id=session_id, retrieval_query=retrieval_query,
            )
        if ws_on and cal_on:
            try:
                cal_resp = _handle_google_calendar(
                    supabase=supabase, persist_fn=persist_fn, question=cleaned,
                    retrieval_query=retrieval_query, session_id=session_id, history=history, team_id=team_id,
                )
                if cal_resp is not None:
                    return cal_resp
            except _AuthExpiredError:
                return _auth_expired_response(
                    supabase=supabase, persist_fn=persist_fn, connector_name="Google Calendar",
                    question=cleaned, session_id=session_id, retrieval_query=retrieval_query,
                )
        elif cal_explicit:
            return _not_connected_response(
                supabase=supabase, persist_fn=persist_fn, connector_name="Google Workspace",
                question=cleaned, session_id=session_id, retrieval_query=retrieval_query,
            )

    # 6. Google Slides
    slides_hint = bool(re.search(r"\b(google\s+slides?|slides?|presentation|presentations|ppt|pptx|deck|pitch)\b", check_text))
    if slides_hint:
        ws_on, drive_on = _google_app_toggle_state("google_drive")
        _, slides_on = _google_app_toggle_state("google_slides")
        if ws_on and (not drive_on or not slides_on):
            off_name = "Google Drive" if not drive_on else "Google Slides"
            return _toggle_off_response(
                supabase=supabase, persist_fn=persist_fn, app_name=off_name, domain_noun="presentations",
                question=cleaned, session_id=session_id, retrieval_query=retrieval_query,
            )
        if ws_on and drive_on and slides_on:
            try:
                s_resp = _handle_google_drive_filtered(
                    supabase=supabase, persist_fn=persist_fn, connector_id="google_slides",
                    connector_name="Google Slides", target_mime="application/vnd.google-apps.presentation",
                    question=cleaned, retrieval_query=retrieval_query, session_id=session_id, history=history, team_id=team_id,
                )
                if s_resp is not None:
                    return s_resp
            except _AuthExpiredError:
                return _auth_expired_response(
                    supabase=supabase, persist_fn=persist_fn, connector_name="Google Workspace",
                    question=cleaned, session_id=session_id, retrieval_query=retrieval_query,
                )
        elif re.search(r"\b(google\s+slides?)\b", check_text):
            return _not_connected_response(
                supabase=supabase, persist_fn=persist_fn, connector_name="Google Workspace",
                question=cleaned, session_id=session_id, retrieval_query=retrieval_query,
            )

    # 7. Google Drive / Sheets (existing openpyxl analyzer)
    if is_drive_explicit_fn and is_drive_explicit_fn(cleaned):
        ws_on, drive_on = _google_app_toggle_state("google_drive")
        _, sheets_on = _google_app_toggle_state("google_sheets")
        if ws_on and not drive_on:
            return _toggle_off_response(
                supabase=supabase, persist_fn=persist_fn, app_name="Google Drive", domain_noun="Drive files",
                question=cleaned, session_id=session_id, retrieval_query=retrieval_query,
            )
        if ws_on and not sheets_on and re.search(r"\b(sheet|sheets|spreadsheet|spreadsheets)\b", direct_text):
            return _toggle_off_response(
                supabase=supabase, persist_fn=persist_fn, app_name="Google Sheets", domain_noun="spreadsheets",
                question=cleaned, session_id=session_id, retrieval_query=retrieval_query,
            )
        if ws_on and try_drive_fn:
            drive_resp = try_drive_fn(
                supabase=supabase,
                question=cleaned,
                session_id=session_id,
                retrieval_query=retrieval_query,
                history=history,
            )
            if drive_resp is not None:
                return drive_resp
        if not ws_on and re.search(r"\b(google\s+drive|google\s+sheets?)\b", check_text):
            return _not_connected_response(
                supabase=supabase, persist_fn=persist_fn, connector_name="Google Workspace",
                question=cleaned, session_id=session_id, retrieval_query=retrieval_query,
            )

    # 8. Google Docs
    docs_explicit = bool(re.search(r"\b(google\s+docs?)\b", check_text))
    docs_hint = docs_explicit or bool(re.search(r"\b(doc|docs|document|notes|circular|spec|report)\b", direct_text))
    if docs_hint:
        ws_on, drive_on = _google_app_toggle_state("google_drive")
        _, docs_on = _google_app_toggle_state("google_docs")
        if ws_on and (not drive_on or not docs_on) and (docs_explicit or re.search(r"\b(doc|docs|circular)\b", direct_text)):
            off_name = "Google Drive" if not drive_on else "Google Docs"
            return _toggle_off_response(
                supabase=supabase, persist_fn=persist_fn, app_name=off_name, domain_noun="Google Docs",
                question=cleaned, session_id=session_id, retrieval_query=retrieval_query,
            )
        if ws_on and drive_on and docs_on:
            try:
                d_resp = _handle_google_drive_filtered(
                    supabase=supabase, persist_fn=persist_fn, connector_id="google_docs",
                    connector_name="Google Docs", target_mime="application/vnd.google-apps.document",
                    question=cleaned, retrieval_query=retrieval_query, session_id=session_id, history=history, team_id=team_id,
                    return_none_if_empty=not docs_explicit,
                )
                if d_resp is not None:
                    return d_resp
            except _AuthExpiredError:
                return _auth_expired_response(
                    supabase=supabase, persist_fn=persist_fn, connector_name="Google Workspace",
                    question=cleaned, session_id=session_id, retrieval_query=retrieval_query,
                )
        elif docs_explicit:
            return _not_connected_response(
                supabase=supabase, persist_fn=persist_fn, connector_name="Google Workspace",
                question=cleaned, session_id=session_id, retrieval_query=retrieval_query,
            )

    # 9. Gmail toggle guard when explicitly asked about Gmail/inbox
    if re.search(r"\b(gmail|my\s+mail|my\s+email|inbox)\b", direct_text):
        ws_on, gmail_on = _google_app_toggle_state("gmail")
        if ws_on and not gmail_on:
            return _toggle_off_response(
                supabase=supabase, persist_fn=persist_fn, app_name="Gmail", domain_noun="emails",
                question=cleaned, session_id=session_id, retrieval_query=retrieval_query,
            )

    return None
