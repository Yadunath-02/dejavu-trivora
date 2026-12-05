"""FastAPI application entrypoint for DejaVu — AI Organizational Memory System."""

from typing import Any, Optional

from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from backend.config import get_settings
from backend.db import require_supabase_client
from backend.ingest import ingest_file, ingest_raw_text
from backend.models import (
    IngestResponse,
    IngestTextRequest,
    QARequest,
    QAResponse,
    RadarRequest,
    RadarResponse,
)
from backend.qa import answer_question
from backend.radar import get_cards, get_documents, get_stats, get_timeline, run_radar

app = FastAPI(
    title="DejaVu API",
    description="Team CodeBlooded | TRIVORA 2026 — Project Echo",
    version="0.2.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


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
        "service": "dejavu-api",
        "model": current.GEMINI_MODEL,
        "embed_model": current.GEMINI_EMBED_MODEL,
        "supabase_configured": current.supabase_configured,
        "gemini_configured": current.gemini_configured,
    }


@app.post("/ingest/file", response_model=IngestResponse)
async def ingest_file_endpoint(
    file: UploadFile = File(...),
    title: Optional[str] = Form(default=None),
    project: Optional[str] = Form(default=None),
    source_type: str = Form(default="document"),
) -> IngestResponse:
    """Ingest an uploaded PDF, TXT, or Markdown file into chunks and Memory Cards."""
    try:
        content = await file.read()
        filename = file.filename or "untitled.txt"
        return ingest_file(
            title=title or filename,
            filename=filename,
            content_bytes=content,
            source_type=source_type,
            project=project,
        )
    except Exception as exc:
        raise _handle_endpoint_error(exc) from exc


@app.post("/ingest/text", response_model=IngestResponse)
def ingest_text_endpoint(payload: IngestTextRequest) -> IngestResponse:
    """Ingest raw pasted notes, Slack threads, or markdown text."""
    try:
        return ingest_raw_text(
            title=payload.title,
            text=payload.text,
            source_type=payload.source_type,
            project=payload.project,
        )
    except Exception as exc:
        raise _handle_endpoint_error(exc) from exc


@app.post("/qa", response_model=QAResponse)
def qa_endpoint(payload: QARequest) -> QAResponse:
    """Answer an organizational question with grounded citations and sufficiency status."""
    try:
        return answer_question(
            question=payload.question,
            session_id=payload.session_id,
            project=payload.project,
        )
    except Exception as exc:
        raise _handle_endpoint_error(exc) from exc


@app.post("/radar", response_model=RadarResponse)
def radar_endpoint(payload: RadarRequest) -> RadarResponse:
    """Run DejaVu Radar proactive memory scan against planned work or bugs."""
    try:
        return run_radar(
            context_text=payload.context_text,
            project=payload.project,
        )
    except Exception as exc:
        raise _handle_endpoint_error(exc) from exc


@app.get("/documents")
def documents_endpoint() -> list[dict[str, Any]]:
    """List ingested documents with chunk and memory card counts."""
    try:
        return get_documents()
    except Exception as exc:
        raise _handle_endpoint_error(exc) from exc


@app.get("/cards")
def cards_endpoint(
    project: Optional[str] = None,
    card_type: Optional[str] = None,
    status: Optional[str] = None,
) -> list[dict[str, Any]]:
    """List structured Memory Cards with optional project, type, and status filters."""
    try:
        return get_cards(project=project, card_type=card_type, status=status)
    except Exception as exc:
        raise _handle_endpoint_error(exc) from exc


@app.get("/timeline")
def timeline_endpoint(project: Optional[str] = None) -> dict[str, Any]:
    """Return chronological memory_events and memory_links."""
    try:
        return get_timeline(project=project)
    except Exception as exc:
        raise _handle_endpoint_error(exc) from exc


@app.get("/stats")
def stats_endpoint() -> dict[str, int]:
    """Return knowledge base summary counts."""
    try:
        return get_stats()
    except Exception as exc:
        raise _handle_endpoint_error(exc) from exc


@app.get("/dev/chunks")
def dev_chunks_endpoint(
    document_id: Optional[str] = None,
    limit: int = Query(default=100, ge=1, le=500),
) -> list[dict[str, Any]]:
    """Developer-only chunk inspector endpoint joined with parent document metadata."""
    try:
        supabase = require_supabase_client()

        docs_res = (
            supabase.table("documents")
            .select("id, title, project, source_type, uploaded_at")
            .order("uploaded_at", desc=True)
            .execute()
        )
        doc_map = {str(d["id"]): d for d in (docs_res.data or [])}

        query = supabase.table("chunks").select("id, document_id, text, page, embedding")
        clean_doc_id = (document_id or "").strip()
        if clean_doc_id:
            query = query.eq("document_id", clean_doc_id).limit(limit)
        else:
            query = query.limit(max(limit, 500))

        chunks_res = query.execute()
        rows: list[dict[str, Any]] = []
        for ch in chunks_res.data or []:
            did = str(ch.get("document_id") or "")
            doc = doc_map.get(did, {})
            text = str(ch.get("text") or "")
            rows.append(
                {
                    "id": str(ch.get("id") or ""),
                    "document_id": did,
                    "document_title": doc.get("title") or "Untitled Document",
                    "project": doc.get("project"),
                    "source_type": doc.get("source_type") or "document",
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
