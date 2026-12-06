"""Cross-source relationship engine linking Memory Cards across Email, Docs, GitHub & Meetings."""

from __future__ import annotations

from typing import Any, Optional

from backend.ai import embed_text, generate_json
from backend.db import get_supabase_client, require_supabase_client
from backend.db_compat import is_missing_relation_or_column

CROSS_RELATION_TYPES = {
    "contradicts",
    "supersedes",
    "updates",
    "supports",
    "solved_by",
    "same_incident",
    "same_project",
    "relates_to",
    "related_to",
    "none",
}


def _pair_linked(supabase: Any, card_a: str, card_b: str) -> bool:
    r1 = (
        supabase.table("memory_links")
        .select("id")
        .eq("source_card", card_a)
        .eq("target_card", card_b)
        .limit(1)
        .execute()
    )
    if r1.data:
        return True
    r2 = (
        supabase.table("memory_links")
        .select("id")
        .eq("source_card", card_b)
        .eq("target_card", card_a)
        .limit(1)
        .execute()
    )
    return bool(r2.data)


def classify_cross_source_relationship(card_new: dict[str, Any], card_old: dict[str, Any]) -> dict[str, Any]:
    """Use Gemini with strict schema & grounded quotes to classify cross-source links."""
    system_instruction = (
        "You analyze organizational memory cards across different tools (Gmail, Google Drive, Meet, GitHub, manual docs). "
        "Determine the semantic relationship strictly from provided titles, summaries, solutions, dates, and source quotes. "
        "Return strict JSON with keys: relation_type, confidence, explanation. Do not invent facts."
    )
    prompt = f"""Compare these two organizational memory cards and classify the relationship from NEWER_CARD to EXISTING_CARD.

NEWER_CARD:
- Provider: {card_new.get('source_provider') or 'manual'}
- Type: {card_new.get('type')}
- Title: {card_new.get('title')}
- Project: {card_new.get('project')}
- Date: {card_new.get('card_date')}
- Summary: {card_new.get('summary')}
- Solution: {card_new.get('solution')}
- Quote: {card_new.get('source_quote')}

EXISTING_CARD:
- Provider: {card_old.get('source_provider') or 'manual'}
- Type: {card_old.get('type')}
- Title: {card_old.get('title')}
- Project: {card_old.get('project')}
- Date: {card_old.get('card_date')}
- Status: {card_old.get('status')}
- Summary: {card_old.get('summary')}
- Solution: {card_old.get('solution')}
- Quote: {card_old.get('source_quote')}

Allowed "relation_type" values:
- "contradicts": direct technical/policy contradiction between active claims
- "supersedes": newer decision/policy explicitly replaces or updates the older one
- "updates": newer email/document refines, modifies, or adds follow-up status to the older one
- "solved_by": newer decision/PR/fix resolves the older incident/issue (or vice versa)
- "same_incident": both cards describe the same production outage/bug across platforms
- "supports": newer evidence reinforces or validates the existing decision
- "same_project": distinct milestones/artifacts cleanly belonging to the same initiative
- "relates_to": clear meaningful topical connection
- "none": weak or coincidental overlap

Return strict JSON:
{{
  "relation_type": "...",
  "confidence": 0.0,
  "explanation": "1 grounded sentence citing how the two sources relate."
}}"""

    res = generate_json(
        prompt=prompt,
        system_instruction=system_instruction,
        default={"relation_type": "none", "confidence": 0.0, "explanation": ""},
        temperature=0.0,
    )
    if not isinstance(res, dict):
        return {"relation_type": "none", "confidence": 0.0, "explanation": ""}

    rel = str(res.get("relation_type") or "none").strip().lower()
    if rel not in CROSS_RELATION_TYPES:
        rel = "none"
    try:
        conf = max(0.0, min(1.0, float(res.get("confidence") or 0.0)))
    except (TypeError, ValueError):
        conf = 0.0
    explanation = str(res.get("explanation") or "").strip()
    return {"relation_type": rel, "confidence": round(conf, 3), "explanation": explanation}


def discover_cross_source_links_for_card(
    *,
    card: dict[str, Any],
    workspace_id: Optional[str],
    source_document_id: Optional[str] = None,
    min_similarity: float = 0.58,
) -> list[dict[str, Any]]:
    """Find and persist semantic relationships for a card across other workspace sources."""
    supabase = require_supabase_client()
    card_id = str(card.get("id") or "")
    if not card_id:
        return []

    embed_input = "\n".join(
        p for p in [str(card.get("title") or ""), str(card.get("summary") or ""), str(card.get("solution") or "")] if p
    )
    if not embed_input.strip():
        return []

    vec = embed_text(embed_input)
    candidates: list[dict[str, Any]] = []
    if workspace_id:
        try:
            rpc_res = supabase.rpc(
                "match_memory_cards_scoped",
                {
                    "query_embedding": vec,
                    "match_count": 8,
                    "target_workspace_id": workspace_id,
                    "include_legacy_public": True,
                    "filter_source_provider": None,
                },
            ).execute()
            candidates = rpc_res.data or []
        except Exception as exc:
            if not is_missing_relation_or_column(exc):
                raise

    if not candidates:
        rpc_res = supabase.rpc("match_memory_cards", {"query_embedding": vec, "match_count": 8}).execute()
        candidates = [
            c
            for c in (rpc_res.data or [])
            if (workspace_id is None and c.get("workspace_id") is None)
            or (workspace_id is not None and c.get("workspace_id") in (workspace_id, None))
        ]

    created_links: list[dict[str, Any]] = []
    for cand in candidates:
        cand_id = str(cand.get("id") or "")
        sim = float(cand.get("similarity") or 0.0)
        if not cand_id or cand_id == card_id or sim < min_similarity:
            continue
        if _pair_linked(supabase, card_id, cand_id):
            continue

        verdict = classify_cross_source_relationship(card, cand)
        rel = verdict["relation_type"]
        if rel == "none":
            continue

        payload = {
            "source_card": card_id,
            "target_card": cand_id,
            "relation_type": rel,
            "explanation": verdict["explanation"],
            "workspace_id": workspace_id,
            "reason": verdict["explanation"],
            "confidence": verdict["confidence"] or round(sim, 3),
            "source_provider_a": card.get("source_provider") or "manual",
            "source_provider_b": cand.get("source_provider") or "manual",
        }
        try:
            ins = supabase.table("memory_links").insert(payload).execute()
        except Exception as exc:
            if is_missing_relation_or_column(exc):
                ins = (
                    supabase.table("memory_links")
                    .insert(
                        {
                            "source_card": card_id,
                            "target_card": cand_id,
                            "relation_type": rel,
                            "explanation": verdict["explanation"],
                        }
                    )
                    .execute()
                )
            else:
                raise

        if rel == "supersedes" and str(cand.get("status") or "active") != "superseded":
            supabase.table("memory_cards").update({"status": "superseded"}).eq("id", cand_id).execute()
            supabase.table("memory_events").insert(
                {
                    "card_id": cand_id,
                    "event_type": "superseded",
                    "old_value": str(cand.get("status") or "active"),
                    "new_value": "superseded",
                    "source_document": source_document_id,
                }
            ).execute()

        row = (ins.data or [payload])[0]
        created_links.append({**row, "target_title": cand.get("title"), "similarity": round(sim, 4)})
    return created_links


def get_workspace_relationship_graph(workspace_id: str, include_legacy_public: bool = False) -> dict[str, Any]:
    """Return nodes (`memory_cards`) and edges (`memory_links`) for timeline/graph visualization."""
    supabase = get_supabase_client()
    if not supabase:
        return {"nodes": [], "edges": []}

    cards_res = (
        supabase.table("memory_cards")
        .select("*")
        .order("created_at", desc=True)
        .limit(120)
        .execute()
    )
    visible_cards = [
        {k: v for k, v in c.items() if k != "embedding"}
        for c in (cards_res.data or [])
        if (c.get("workspace_id") == workspace_id) or (include_legacy_public and c.get("workspace_id") is None)
    ]
    visible_ids = {str(c["id"]) for c in visible_cards if c.get("id")}
    if not visible_ids:
        return {"nodes": [], "edges": []}

    links_res = supabase.table("memory_links").select("*").order("created_at", desc=True).limit(200).execute()
    edges = [
        link
        for link in (links_res.data or [])
        if str(link.get("source_card")) in visible_ids and str(link.get("target_card")) in visible_ids
    ]
    return {"nodes": visible_cards, "edges": edges}
