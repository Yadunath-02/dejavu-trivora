"""DejaVu Radar proactive risk scanner, Timeline events, and Memory Card explorer."""

from typing import Any, Optional

from backend.ai import embed_text, generate_json
from backend.db import require_supabase_client
from backend.models import ExpertRecommendation, RadarAlertItem, RadarResponse

VALID_RISK_LEVELS = {"high", "medium", "low"}
VALID_ALERT_SEVERITIES = {"collision", "warning", "past_solution", "context"}


def run_radar(context_text: str, project: Optional[str] = None) -> RadarResponse:
    """Proactively scan organizational memory for collisions, past solutions, and experts."""
    supabase = require_supabase_client()
    cleaned_context = (context_text or "").strip()
    if not cleaned_context:
        raise ValueError("context_text must not be empty.")

    project_filter = project.strip().lower() if project and project.strip() else None
    card_fetch_count = 16 if project_filter else 8
    chunk_fetch_count = 10 if project_filter else 5

    ctx_embedding = embed_text(cleaned_context)

    cards_res = supabase.rpc(
        "match_memory_cards",
        {"query_embedding": ctx_embedding, "match_count": card_fetch_count},
    ).execute()
    chunks_res = supabase.rpc(
        "match_chunks",
        {"query_embedding": ctx_embedding, "match_count": chunk_fetch_count},
    ).execute()

    raw_cards = cards_res.data or []
    raw_chunks = chunks_res.data or []

    # Filter cards by project if requested
    matched_cards: list[dict[str, Any]] = []
    for card in raw_cards:
        if project_filter and str(card.get("project") or "").strip().lower() != project_filter:
            continue
        matched_cards.append(
            {
                "id": str(card.get("id", "")),
                "type": card.get("type"),
                "title": card.get("title"),
                "summary": card.get("summary"),
                "reasoning": card.get("reasoning"),
                "solution": card.get("solution"),
                "people": card.get("people") or [],
                "project": card.get("project"),
                "card_date": str(card.get("card_date") or ""),
                "status": card.get("status"),
                "source_quote": card.get("source_quote"),
                "similarity": round(float(card.get("similarity") or 0.0), 4),
            }
        )
        if len(matched_cards) >= 8:
            break

    # Enrich chunks with document titles and filter by project if requested
    doc_ids = sorted({str(c.get("document_id")) for c in raw_chunks if c.get("document_id")})
    doc_map: dict[str, dict[str, Any]] = {}
    if doc_ids:
        docs_res = supabase.table("documents").select("id, title, project, source_type").in_("id", doc_ids).execute()
        doc_map = {str(d["id"]): d for d in (docs_res.data or [])}

    matched_chunks: list[dict[str, Any]] = []
    for ch in raw_chunks:
        doc = doc_map.get(str(ch.get("document_id")), {})
        if project_filter and str(doc.get("project") or "").strip().lower() != project_filter:
            continue
        matched_chunks.append(
            {
                "doc_title": doc.get("title") or "Untitled Document",
                "page": int(ch.get("page") or 1),
                "text": str(ch.get("text") or ""),
                "similarity": round(float(ch.get("similarity") or 0.0), 4),
            }
        )
        if len(matched_chunks) >= 5:
            break

    # Fetch memory_links connected to matched cards
    card_ids = [c["id"] for c in matched_cards if c.get("id")]
    links: list[dict[str, Any]] = []
    if card_ids:
        seen_links: set[str] = set()
        for col in ("source_card", "target_card"):
            link_res = (
                supabase.table("memory_links")
                .select("id, source_card, target_card, relation_type, explanation")
                .in_(col, card_ids)
                .execute()
            )
            for row in link_res.data or []:
                lid = str(row["id"])
                if lid not in seen_links:
                    seen_links.add(lid)
                    links.append(row)

    if not matched_cards and not matched_chunks:
        return RadarResponse(
            risk_level="low",
            summary="No existing organizational memory matched this context yet. Upload documents to enable collision and solution discovery.",
            alerts=[],
            experts_to_consult=[],
            matched_cards=[],
        )

    cards_text = "\n".join(
        f"- [{c['type']} | {c['status']} | sim={c['similarity']:.2f} | date={c['card_date']}] {c['title']}: "
        f"{c['summary']} (Reasoning: {c.get('reasoning') or 'N/A'}; Solution: {c.get('solution') or 'N/A'}; "
        f"People: {', '.join(c.get('people') or []) or 'None'}; Quote: {c.get('source_quote') or 'N/A'})"
        for c in matched_cards
    )
    chunks_text = "\n".join(
        f"- [{ch['doc_title']} p.{ch['page']} | sim={ch['similarity']:.2f}]: {ch['text']}"
        for ch in matched_chunks
    )
    links_text = "\n".join(
        f"- Link ({lk.get('relation_type')}): {lk.get('explanation')}"
        for lk in links
    )

    system_instruction = (
        "You are DejaVu Radar, a proactive institutional memory advisor. "
        "Scan the teammate's planned change, RFC draft, or bug against historical organizational memory. "
        "Surface duplicate work, architectural collisions, superseded/deprecated approaches, past fixes, and domain experts. "
        "Ground every alert in the retrieved cards/chunks and never fabricate quotes or people."
    )

    prompt = f"""Teammate's Current Plan / Problem / Idea:
{cleaned_context}

MATCHED MEMORY CARDS:
{cards_text or "None"}

MATCHED DOCUMENT EXCERPTS:
{chunks_text or "None"}

EXISTING MEMORY LINKS:
{links_text or "None"}

Return strict JSON with these exact keys:
- "risk_level": strictly one of "high", "medium", or "low"
- "summary": 1-2 sentence executive takeaway for the teammate
- "alerts": array of objects:
  {{
    "severity": "collision" | "warning" | "past_solution" | "context",
    "title": str,
    "detail": str,
    "card_title": str,
    "source_quote": str
  }}
- "experts_to_consult": array of objects derived from the retrieved cards' people fields:
  {{ "name": str, "reason": str }}
"""

    llm_res = generate_json(
        prompt=prompt,
        system_instruction=system_instruction,
        default={},
        temperature=0.1,
    )
    if not isinstance(llm_res, dict):
        llm_res = {}

    risk_level = str(llm_res.get("risk_level", "low")).strip().lower()
    if risk_level not in VALID_RISK_LEVELS:
        risk_level = "low"

    summary = str(llm_res.get("summary") or "").strip() or (
        "Scanned organizational memory and surfaced relevant historical context."
    )

    alerts: list[RadarAlertItem] = []
    for raw_alert in llm_res.get("alerts") or []:
        if not isinstance(raw_alert, dict) or not raw_alert.get("title"):
            continue
        severity = str(raw_alert.get("severity", "context")).strip().lower()
        if severity not in VALID_ALERT_SEVERITIES:
            severity = "context"
        alerts.append(
            RadarAlertItem(
                severity=severity,  # type: ignore[arg-type]
                title=str(raw_alert.get("title", "")).strip(),
                detail=str(raw_alert.get("detail", "")).strip(),
                card_title=str(raw_alert.get("card_title", "")).strip(),
                source_quote=str(raw_alert.get("source_quote", "")).strip(),
            )
        )

    experts: list[ExpertRecommendation] = []
    for raw_exp in llm_res.get("experts_to_consult") or []:
        if not isinstance(raw_exp, dict) or not raw_exp.get("name"):
            continue
        experts.append(
            ExpertRecommendation(
                name=str(raw_exp.get("name", "")).strip(),
                reason=str(raw_exp.get("reason", "")).strip(),
            )
        )

    return RadarResponse(
        risk_level=risk_level,  # type: ignore[arg-type]
        summary=summary,
        alerts=alerts,
        experts_to_consult=experts,
        matched_cards=matched_cards,
    )


def get_timeline(project: Optional[str] = None) -> dict[str, Any]:
    """Return chronological memory_events enriched with card titles plus memory_links."""
    supabase = require_supabase_client()
    project_filter = project.strip().lower() if project and project.strip() else None

    cards_res = (
        supabase.table("memory_cards")
        .select("id, title, type, project, status, card_date")
        .execute()
    )
    all_cards = cards_res.data or []
    card_map = {str(c["id"]): c for c in all_cards}

    if project_filter:
        allowed_card_ids = {
            str(c["id"])
            for c in all_cards
            if str(c.get("project") or "").strip().lower() == project_filter
        }
    else:
        allowed_card_ids = set(card_map.keys())

    docs_res = supabase.table("documents").select("id, title").execute()
    doc_map = {str(d["id"]): d.get("title", "Unknown Document") for d in (docs_res.data or [])}

    events_res = (
        supabase.table("memory_events")
        .select("id, card_id, event_type, old_value, new_value, source_document, event_time")
        .order("event_time", desc=True)
        .execute()
    )
    enriched_events: list[dict[str, Any]] = []
    for ev in events_res.data or []:
        cid = str(ev.get("card_id", ""))
        if project_filter and cid not in allowed_card_ids:
            continue
        card_info = card_map.get(cid, {})
        enriched_events.append(
            {
                "id": str(ev.get("id", "")),
                "card_id": cid,
                "card_title": card_info.get("title", "Unknown Card"),
                "card_type": card_info.get("type", ""),
                "project": card_info.get("project"),
                "event_type": ev.get("event_type", ""),
                "old_value": ev.get("old_value"),
                "new_value": ev.get("new_value"),
                "source_document": str(ev.get("source_document")) if ev.get("source_document") else None,
                "document_title": doc_map.get(str(ev.get("source_document")), "") if ev.get("source_document") else "",
                "event_time": ev.get("event_time"),
            }
        )

    links_res = (
        supabase.table("memory_links")
        .select("id, source_card, target_card, relation_type, explanation, created_at")
        .order("created_at", desc=True)
        .execute()
    )
    enriched_links: list[dict[str, Any]] = []
    for lk in links_res.data or []:
        src_id = str(lk.get("source_card", ""))
        tgt_id = str(lk.get("target_card", ""))
        if project_filter and src_id not in allowed_card_ids and tgt_id not in allowed_card_ids:
            continue
        src_card = card_map.get(src_id, {})
        tgt_card = card_map.get(tgt_id, {})
        enriched_links.append(
            {
                "id": str(lk.get("id", "")),
                "source_card": src_id,
                "source_title": src_card.get("title", "Unknown Card"),
                "target_card": tgt_id,
                "target_title": tgt_card.get("title", "Unknown Card"),
                "relation_type": lk.get("relation_type", ""),
                "explanation": lk.get("explanation", ""),
                "created_at": lk.get("created_at"),
            }
        )

    conflicts_count = sum(1 for lk in enriched_links if lk.get("relation_type") == "contradicts")
    supersessions_count = sum(1 for lk in enriched_links if lk.get("relation_type") == "supersedes")

    return {
        "events": enriched_events,
        "links": enriched_links,
        "counts": {
            "events": len(enriched_events),
            "links": len(enriched_links),
            "conflicts": conflicts_count,
            "supersessions": supersessions_count,
        },
    }


def get_cards(
    project: Optional[str] = None,
    card_type: Optional[str] = None,
    status: Optional[str] = None,
) -> list[dict[str, Any]]:
    """Return memory_cards filtered optionally by project, card_type, and status."""
    supabase = require_supabase_client()
    query = (
        supabase.table("memory_cards")
        .select(
            "id, type, title, summary, reasoning, solution, people, project, "
            "card_date, status, source_chunk_id, source_quote, created_at"
        )
        .order("created_at", desc=True)
    )
    if card_type and card_type.strip().lower() != "all":
        query = query.eq("type", card_type.strip().lower())
    if status and status.strip().lower() != "all":
        query = query.eq("status", status.strip().lower())

    res = query.execute()
    rows = res.data or []
    if project and project.strip() and project.strip().lower() != "all":
        proj_target = project.strip().lower()
        rows = [r for r in rows if str(r.get("project") or "").strip().lower() == proj_target]
    return rows


def get_documents() -> list[dict[str, Any]]:
    """Return all ingested documents with chunk and memory card counts."""
    supabase = require_supabase_client()
    docs_res = (
        supabase.table("documents")
        .select("id, title, project, source_type, uploaded_at")
        .order("uploaded_at", desc=True)
        .execute()
    )
    docs = docs_res.data or []
    if not docs:
        return []

    chunks_res = supabase.table("chunks").select("id, document_id").execute()
    cards_res = supabase.table("memory_cards").select("id, source_chunk_id").execute()

    chunk_counts: dict[str, int] = {}
    chunk_to_doc: dict[str, str] = {}
    for ch in chunks_res.data or []:
        cid = str(ch.get("id", ""))
        did = str(ch.get("document_id", ""))
        if did:
            chunk_counts[did] = chunk_counts.get(did, 0) + 1
            chunk_to_doc[cid] = did

    card_counts: dict[str, int] = {}
    for card in cards_res.data or []:
        scid = str(card.get("source_chunk_id") or "")
        did = chunk_to_doc.get(scid)
        if did:
            card_counts[did] = card_counts.get(did, 0) + 1

    enriched: list[dict[str, Any]] = []
    for doc in docs:
        did = str(doc["id"])
        enriched.append(
            {
                **doc,
                "chunk_count": chunk_counts.get(did, 0),
                "card_count": card_counts.get(did, 0),
            }
        )
    return enriched


def get_stats() -> dict[str, int]:
    """Return high-level counts of documents, chunks, memory_cards, and conflicts."""
    supabase = require_supabase_client()

    docs_res = supabase.table("documents").select("id", count="exact").execute()
    chunks_res = supabase.table("chunks").select("id", count="exact").execute()
    cards_res = supabase.table("memory_cards").select("id", count="exact").execute()
    conflicts_res = (
        supabase.table("memory_links")
        .select("id", count="exact")
        .in_("relation_type", ["contradicts", "supersedes"])
        .execute()
    )

    return {
        "documents": docs_res.count if docs_res.count is not None else len(docs_res.data or []),
        "chunks": chunks_res.count if chunks_res.count is not None else len(chunks_res.data or []),
        "memory_cards": cards_res.count if cards_res.count is not None else len(cards_res.data or []),
        "conflicts": conflicts_res.count if conflicts_res.count is not None else len(conflicts_res.data or []),
    }
