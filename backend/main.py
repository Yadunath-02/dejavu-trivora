"""FastAPI application entrypoint for DejaVu — AI Organizational Memory System."""

from pathlib import Path as _Path
import sys as _sys
import types as _types

# Ensure `from backend.*` imports work both from repo root (`uvicorn backend.main:app`)
# and when Vercel Services sets `"root": "backend/"`, `"entrypoint": "main:app"`.
_THIS_DIR = _Path(__file__).resolve().parent
if str(_THIS_DIR.parent) not in _sys.path:
    _sys.path.insert(0, str(_THIS_DIR.parent))
if "backend" not in _sys.modules:
    try:
        import backend as _bk  # noqa: F401
    except ModuleNotFoundError:
        _pkg = _types.ModuleType("backend")
        _pkg.__path__ = [str(_THIS_DIR)]
        _pkg.__file__ = str(_THIS_DIR / "__init__.py")
        _sys.modules["backend"] = _pkg

import asyncio
from contextlib import asynccontextmanager
import os
import re
from typing import Any, Optional
import uuid

from fastapi import Body, Depends, FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from backend.chat_store import (
    append_chat_messages,
    create_chat_session,
    delete_chat_session,
    get_chat_session,
    list_chat_sessions,
)
from backend.config import get_settings
from backend.db import require_supabase_client
from backend.ingest import ingest_file, ingest_raw_text
from backend.integration_store import load_all_integration_states
from backend.models import (
    IngestResponse,
    IngestTextRequest,
    QARequest,
    QAResponse,
    RadarRequest,
    RadarResponse,
)
from backend.qa import (
    answer_question,
    delete_conversation_session,
    get_conversation_turns,
    list_conversations,
)
from backend.radar import get_cards, get_documents, get_stats, get_timeline, run_radar
from backend.routes.auth import router as auth_router
from backend.routes.integrations import router as integrations_router
from backend.routes.notifications import router as notifications_router
from backend.routes.synchronization import router as sync_router
from backend.security.auth import WorkspaceContext, filter_rows_for_workspace, resolve_workspace_context
from backend.services.api_key_integrations import sync_all_connected_providers


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Warm persisted integrations; run background sync loop locally (disabled on Vercel serverless)."""
    try:
        load_all_integration_states()
    except Exception:
        pass

    if os.environ.get("VERCEL"):
        yield
        return

    async def _auto_sync_loop() -> None:
        try:
            await asyncio.sleep(15)
            while True:
                await sync_all_connected_providers()
                await asyncio.sleep(3600)
        except asyncio.CancelledError:
            return

    sync_task = asyncio.create_task(_auto_sync_loop())
    try:
        yield
    finally:
        sync_task.cancel()
        try:
            await sync_task
        except asyncio.CancelledError:
            pass


class _StripSvcPrefixFastAPI(FastAPI):
    """FastAPI ASGI wrapper stripping leading `/svc/api` forwarded by Vercel Services."""

    async def __call__(self, scope: Any, receive: Any, send: Any) -> None:
        if scope.get("type") in {"http", "websocket"}:
            path = scope.get("path") or ""
            if path == "/svc/api" or path.startswith("/svc/api/"):
                scope = dict(scope)
                scope["path"] = path[len("/svc/api") :] or "/"
                raw_path = scope.get("raw_path")
                if isinstance(raw_path, (bytes, bytearray)) and raw_path.startswith(b"/svc/api"):
                    scope["raw_path"] = raw_path[len(b"/svc/api") :] or b"/"
        await super().__call__(scope, receive, send)


app = _StripSvcPrefixFastAPI(
    title="DejaVu API",
    description="Team CodeBlooded | TRIVORA 2026 — Project Echo",
    version="0.3.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().ALLOWED_ORIGINS,
    allow_origin_regex=r"https://.*\.vercel\.app",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)
app.include_router(integrations_router)
app.include_router(sync_router)
app.include_router(notifications_router)


def _handle_endpoint_error(exc: Exception) -> HTTPException:
    """Map pipeline exceptions to clear HTTP status codes."""
    if isinstance(exc, ValueError):
        return HTTPException(status_code=400, detail=str(exc))
    if isinstance(exc, RuntimeError):
        return HTTPException(status_code=503, detail=str(exc))
    return HTTPException(status_code=500, detail=f"Internal server error: {exc}")


@app.get("/")
def root() -> dict[str, str]:
    """Return API service metadata and quick links."""
    return {
        "service": "dejavu-api",
        "status": "ok",
        "docs": "/docs",
        "health": "/health",
    }


@app.get("/health")
def health_check() -> dict[str, Any]:
    """Return service health and configuration readiness without requiring live secrets."""
    current = get_settings()
    return {
        "status": "ok",
        "service": "dejavu-backend",
        "model": current.GEMINI_MODEL,
        "embed_model": current.GEMINI_EMBED_MODEL,
        "supabase_configured": current.supabase_configured,
        "gemini_configured": current.gemini_configured,
    }


def _resolve_file_source_provider(filename: str, source_label: Optional[str]) -> str:
    label = (source_label or "").strip().lower()
    if "transcript" in label:
        return "transcript"
    if "pdf" in label or filename.lower().endswith(".pdf"):
        return "pdf"
    if "spec" in label or "report" in label:
        return "document"
    return "manual"


@app.post("/ingest/file", response_model=IngestResponse)
async def ingest_file_endpoint(
    file: UploadFile = File(...),
    title: Optional[str] = Form(default=None),
    project: Optional[str] = Form(default=None),
    team_id: Optional[str] = Form(default=None),
    source_label: Optional[str] = Form(default=None),
    source_type: str = Form(default="document"),
    ctx: WorkspaceContext = Depends(resolve_workspace_context),
) -> IngestResponse:
    """Ingest an uploaded PDF, DOCX, TXT, or Markdown file into chunks and Memory Cards."""
    try:
        content = await file.read()
        filename = file.filename or "untitled.txt"
        chosen_type = (source_label or source_type or "document").strip()
        provider = _resolve_file_source_provider(filename, source_label)
        return ingest_file(
            title=title or filename,
            filename=filename,
            content_bytes=content,
            source_type=chosen_type,
            project=project,
            workspace_id=(ctx.workspace_id if ctx.authenticated else None),
            owner_id=(ctx.owner_id if ctx.authenticated else None),
            source_provider=provider,
        )
    except Exception as exc:
        raise _handle_endpoint_error(exc) from exc


@app.post("/ingest/text", response_model=IngestResponse)
def ingest_text_endpoint(
    payload: IngestTextRequest,
    ctx: WorkspaceContext = Depends(resolve_workspace_context),
) -> IngestResponse:
    """Ingest raw pasted notes, Slack threads, or markdown text."""
    try:
        return ingest_raw_text(
            title=payload.title,
            text=payload.text,
            source_type=payload.source_type,
            project=payload.project,
            workspace_id=(ctx.workspace_id if ctx.authenticated else None),
            owner_id=(ctx.owner_id if ctx.authenticated else None),
            source_provider="manual",
        )
    except Exception as exc:
        raise _handle_endpoint_error(exc) from exc


@app.post("/qa", response_model=QAResponse)
def qa_endpoint(
    payload: QARequest,
    ctx: WorkspaceContext = Depends(resolve_workspace_context),
) -> QAResponse:
    """Answer an organizational question with grounded citations and sufficiency status."""
    try:
        return answer_question(
            question=payload.question,
            session_id=payload.session_id,
            project=payload.project,
            workspace_id=ctx.workspace_id,
            include_legacy_public=ctx.include_legacy_public,
            source_provider=payload.source_provider,
        )
    except Exception as exc:
        raise _handle_endpoint_error(exc) from exc


_GREETING_TOKENS = {
    "hi", "hello", "hey", "hola", "yo", "sup", "gm", "ge",
    "good", "morning", "afternoon", "evening",
    "bro", "dude", "man", "mate", "pal", "team", "there", "dejavu", "echo",
    "how", "are", "you", "doing", "whats", "what", "up",
}
_CORE_GREETING_TOKENS = {"hi", "hello", "hey", "hola", "yo", "sup", "gm", "ge", "morning", "afternoon", "evening"}
_THANKS_PHRASES = {
    "thanks", "thank you", "thank u", "thx", "ty", "tysm",
    "thanks dejavu", "thank you dejavu", "ok thanks", "cool thanks",
    "got it thanks", "appreciate it", "bye", "goodbye", "see you",
}
_META_PHRASES = {
    "who are you", "what are you", "what can you do", "what do you do",
    "how do you work", "introduce yourself", "what is dejavu", "help",
}


def _match_small_talk_reply(question: str) -> Optional[str]:
    """Return a friendly conversational reply for pure greetings, gratitude, or assistant meta-questions."""
    normalized = re.sub(r"[^a-z0-9\s]", " ", (question or "").lower())
    tokens = [re.sub(r"(.)\1{2,}$", r"\1", t) for t in normalized.split() if t]
    if not tokens:
        return None
    joined = " ".join(tokens)

    if joined in _META_PHRASES or joined.startswith(("who are you", "what can you do", "what do you do")):
        return (
            "I'm DejaVu, your team's organizational memory assistant. "
            "I search across your synced Gmail threads, Google Drive docs, Calendar events, "
            "GitHub repos, Slack, Teams, and team chats—with grounded citations and conflict detection."
        )

    if joined in _THANKS_PHRASES or (len(tokens) <= 4 and any(t in {"thanks", "thx", "ty", "tysm", "bye", "goodbye"} for t in tokens)):
        return "You're welcome! Ask me anytime when you need to look up past decisions, emails, docs, or team discussions."

    # Normalize elongated greetings ('hii' -> 'hi', 'heyy' -> 'hey', 'broo' -> 'bro')
    canon_tokens = [re.sub(r"^(hi|yo|bro)[io]*$", r"\1", re.sub(r"^heyy+$", "hey", t)) for t in tokens]
    if (
        len(canon_tokens) <= 6
        and all(t in _GREETING_TOKENS for t in canon_tokens)
        and any(t in _CORE_GREETING_TOKENS for t in canon_tokens)
    ):
        return (
            "Hey! I'm DejaVu, your team's organizational memory. "
            "Ask me anything about your synced emails, Drive docs, Calendar, GitHub repos, or team chats."
        )

    return None


@app.post("/chat", response_model=QAResponse)
def chat_endpoint(
    payload: dict[str, Any] = Body(...),
    ctx: WorkspaceContext = Depends(resolve_workspace_context),
) -> QAResponse:
    """Unified Hybrid NLP + pgvector chat endpoint accepting `question` or `message`."""
    try:
        q = str(payload.get("question") or payload.get("message") or "").strip()
        if not q:
            raise ValueError("Question must not be empty.")
        raw_sid = str(payload.get("session_id") or "").strip()
        session_id = raw_sid if (raw_sid and raw_sid != "default") else str(uuid.uuid4())
        team_id = str(payload.get("team_id") or "") or None

        small_talk = _match_small_talk_reply(q)
        if small_talk is not None:
            res = QAResponse(
                question=q,
                answer=small_talk,
                evidence_status="chat",
                evidence_sufficiency="chat",
                session_id=session_id,
                citations=[],
            )
            append_chat_messages(
                session_id=session_id,
                team_id=team_id,
                auto_title_from=q,
                new_messages=[
                    {"role": "user", "content": q, "citations": []},
                    {
                        "role": "assistant",
                        "content": res.answer,
                        "citations": [],
                        "mode": "chat",
                        "why": None,
                    },
                ],
            )
            return res

        raw_history = payload.get("history")
        client_history = raw_history if isinstance(raw_history, list) else None

        res = answer_question(
            question=q,
            session_id=session_id,
            project=payload.get("project"),
            workspace_id=ctx.workspace_id,
            include_legacy_public=ctx.include_legacy_public,
            source_provider=payload.get("source_provider"),
            client_history=client_history,
            team_id=team_id,
        )
        res.session_id = session_id

        append_chat_messages(
            session_id=session_id,
            team_id=team_id,
            auto_title_from=q,
            new_messages=[
                {"role": "user", "content": q, "citations": []},
                {
                    "role": "assistant",
                    "content": res.answer,
                    "citations": [c.model_dump() for c in (res.citations or [])],
                    "mode": res.evidence_status,
                    "why": " — ".join(p for p in (res.confidence_note, res.proactive_insight) if p) or None,
                },
            ],
        )
        return res
    except Exception as exc:
        raise _handle_endpoint_error(exc) from exc


@app.get("/chat/sessions")
def list_chat_sessions_endpoint(team_id: Optional[str] = Query(default=None)) -> list[dict[str, Any]]:
    """Return saved chat sessions ordered by updated_at descending."""
    return list_chat_sessions(team_id=team_id)


@app.post("/chat/sessions")
def create_chat_session_endpoint(payload: Optional[dict[str, Any]] = Body(default=None)) -> dict[str, Any]:
    """Create a new empty chat session and return its metadata."""
    body = payload or {}
    return create_chat_session(
        team_id=body.get("team_id"),
        title=body.get("title"),
    )


@app.get("/chat/sessions/{session_id}")
def get_chat_session_endpoint(session_id: str) -> dict[str, Any]:
    """Return full message history for a saved chat session."""
    session = get_chat_session(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Chat session not found.")
    return session


@app.post("/chat/sessions/{session_id}/messages")
def append_chat_session_messages_endpoint(
    session_id: str,
    payload: dict[str, Any] = Body(...),
) -> dict[str, Any]:
    """Persist messages to a chat session (used by client-side filter queries)."""
    messages = payload.get("messages") or []
    if not isinstance(messages, list) or not messages:
        raise HTTPException(status_code=400, detail="messages list is required.")
    return append_chat_messages(
        session_id=session_id,
        new_messages=messages,
        team_id=payload.get("team_id"),
        auto_title_from=payload.get("auto_title_from"),
    )


@app.delete("/chat/sessions/{session_id}")
def delete_chat_session_endpoint(session_id: str) -> dict[str, Any]:
    """Delete a saved chat session."""
    deleted = delete_chat_session(session_id)
    return {"deleted": deleted, "id": session_id}


@app.get("/conversations")
def list_conversations_endpoint(limit: int = Query(default=40, ge=1, le=100)) -> list[dict[str, Any]]:
    """Return recent saved chat sessions with auto-generated titles."""
    try:
        return list_conversations(limit=limit)
    except Exception as exc:
        raise _handle_endpoint_error(exc) from exc


@app.get("/conversations/{session_id}")
def get_conversation_endpoint(session_id: str) -> list[dict[str, Any]]:
    """Return all chronological turns for a specific chat session."""
    try:
        return get_conversation_turns(session_id)
    except Exception as exc:
        raise _handle_endpoint_error(exc) from exc


@app.delete("/conversations/{session_id}")
def delete_conversation_endpoint(session_id: str) -> dict[str, Any]:
    """Delete a saved chat session cleanly."""
    try:
        return delete_conversation_session(session_id)
    except Exception as exc:
        raise _handle_endpoint_error(exc) from exc


@app.post("/radar", response_model=RadarResponse)
def radar_endpoint(
    payload: RadarRequest,
    ctx: WorkspaceContext = Depends(resolve_workspace_context),
) -> RadarResponse:
    """Run DejaVu Radar proactive memory scan against planned work or bugs."""
    try:
        return run_radar(
            context_text=payload.context_text,
            project=payload.project,
            workspace_id=ctx.workspace_id,
            include_legacy_public=ctx.include_legacy_public,
            source_provider=payload.source_provider,
        )
    except Exception as exc:
        raise _handle_endpoint_error(exc) from exc


@app.get("/documents")
def documents_endpoint(
    source_provider: Optional[str] = None,
    ctx: WorkspaceContext = Depends(resolve_workspace_context),
) -> list[dict[str, Any]]:
    """List ingested documents with chunk and memory card counts."""
    try:
        return get_documents(
            workspace_id=ctx.workspace_id,
            include_legacy_public=ctx.include_legacy_public,
            source_provider=source_provider,
        )
    except Exception as exc:
        raise _handle_endpoint_error(exc) from exc


_RECORD_TYPE_LABELS: dict[str, str] = {
    "decision": "Decision",
    "architecture": "Decision",
    "policy": "Decision",
    "problem": "Problem",
    "incident": "Problem",
    "solution": "Solution",
    "lesson": "Solution",
    "action_item": "Action Item",
}

_SOURCE_DISPLAY_LABELS: dict[str, str] = {
    "gmail": "Gmail",
    "google_drive": "Drive",
    "google_calendar": "Calendar",
    "github": "GitHub",
    "slack": "Slack",
    "microsoft_teams": "Teams",
    "whatsapp": "WhatsApp",
    "transcript": "Transcript",
    "pdf": "PDF",
    "document": "PDF/Transcript",
    "manual": "PDF/Transcript",
}


@app.get("/knowledge/cards")
def knowledge_cards_endpoint(
    team_id: Optional[str] = None,
    project: Optional[str] = None,
    card_type: Optional[str] = None,
    source_provider: Optional[str] = None,
    ctx: WorkspaceContext = Depends(resolve_workspace_context),
) -> list[dict[str, Any]]:
    """Return normalized structured Memory Cards for the Knowledge Hub UI."""
    try:
        raw_cards = get_cards(
            project=project,
            card_type=card_type,
            workspace_id=(ctx.workspace_id if ctx.authenticated else None),
            include_legacy_public=True,
            source_provider=source_provider,
        )
        normalized: list[dict[str, Any]] = []
        for c in raw_cards:
            raw_type = str(c.get("type") or "decision").strip().lower()
            raw_prov = str(c.get("source_provider") or "manual").strip().lower()
            summary_text = str(c.get("summary") or "").strip()
            reasoning_text = str(c.get("reasoning") or "").strip()
            solution_text = str(c.get("solution") or "").strip()
            content_parts = [p for p in [summary_text, reasoning_text, solution_text] if p]
            normalized.append(
                {
                    **c,
                    "record_type": _RECORD_TYPE_LABELS.get(raw_type, "Decision"),
                    "content": " — ".join(content_parts),
                    "people": c.get("people") if isinstance(c.get("people"), list) else [],
                    "project": c.get("project") or "General",
                    "date": str(c.get("card_date") or str(c.get("created_at") or "")[:10]),
                    "source_type": _SOURCE_DISPLAY_LABELS.get(raw_prov, raw_prov.replace("_", " ").title()),
                    "source_ref": c.get("source_url") or c.get("source_document_title") or "",
                }
            )
        return normalized
    except Exception as exc:
        raise _handle_endpoint_error(exc) from exc


@app.get("/cards")
def cards_endpoint(
    project: Optional[str] = None,
    card_type: Optional[str] = None,
    status: Optional[str] = None,
    source_provider: Optional[str] = None,
    ctx: WorkspaceContext = Depends(resolve_workspace_context),
) -> list[dict[str, Any]]:
    """List structured Memory Cards with optional project, type, status, and source filters."""
    try:
        return get_cards(
            project=project,
            card_type=card_type,
            status=status,
            workspace_id=ctx.workspace_id,
            include_legacy_public=ctx.include_legacy_public,
            source_provider=source_provider,
        )
    except Exception as exc:
        raise _handle_endpoint_error(exc) from exc


@app.get("/timeline")
def timeline_endpoint(
    project: Optional[str] = None,
    source_provider: Optional[str] = None,
    ctx: WorkspaceContext = Depends(resolve_workspace_context),
) -> dict[str, Any]:
    """Return chronological memory_events and memory_links."""
    try:
        return get_timeline(
            project=project,
            workspace_id=ctx.workspace_id,
            include_legacy_public=ctx.include_legacy_public,
            source_provider=source_provider,
        )
    except Exception as exc:
        raise _handle_endpoint_error(exc) from exc


@app.get("/stats")
def stats_endpoint(ctx: WorkspaceContext = Depends(resolve_workspace_context)) -> dict[str, int]:
    """Return knowledge base summary counts."""
    try:
        return get_stats(workspace_id=ctx.workspace_id, include_legacy_public=ctx.include_legacy_public)
    except Exception as exc:
        raise _handle_endpoint_error(exc) from exc


@app.get("/dev/chunks")
def dev_chunks_endpoint(
    document_id: Optional[str] = None,
    limit: int = Query(default=100, ge=1, le=500),
    ctx: WorkspaceContext = Depends(resolve_workspace_context),
) -> list[dict[str, Any]]:
    """Developer-only chunk inspector endpoint joined with parent document metadata."""
    try:
        supabase = require_supabase_client()

        docs_res = (
            supabase.table("documents")
            .select("*")
            .order("uploaded_at", desc=True)
            .execute()
        )
        visible_docs = filter_rows_for_workspace(docs_res.data or [], ctx)
        doc_map = {str(d["id"]): d for d in visible_docs}

        query = supabase.table("chunks").select("id, document_id, text, page, embedding")
        clean_doc_id = (document_id or "").strip()
        if clean_doc_id:
            if clean_doc_id not in doc_map:
                return []
            query = query.eq("document_id", clean_doc_id).limit(limit)
        else:
            query = query.limit(max(limit, 500))

        chunks_res = query.execute()
        rows: list[dict[str, Any]] = []
        for ch in chunks_res.data or []:
            did = str(ch.get("document_id") or "")
            if did not in doc_map:
                continue
            doc = doc_map.get(did, {})
            text = str(ch.get("text") or "")
            rows.append(
                {
                    "id": str(ch.get("id") or ""),
                    "document_id": did,
                    "document_title": doc.get("title") or "Untitled Document",
                    "project": doc.get("project"),
                    "source_type": doc.get("source_type") or "document",
                    "source_provider": doc.get("source_provider") or "manual",
                    "page": int(ch.get("page") or 1),
                    "text": text,
                    "char_count": len(text),
                    "has_embedding": ch.get("embedding") is not None,
                    "created_at": doc.get("uploaded_at"),
                }
            )

        rows.sort(
            key=lambda r: (str(r.get("created_at") or ""), -int(r.get("page") or 1)),
            reverse=True,
        )
        return rows[:limit]
    except Exception as exc:
        raise _handle_endpoint_error(exc) from exc
