"""Shared Pydantic schemas for DejaVu API endpoints and internal pipelines."""

from datetime import date, datetime
from typing import Literal, Optional
from uuid import UUID

from pydantic import BaseModel, Field


EvidenceStatus = Literal["sufficient", "partial", "insufficient", "conflicting"]
MemoryStatus = Literal["active", "superseded", "resolved", "archived"]
AlertSeverity = Literal["low", "medium", "high"]


class MemoryCard(BaseModel):
    """Structured organizational memory unit extracted from source documents."""

    id: Optional[UUID] = None
    type: str = Field(..., description="Card category, e.g. decision, incident, lesson, policy")
    title: str
    summary: str
    reasoning: Optional[str] = None
    solution: Optional[str] = None
    people: list[str] = Field(default_factory=list)
    project: Optional[str] = None
    card_date: Optional[date] = None
    status: str = "active"
    source_chunk_id: Optional[UUID] = None
    source_quote: Optional[str] = None
    created_at: Optional[datetime] = None


class Citation(BaseModel):
    """Grounded citation linking a claim back to a specific source chunk or card."""

    document_id: Optional[UUID] = None
    document_title: Optional[str] = None
    chunk_id: Optional[UUID] = None
    card_id: Optional[UUID] = None
    page: Optional[int] = None
    source_quote: str
    similarity: Optional[float] = None


class QARequest(BaseModel):
    """Input payload for the /ask endpoint."""

    question: str = Field(..., min_length=1)
    session_id: str = "default"
    project: Optional[str] = None
    top_k: int = Field(default=5, ge=1, le=20)


class QAResponse(BaseModel):
    """Cited answer response with explicit evidence sufficiency classification."""

    question: str
    answer: str
    evidence_status: EvidenceStatus
    citations: list[Citation] = Field(default_factory=list)
    related_cards: list[MemoryCard] = Field(default_factory=list)


class RadarAlert(BaseModel):
    """Proactive DejaVu Radar collision, contradiction, or staleness alert."""

    id: Optional[UUID] = None
    alert_type: str = Field(..., description="collision, contradiction, supersession, or risk")
    severity: AlertSeverity = "medium"
    title: str
    explanation: str
    source_card_id: Optional[UUID] = None
    target_card_id: Optional[UUID] = None
    similarity: Optional[float] = None
    created_at: Optional[datetime] = None


class IngestResponse(BaseModel):
    """Summary returned after ingesting a document."""

    document_id: Optional[UUID] = None
    title: str
    chunks_created: int = 0
    cards_extracted: int = 0
    radar_alerts: list[RadarAlert] = Field(default_factory=list)
    message: str = "Ingestion stub executed."
