"""Grounded question-answering pipeline with citations and evidence sufficiency checks.

Owner: RAG & Grounding Lead
"""

from backend.models import QARequest, QAResponse


def answer_question(payload: QARequest) -> QAResponse:
    """Starter stub: retrieve relevant chunks/cards and synthesize a cited answer."""
    # TODO(RAG Lead):
    # 1. Embed `payload.question` with `gemini-embedding-2` (output_dimensionality=768).
    # 2. Query Supabase RPCs `match_memory_cards` and `match_chunks`.
    # 3. Determine evidence sufficiency (`sufficient`, `partial`, `insufficient`, `conflicting`).
    # 4. Generate grounded answer with `settings.GEMINI_MODEL` and log to `conversations`.
    return QAResponse(
        question=payload.question,
        answer=(
            "Q&A pipeline is currently a starter stub. "
            "Wire up vector retrieval (match_chunks / match_memory_cards) and Gemini synthesis in backend/qa.py."
        ),
        evidence_status="insufficient",
        citations=[],
        related_cards=[],
    )
