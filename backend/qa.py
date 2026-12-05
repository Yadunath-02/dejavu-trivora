"""Grounded question-answering engine with citations, conflict surfacing, and sufficiency checks."""

from typing import Any, Optional

from backend.ai import embed_text, generate_json
from backend.db import require_supabase_client
from backend.models import Citation, QAResponse

MIN_EVIDENCE_SIMILARITY = 0.45
VALID_EVIDENCE_STATUSES = {"sufficient", "partial", "insufficient"}


def _fetch_document_map(supabase: Any, doc_ids: list[str]) -> dict[str, dict[str, Any]]:
    """Fetch parent document metadata keyed by document UUID string."""
    unique_ids = sorted({d for d in doc_ids if d})
    if not unique_ids:
        return {}
    res = supabase.table("documents").select("id, title, project, source_type").in_("id", unique_ids).execute()
    return {str(row["id"]): row for row in (res.data or [])}


def _fetch_links_for_cards(supabase: Any, card_ids: list[str]) -> list[dict[str, Any]]:
    """Fetch memory_links involving any of the retrieved card IDs and enrich card titles."""
    unique_ids = sorted({c for c in card_ids if c})
    if not unique_ids:
        return []

    links_by_id: dict[str, dict[str, Any]] = {}
    for col in ("source_card", "target_card"):
        res = (
            supabase.table("memory_links")
            .select("id, source_card, target_card, relation_type, explanation, created_at")
            .in_(col, unique_ids)
            .execute()
        )
        for row in res.data or []:
            links_by_id[str(row["id"])] = row

    if not links_by_id:
        return []

    referenced_ids = sorted(
        {
            str(link[k])
            for link in links_by_id.values()
            for k in ("source_card", "target_card")
            if link.get(k)
        }
    )
    cards_res = (
        supabase.table("memory_cards")
        .select("id, title, status, card_date")
        .in_("id", referenced_ids)
        .execute()
    )
    card_lookup = {str(c["id"]): c for c in (cards_res.data or [])}

    enriched: list[dict[str, Any]] = []
    for link in links_by_id.values():
        src = card_lookup.get(str(link.get("source_card")), {})
        tgt = card_lookup.get(str(link.get("target_card")), {})
        enriched.append(
            {
                "relation_type": link.get("relation_type", ""),
                "explanation": link.get("explanation", ""),
                "source_title": src.get("title", "Unknown card"),
                "source_status": src.get("status", "active"),
                "target_title": tgt.get("title", "Unknown card"),
                "target_status": tgt.get("status", "active"),
            }
        )
    return enriched


def _persist_conversation(
    supabase: Any,
    session_id: Optional[str],
    question: str,
    answer: str,
    citations: list[Citation],
) -> None:
    """Save the Q&A turn into the Supabase conversations table."""
    supabase.table("conversations").insert(
        {
            "session_id": (session_id or "default").strip() or "default",
            "question": question,
            "answer": answer,
            "citations": [c.model_dump() for c in citations],
        }
    ).execute()


def answer_question(
    question: str,
    session_id: Optional[str] = None,
    project: Optional[str] = None,
) -> QAResponse:
    """Retrieve matching chunks and memory cards, surface conflicts, and synthesize a cited answer."""
    supabase = require_supabase_client()
    cleaned_question = (question or "").strip()
    if not cleaned_question:
        raise ValueError("Question must not be empty.")

    project_filter = project.strip().lower() if project and project.strip() else None
    fetch_count = 15 if project_filter else 6

    q_embedding = embed_text(cleaned_question)

    chunks_res = supabase.rpc(
        "match_chunks",
        {"query_embedding": q_embedding, "match_count": fetch_count},
    ).execute()
    cards_res = supabase.rpc(
        "match_memory_cards",
        {"query_embedding": q_embedding, "match_count": fetch_count},
    ).execute()

    raw_chunks = chunks_res.data or []
    raw_cards = cards_res.data or []

    doc_map = _fetch_document_map(
        supabase,
        [str(c.get("document_id")) for c in raw_chunks if c.get("document_id")],
    )

    # Enrich chunks with parent document title/source_type and apply optional project filter
    chunks: list[dict[str, Any]] = []
    for ch in raw_chunks:
        doc = doc_map.get(str(ch.get("document_id")), {})
        doc_project = str(doc.get("project") or "").strip().lower()
        if project_filter and doc_project != project_filter:
            continue
        chunks.append(
            {
                "id": str(ch.get("id", "")),
                "document_id": str(ch.get("document_id", "")),
                "doc_title": doc.get("title") or "Untitled Document",
                "source_type": doc.get("source_type") or "document",
                "page": int(ch.get("page") or 1),
                "text": str(ch.get("text") or ""),
                "similarity": float(ch.get("similarity") or 0.0),
            }
        )
        if len(chunks) >= 6:
            break

    # Apply optional project filter to matched memory cards
    cards: list[dict[str, Any]] = []
    for card in raw_cards:
        card_project = str(card.get("project") or "").strip().lower()
        if project_filter and card_project != project_filter:
            continue
        cards.append(card)
        if len(cards) >= 6:
            break

    max_similarity = max(
        [c["similarity"] for c in chunks] + [float(m.get("similarity") or 0.0) for m in cards],
        default=0.0,
    )

    # Grounding guardrail: refuse to guess when retrieved evidence is absent or below 0.45
    if not (chunks or cards) or max_similarity < MIN_EVIDENCE_SIMILARITY:
        scope_note = f" for project '{project}'" if project_filter else ""
        answer = (
            f"I do not have sufficient verified organizational memory{scope_note} to answer this question reliably. "
            "No retrieved document chunks or memory cards met the minimum relevance threshold (>= 0.45 similarity). "
            "Try ingesting the relevant RFC, postmortem, or meeting notes first."
        )
        response = QAResponse(
            question=cleaned_question,
            answer=answer,
            evidence_status="insufficient",
            confidence_note=(
                f"Highest retrieved similarity was {max_similarity:.2f}, below the 0.45 grounding threshold."
            ),
            citations=[],
            conflicts_found=[],
            related_people=[],
        )
        _persist_conversation(supabase, session_id, cleaned_question, response.answer, response.citations)
        return response

    # Resolve linked conflicts / supersessions across retrieved cards
    card_ids = [str(c.get("id")) for c in cards if c.get("id")]
    card_links = _fetch_links_for_cards(supabase, card_ids)

    # Build numbered source catalog [1]..[N] so Gemini only cites real retrieved passages
    source_catalog: dict[int, dict[str, Any]] = {}
    evidence_blocks: list[str] = []
    ref_num = 1

    for ch in chunks:
        source_catalog[ref_num] = {
            "ref": ref_num,
            "doc_title": ch["doc_title"],
            "page": ch["page"],
            "source_type": ch["source_type"],
            "similarity": round(ch["similarity"], 4),
            "text": ch["text"],
        }
        evidence_blocks.append(
            f"[{ref_num}] Document: {ch['doc_title']} | Type: {ch['source_type']} | "
            f"Page: {ch['page']} | Similarity: {ch['similarity']:.2f}\n"
            f"Content: {ch['text']}"
        )
        ref_num += 1

    card_blocks: list[str] = []
    for m in cards:
        people_str = ", ".join(m.get("people") or []) or "Unassigned"
        card_blocks.append(
            f"- Card ({m.get('type')} | status={m.get('status')} | date={m.get('card_date')} | "
            f"similarity={float(m.get('similarity') or 0.0):.2f}): {m.get('title')}\n"
            f"  Summary: {m.get('summary')}\n"
            f"  Reasoning: {m.get('reasoning') or 'N/A'}\n"
            f"  Solution: {m.get('solution') or 'N/A'}\n"
            f"  People: {people_str}\n"
            f"  Quote: {m.get('source_quote') or 'N/A'}"
        )

    link_blocks = [
        f"- {lk['relation_type'].upper()}: '{lk['source_title']}' ({lk['source_status']}) -> "
        f"'{lk['target_title']}' ({lk['target_status']}): {lk['explanation']}"
        for lk in card_links
    ]

    system_instruction = (
        "You are DejaVu, a strictly grounded organizational memory assistant. "
        "Answer ONLY using the numbered document chunks, memory cards, and memory links provided. "
        "Every factual claim must be backed by inline citation markers like [1], [2]. "
        "Never fabricate documents, quotes, or people. If evidence is missing or does not answer the question, "
        "set evidence_status to 'insufficient' and explain what is missing."
    )

    prompt = f"""User Question: {cleaned_question}

RETRIEVED DOCUMENT CHUNKS (use [ref] markers to cite):
{chr(10).join(evidence_blocks) if evidence_blocks else "None"}

RETRIEVED MEMORY CARDS:
{chr(10).join(card_blocks) if card_blocks else "None"}

MEMORY LINKS (CONTRADICTIONS / SUPERSESSIONS):
{chr(10).join(link_blocks) if link_blocks else "None"}

Return strict JSON with these exact keys:
- "answer": clear, direct answer referencing retrieved chunks with [1], [2] markers.
- "evidence_status": strictly one of "sufficient", "partial", or "insufficient".
- "confidence_note": 1 short sentence explaining why evidence is sufficient, partial, or insufficient.
- "citations": array of objects ONLY for sources actually cited in your answer:
  {{ "ref": int, "doc_title": str, "page": int, "quote": str, "source_type": str, "similarity": float }}
- "conflicts_found": array of strings summarizing any contradictions or superseded decisions visible in the evidence or memory links (empty array if none).
- "related_people": array of relevant person/team names mentioned in the retrieved cards (empty array if none).
"""

    llm_res = generate_json(
        prompt=prompt,
        system_instruction=system_instruction,
        default={},
        temperature=0.1,
    )
    if not isinstance(llm_res, dict):
        llm_res = {}

    status = str(llm_res.get("evidence_status", "partial")).strip().lower()
    if status not in VALID_EVIDENCE_STATUSES:
        status = "partial"

    answer_text = str(llm_res.get("answer") or "").strip()
    if not answer_text:
        status = "insufficient"
        answer_text = "I could not synthesize a grounded answer from the retrieved organizational memory."

    confidence_note = str(llm_res.get("confidence_note") or "").strip()

    # Validate citations against retrieved catalog so fabricated sources cannot leak through
    validated_citations: list[Citation] = []
    seen_refs: set[int] = set()
    raw_citations = llm_res.get("citations") or []
    if isinstance(raw_citations, list):
        for item in raw_citations:
            if not isinstance(item, dict):
                continue
            try:
                ref_id = int(item.get("ref"))
            except (TypeError, ValueError):
                continue
            if ref_id not in source_catalog or ref_id in seen_refs:
                continue
            seen_refs.add(ref_id)
            src = source_catalog[ref_id]
            quote = str(item.get("quote") or "").strip() or src["text"][:220]
            validated_citations.append(
                Citation(
                    ref=ref_id,
                    doc_title=src["doc_title"],
                    page=src["page"],
                    quote=quote,
                    source_type=src["source_type"],
                    similarity=src["similarity"],
                )
            )

    raw_conflicts = llm_res.get("conflicts_found") or []
    conflicts_found = [str(c).strip() for c in raw_conflicts if str(c).strip()] if isinstance(raw_conflicts, list) else []

    # Ensure active contradicts/supersedes links are never silently dropped
    if not conflicts_found and card_links:
        for lk in card_links:
            if lk["relation_type"] in {"contradicts", "supersedes"}:
                conflicts_found.append(
                    f"{lk['relation_type'].capitalize()}: '{lk['source_title']}' -> '{lk['target_title']}' ({lk['explanation']})"
                )

    raw_people = llm_res.get("related_people") or []
    related_people = [str(p).strip() for p in raw_people if str(p).strip()] if isinstance(raw_people, list) else []
    if not related_people:
        deduped: list[str] = []
        for m in cards:
            for person in m.get("people") or []:
                if person and person not in deduped:
                    deduped.append(person)
        related_people = deduped[:8]

    response = QAResponse(
        question=cleaned_question,
        answer=answer_text,
        evidence_status=status,  # type: ignore[arg-type]
        confidence_note=confidence_note,
        citations=validated_citations,
        conflicts_found=conflicts_found,
        related_people=related_people,
    )
    _persist_conversation(supabase, session_id, cleaned_question, response.answer, response.citations)
    return response
