"""FastAPI application entrypoint for DejaVu — AI Organizational Memory System."""

from typing import Optional
from uuid import UUID

from fastapi import FastAPI, File, Form, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from backend.config import get_settings
from backend.ingest import ingest_document
from backend.models import IngestResponse, QARequest, QAResponse, RadarAlert
from backend.qa import answer_question
from backend.radar import get_timeline_events, list_radar_alerts

settings = get_settings()

app = FastAPI(
    title="DejaVu API",
    description="Team CodeBlooded | TRIVORA 2026 — Project Echo",
    version="0.1.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health_check() -> dict:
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


@app.post("/ingest", response_model=IngestResponse)
async def ingest_endpoint(
    file: UploadFile = File(...),
    project: Optional[str] = Form(default=None),
    source_type: str = Form(default="document"),
) -> IngestResponse:
    """Ingest an uploaded document into chunks and structured memory cards."""
    content = await file.read()
    title = file.filename or "untitled"
    return ingest_document(
        title=title,
        content_bytes=content,
        source_type=source_type,
        project=project,
    )


@app.post("/ask", response_model=QAResponse)
def ask_endpoint(payload: QARequest) -> QAResponse:
    """Answer an organizational question with grounded citations and evidence status."""
    return answer_question(payload)


@app.get("/radar", response_model=list[RadarAlert])
def radar_endpoint(project: Optional[str] = None, limit: int = 20) -> list[RadarAlert]:
    """Return DejaVu Radar collision and contradiction alerts."""
    return list_radar_alerts(project=project, limit=limit)


@app.get("/timeline")
def timeline_endpoint(
    card_id: Optional[UUID] = None,
    project: Optional[str] = None,
) -> dict:
    """Return chronological memory evolution events."""
    events = get_timeline_events(card_id=card_id, project=project)
    return {"events": events, "count": len(events)}
