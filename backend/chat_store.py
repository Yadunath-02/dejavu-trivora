"""Persistent multi-session chat history (Supabase `chat_sessions` + atomic local JSON fallback)."""

from __future__ import annotations

from datetime import datetime, timezone
import json
import os
from pathlib import Path
from threading import Lock
from typing import Any, Optional
import uuid

from backend.db import get_supabase_client

_CHAT_HISTORY_PATH = (
    Path("/tmp/chat_history.json")
    if os.environ.get("VERCEL")
    else Path(__file__).resolve().parent / "chat_history.json"
)
_LOCK = Lock()


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _auto_title(text: str, max_len: int = 40) -> str:
    cleaned = " ".join((text or "").strip().split())
    if not cleaned:
        return "New Chat"
    if len(cleaned) <= max_len:
        return cleaned
    return cleaned[: max_len - 1].rstrip() + "…"


def _read_local_sessions() -> dict[str, dict[str, Any]]:
    if not _CHAT_HISTORY_PATH.exists():
        return {}
    try:
        raw = _CHAT_HISTORY_PATH.read_text(encoding="utf-8")
        data = json.loads(raw)
        if isinstance(data, dict):
            return {str(k): v for k, v in data.items() if isinstance(v, dict)}
    except Exception:
        pass
    return {}


def _write_local_sessions(sessions: dict[str, dict[str, Any]]) -> None:
    try:
        _CHAT_HISTORY_PATH.parent.mkdir(parents=True, exist_ok=True)
        tmp_path = _CHAT_HISTORY_PATH.with_suffix(".json.tmp")
        tmp_path.write_text(json.dumps(sessions, indent=2, default=str), encoding="utf-8")
        os.replace(tmp_path, _CHAT_HISTORY_PATH)
    except Exception:
        pass


def _upsert_supabase_session(session: dict[str, Any]) -> None:
    supabase = get_supabase_client()
    if not supabase:
        return
    try:
        supabase.table("chat_sessions").upsert(
            {
                "id": session["id"],
                "team_id": session.get("team_id") or "",
                "title": session.get("title") or "New Chat",
                "messages": session.get("messages") or [],
                "created_at": session.get("created_at") or _now_iso(),
                "updated_at": session.get("updated_at") or _now_iso(),
            },
            on_conflict="id",
        ).execute()
    except Exception:
        # Graceful fallback if `chat_sessions` table hasn't been created in Supabase yet
        pass


def _load_all_sessions() -> dict[str, dict[str, Any]]:
    sessions = _read_local_sessions()
    supabase = get_supabase_client()
    if supabase:
        try:
            res = supabase.table("chat_sessions").select("*").execute()
            for row in res.data or []:
                sid = str(row.get("id") or "")
                if not sid:
                    continue
                local_row = sessions.get(sid)
                if not local_row or str(row.get("updated_at") or "") >= str(local_row.get("updated_at") or ""):
                    sessions[sid] = {
                        "id": sid,
                        "team_id": row.get("team_id") or "",
                        "title": row.get("title") or "New Chat",
                        "created_at": row.get("created_at") or _now_iso(),
                        "updated_at": row.get("updated_at") or _now_iso(),
                        "messages": row.get("messages") if isinstance(row.get("messages"), list) else [],
                    }
            _write_local_sessions(sessions)
        except Exception:
            pass
    return sessions


def list_chat_sessions(team_id: Optional[str] = None) -> list[dict[str, Any]]:
    """Return saved chat sessions ordered by `updated_at` descending."""
    with _LOCK:
        sessions = _load_all_sessions()
    items = list(sessions.values())
    if team_id:
        items = [s for s in items if (s.get("team_id") or "") in (team_id, "")]
    items.sort(key=lambda s: str(s.get("updated_at") or s.get("created_at") or ""), reverse=True)
    return [
        {
            "id": s["id"],
            "team_id": s.get("team_id") or "",
            "title": s.get("title") or "New Chat",
            "created_at": s.get("created_at"),
            "updated_at": s.get("updated_at"),
            "message_count": len(s.get("messages") or []),
        }
        for s in items
    ]


def create_chat_session(
    team_id: Optional[str] = None,
    title: Optional[str] = None,
    session_id: Optional[str] = None,
) -> dict[str, Any]:
    """Create and persist a new empty chat session."""
    sid = (session_id or "").strip() or str(uuid.uuid4())
    now = _now_iso()
    session = {
        "id": sid,
        "team_id": team_id or "",
        "title": (title or "").strip() or "New Chat",
        "created_at": now,
        "updated_at": now,
        "messages": [],
    }
    with _LOCK:
        sessions = _read_local_sessions()
        sessions[sid] = session
        _write_local_sessions(sessions)
    _upsert_supabase_session(session)
    return session


def get_chat_session(session_id: str) -> Optional[dict[str, Any]]:
    """Return a full chat session with its message history."""
    with _LOCK:
        sessions = _load_all_sessions()
    return sessions.get(session_id)


def delete_chat_session(session_id: str) -> bool:
    """Delete a chat session from local storage and Supabase."""
    with _LOCK:
        sessions = _read_local_sessions()
        existed = session_id in sessions
        if existed:
            sessions.pop(session_id, None)
            _write_local_sessions(sessions)
    supabase = get_supabase_client()
    if supabase:
        try:
            supabase.table("chat_sessions").delete().eq("id", session_id).execute()
            existed = True
        except Exception:
            pass
    return existed


def append_chat_messages(
    session_id: str,
    new_messages: list[dict[str, Any]],
    team_id: Optional[str] = None,
    auto_title_from: Optional[str] = None,
) -> dict[str, Any]:
    """Append messages to a session (creating it if needed) and auto-title on first turn."""
    now = _now_iso()
    with _LOCK:
        sessions = _read_local_sessions()
        session = sessions.get(session_id)
        if not session:
            session = {
                "id": session_id,
                "team_id": team_id or "",
                "title": "New Chat",
                "created_at": now,
                "updated_at": now,
                "messages": [],
            }
        if team_id and not session.get("team_id"):
            session["team_id"] = team_id

        msgs = list(session.get("messages") or [])
        for m in new_messages:
            msgs.append(
                {
                    "role": m.get("role", "user"),
                    "content": m.get("content", ""),
                    "citations": m.get("citations") or [],
                    "mode": m.get("mode"),
                    "why": m.get("why"),
                    "timestamp": m.get("timestamp") or now,
                }
            )
        session["messages"] = msgs
        session["updated_at"] = now
        if auto_title_from and (not session.get("title") or session.get("title") == "New Chat"):
            session["title"] = _auto_title(auto_title_from, max_len=40)

        sessions[session_id] = session
        _write_local_sessions(sessions)

    _upsert_supabase_session(session)
    return session
