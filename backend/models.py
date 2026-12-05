"""Shared Pydantic schemas for DejaVu API endpoints and internal pipelines."""

from datetime import date, datetime
from typing import Any, Literal, Optional
from uuid import UUID

from pydantic import BaseModel, Field


EvidenceStatus = Literal["sufficient", "partial", "insufficient"]
MemoryStatus = Literal["active", "superseded", "resolved", "archived"]
RiskLevel = Literal["high", "medium", "low"]
AlertSeverity = Literal["collision", "warning", "past_solution", "context"]


class MemoryCard(BaseModel):
    """Structured organizational memory unit extracted from source documents."""

    id: Optional[UUID] = None
    type: str = Field(..., description="One of: decision, incident, lesson, architecture, policy")
    title: str
    summary: str
    reasoning: Optional[str] = ""
    solution: Optional[str] = ""
    people: list[str] = Field(default_factory=list)
    project: Optional[str] = None
    card_date: Optional[date] = None
    status: str = "active"
    source_chunk_id: Optional[UUID] = None
    source_quote: Optional[str] = ""
    created_at: Optional[datetime] = None


class IngestTextRequest(BaseModel):
    """JSON payload for ingesting pasted notes, Slack threads, or raw text."""

    title: str = Field(..., min_length=1)
    project: Optional[str] = None
    source_type: str = "meeting_notes"
    text: str = Field(..., min_length=1)


class CollisionSummary(BaseModel):
    """Collision or supersession link detected during ingestion."""

    relation_type: str
    explanation: str
    source_card_id: Optional[str] = None
    source_card_title: str = ""
    target_card_id: Optional[str] = None
    target_card_title: str = ""
    similarity: float = 0.0


class IngestResponse(BaseModel):
    """Summary returned after ingesting a file or raw text document."""

    document_id: str
    title: str
    chunks_created: int = 0
    cards_created: int = 0
    cards: list[dict[str, Any]] = Field(default_factory=list)
    links_created: int = 0
    collisions: list[CollisionSummary] = Field(default_factory=list)


class Citation(BaseModel):
    """Grounded citation linking a claim back to a retrieved source chunk."""

    ref: int = 1
    doc_title: str = "Unknown Document"
    page: int = 1
    quote: str = ""
    source_type: str = ""
    similarity: float = 0.0


class QARequest(BaseModel):
    """Input payload for POST /qa."""

    question: str = Field(..., min_length=1)
    session_id: Optional[str] = "default"
    project: Optional[str] = None


class QAResponse(BaseModel):
    """Cited answer response with explicit evidence sufficiency classification."""

    question: str
    answer: str
    evidence_status: EvidenceStatus
    confidence_note: str = ""
    citations: list[Citation] = Field(default_factory=list)
    conflicts_found: list[str] = Field(default_factory=list)
    related_people: list[str] = Field(default_factory=list)


class RadarRequest(BaseModel):
    """Input payload for POST /radar."""

    context_text: str = Field(..., min_length=1)
    project: Optional[str] = None


class RadarAlertItem(BaseModel):
    """Individual proactive alert surfaced by DejaVu Radar."""

    severity: AlertSeverity = "context"
    title: str
    detail: str
    card_title: str = ""
    source_quote: str = ""


class ExpertRecommendation(BaseModel):
    """Teammate or team recommended for consultation based on memory cards."""

    name: str
    reason: str


class RadarResponse(BaseModel):
    """Proactive risk and memory discovery response from POST /radar."""

    risk_level: RiskLevel = "low"
    summary: str
    alerts: list[RadarAlertItem] = Field(default_factory=list)
    experts_to_consult: list[ExpertRecommendation] = Field(default_factory=list)
    matched_cards: list[dict[str, Any]] = Field(default_factory=list)
