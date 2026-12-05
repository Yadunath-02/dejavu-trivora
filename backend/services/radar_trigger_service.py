"""Proactive Radar trigger service: evaluates newly synced knowledge with deduplication & cooldowns."""

from __future__ import annotations

from datetime import datetime, timezone
import hashlib
from typing import Any, Optional

from backend.ai import embed_text
from backend.db import get_supabase_client
from backend.db_compat import is_missing_relation_or_column


def _make_dedupe_key(trigger_type: str, card_a: str, card_b: Optional[str] = None) -> str:
    pair = sorted([card_a, card_b or ""])
    raw = f"{trigger_type}:{pair[0]}:{pair[1]}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:32]


def _insert_alert_if_new(supabase: Any, alert_row: dict[str, Any]) -> Optional[dict[str, Any]]:
    """Insert a proactive alert only if no open or dismissed alert shares its dedupe_key."""
    try:
        existing = (
            supabase.table("radar_alerts")
            .select("id, status")
            .eq("workspace_id", alert_row["workspace_id"])
            .eq("dedupe_key", alert_row["dedupe_key"])
            .limit(1)
            .execute()
        )
        if existing.data:
            return None
        res = supabase.table("radar_alerts").insert(alert_row).execute()
        return (res.data or [None])[0]
    except Exception as exc:
        if is_missing_relation_or_column(exc):
            return None
        raise


def generate_proactive_alerts_for_synced_cards(
    *,
    workspace_id: str,
    owner_id: str,
    source_provider: str,
    source_record_id: Optional[str],
    created_cards: list[dict[str, Any]],
    collisions: list[Any],
    created_links: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Inspect newly ingested cards, collisions, and cross-source links to emit Radar Alerts."""
    supabase = get_supabase_client()
    if not supabase:
        return []

    emitted: list[dict[str, Any]] = []

    # 1. Surface high-confidence contradictions & supersessions from collision/link checks
    for col in collisions:
        rel = getattr(col, "relation_type", None) or (col.get("relation_type") if isinstance(col, dict) else "")
        src_id = getattr(col, "source_card_id", None) or col.get("source_card_id")
        tgt_id = getattr(col, "target_card_id", None) or col.get("target_card_id")
        if not src_id:
            continue
        trig = "contradiction_detected" if rel == "contradicts" else "decision_superseded"
        sev = "high" if rel == "contradicts" else "medium"
        title_txt = (
            f"Contradiction detected from {source_provider}: {getattr(col, 'source_card_title', '')}"
            if rel == "contradicts"
            else f"Older memory superseded by {source_provider}: {getattr(col, 'target_card_title', '')}"
        )
        row = _insert_alert_if_new(
            supabase,
            {
                "workspace_id": workspace_id,
                "owner_id": owner_id,
                "source_provider": source_provider,
                "source_record_id": source_record_id,
                "related_card_id": tgt_id or src_id,
                "trigger_type": trig,
                "severity": sev,
                "title": title_txt[:180],
                "summary": str(getattr(col, "explanation", "") or "Conflict or update detected across sources."),
                "reason": f"Cross-source {rel} discovered during {source_provider} synchronization.",
                "evidence_quote": str(getattr(col, "target_quote", "") or getattr(col, "source_quote", "")),
                "confidence": float(getattr(col, "similarity", 0.78) or 0.78),
                "dedupe_key": _make_dedupe_key(trig, str(src_id), str(tgt_id)),
                "status": "open",
            },
        )
        if row:
            emitted.append(row)

    # 2. Check newly synced cards for high-similarity forgotten incidents or prior decisions
    for card in created_cards:
        cid = str(card.get("id") or "")
        if not cid:
            continue
        query_txt = f"{card.get('title', '')}\n{card.get('summary', '')}"
        vec = embed_text(query_txt)
        try:
            rpc_res = supabase.rpc(
                "match_memory_cards_scoped",
                {
                    "query_embedding": vec,
                    "match_count": 5,
                    "target_workspace_id": workspace_id,
                    "include_legacy_public": False,
                    "filter_source_provider": None,
                },
            ).execute()
            matches = rpc_res.data or []
        except Exception as exc:
            if not is_missing_relation_or_column(exc):
                raise
            matches = []

        for match in matches:
            mid = str(match.get("id") or "")
            sim = float(match.get("similarity") or 0.0)
            if not mid or mid == cid or sim < 0.72:
                continue
            mtype = str(match.get("type") or "")
            if mtype == "incident":
                trig = "repeated_incident"
                sev = "high"
                title = f"Repeated incident context: {match.get('title', 'Prior Incident')}"
            elif mtype in {"decision", "architecture", "policy"} and str(match.get("status") or "active") == "active":
                trig = "relevant_prior_decision"
                sev = "medium"
                title = f"Related prior {mtype}: {match.get('title', '')}"
            else:
                continue

            row = _insert_alert_if_new(
                supabase,
                {
                    "workspace_id": workspace_id,
                    "owner_id": owner_id,
                    "source_provider": source_provider,
                    "source_record_id": source_record_id,
                    "related_card_id": mid,
                    "trigger_type": trig,
                    "severity": sev,
                    "title": title[:180],
                    "summary": f"Newly synced {source_provider} item '{card.get('title')}' strongly overlaps with prior memory from {match.get('source_provider') or 'manual'}.",
                    "reason": f"Semantic similarity {sim:.2f} matched existing {mtype} ({match.get('card_date') or 'recorded earlier'}).",
                    "evidence_quote": str(match.get("source_quote") or ""),
                    "confidence": round(sim, 4),
                    "dedupe_key": _make_dedupe_key(trig, cid, mid),
                    "status": "open",
                },
            )
            if row:
                emitted.append(row)

    return emitted


def list_workspace_alerts(workspace_id: str, status_filter: Optional[str] = None, limit: int = 50) -> tuple[list[dict[str, Any]], bool]:
    """Return persisted proactive Radar alerts for a workspace cleanly."""
    supabase = get_supabase_client()
    if not supabase:
        return [], False
    try:
        query = (
            supabase.table("radar_alerts")
            .select("*")
            .eq("workspace_id", workspace_id)
            .order("created_at", desc=True)
            .limit(limit)
        )
        if status_filter and status_filter != "all":
            query = query.eq("status", status_filter)
        res = query.execute()
        return (res.data or []), True
    except Exception as exc:
        if is_missing_relation_or_column(exc):
            return [], False
        raise


def update_workspace_alert_status(workspace_id: str, alert_id: str, new_status: str) -> Optional[dict[str, Any]]:
    """Mark an alert as reviewed, dismissed, or reopened strictly within workspace."""
    if new_status not in {"open", "reviewed", "dismissed"}:
        raise ValueError("Alert status must be 'open', 'reviewed', or 'dismissed'.")
    supabase = get_supabase_client()
    if not supabase:
        return None
    try:
        res = (
            supabase.table("radar_alerts")
            .update({"status": new_status, "reviewed_at": datetime.now(timezone.utc).isoformat()})
            .eq("id", alert_id)
            .eq("workspace_id", workspace_id)
            .execute()
        )
        return (res.data or [None])[0]
    except Exception as exc:
        if is_missing_relation_or_column(exc):
            return None
        raise
