"""Persistent Conflict & Repeat Alerts store (Supabase + atomic local JSON fallback)."""

from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
from threading import Lock
from typing import Any, Optional

from backend.db import get_supabase_client

_ALERTS_PATH = (
    Path("/tmp/alerts_store.json")
    if os.environ.get("VERCEL")
    else Path(__file__).resolve().parent / "alerts_store.json"
)
_LOCK = Lock()


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _read_store() -> dict[str, list[dict[str, Any]]]:
    if not _ALERTS_PATH.exists():
        return {"conflicts": [], "repeats": []}
    try:
        raw = _ALERTS_PATH.read_text(encoding="utf-8")
        data = json.loads(raw)
        if isinstance(data, dict):
            return {
                "conflicts": list(data.get("conflicts") or []),
                "repeats": list(data.get("repeats") or []),
            }
    except Exception:
        pass
    return {"conflicts": [], "repeats": []}


def _write_store(store: dict[str, list[dict[str, Any]]]) -> None:
    try:
        _ALERTS_PATH.parent.mkdir(parents=True, exist_ok=True)
        tmp = _ALERTS_PATH.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(store, indent=2, default=str), encoding="utf-8")
        os.replace(tmp, _ALERTS_PATH)
    except Exception:
        pass


def _stable_id(prefix: str, *parts: str) -> str:
    raw = ":".join(str(p or "") for p in parts)
    return f"{prefix}_{hashlib.sha256(raw.encode('utf-8')).hexdigest()[:16]}"


def record_conflict_alert(
    *,
    team_id: Optional[str],
    relation_type: str,
    older_card_id: str,
    older_claim: str,
    older_source: str,
    older_date: Optional[str],
    newer_card_id: str,
    newer_claim: str,
    newer_source: str,
    newer_date: Optional[str],
    explanation: str,
    similarity: float = 0.0,
) -> dict[str, Any]:
    """Persist a cross-source conflict record without duplicating existing card pairs."""
    pair = sorted([str(older_card_id), str(newer_card_id)])
    cid = _stable_id("conf", pair[0], pair[1])
    now = _now_iso()
    record = {
        "id": cid,
        "kind": "conflict",
        "team_id": team_id or "",
        "relation_type": relation_type,
        "older_card_id": older_card_id,
        "older_claim": older_claim,
        "older_source": older_source,
        "older_date": older_date or "",
        "newer_card_id": newer_card_id,
        "newer_claim": newer_claim,
        "newer_source": newer_source,
        "newer_date": newer_date or "",
        "explanation": explanation,
        "similarity": round(float(similarity or 0.0), 4),
        "status": "open",
        "created_at": now,
    }
    with _LOCK:
        store = _read_store()
        existing = next((c for c in store["conflicts"] if c.get("id") == cid), None)
        if existing:
            return existing
        store["conflicts"].insert(0, record)
        _write_store(store)
    return record


def record_repeat_alert(
    *,
    team_id: Optional[str],
    new_title: str,
    new_excerpt: str,
    new_source: str,
    new_author: str,
    new_date: Optional[str],
    original_title: str,
    original_excerpt: str,
    original_source: str,
    original_author: str,
    original_date: Optional[str],
    similarity: float,
) -> dict[str, Any]:
    """Persist a semantic/BM25 repeat discussion alert cleanly."""
    rid = _stable_id("rep", new_title, original_title, new_excerpt[:80])
    now = _now_iso()
    record = {
        "id": rid,
        "kind": "repeat",
        "team_id": team_id or "",
        "new_title": new_title,
        "new_excerpt": new_excerpt[:400],
        "new_source": new_source,
        "new_author": new_author,
        "new_date": new_date or now[:10],
        "original_title": original_title,
        "original_excerpt": original_excerpt[:400],
        "original_source": original_source,
        "original_author": original_author,
        "original_date": original_date or "",
        "similarity": round(float(similarity or 0.0), 4),
        "status": "open",
        "created_at": now,
    }
    with _LOCK:
        store = _read_store()
        existing = next((r for r in store["repeats"] if r.get("id") == rid), None)
        if existing:
            return existing
        store["repeats"].insert(0, record)
        _write_store(store)
    return record


def _load_supabase_link_conflicts(team_id: Optional[str] = None) -> list[dict[str, Any]]:
    """Hydrate cross-source contradictions/supersessions stored in Supabase memory_links."""
    supabase = get_supabase_client()
    if not supabase:
        return []
    try:
        links_res = (
            supabase.table("memory_links")
            .select("*")
            .in_("relation_type", ["contradicts", "supersedes"])
            .order("created_at", desc=True)
            .limit(100)
            .execute()
        )
        links = links_res.data or []
        if not links:
            return []
        card_ids = sorted(
            {str(lk.get("source_card") or "") for lk in links}
            | {str(lk.get("target_card") or "") for lk in links}
        )
        card_ids = [c for c in card_ids if c]
        cards_by_id: dict[str, dict[str, Any]] = {}
        if card_ids:
            cards_res = (
                supabase.table("memory_cards")
                .select("id, title, summary, source_quote, source_provider, card_date, status, workspace_id, created_at")
                .in_("id", card_ids)
                .execute()
            )
            cards_by_id = {str(c["id"]): c for c in (cards_res.data or [])}

        out: list[dict[str, Any]] = []
        for lk in links:
            src_id = str(lk.get("source_card") or "")
            tgt_id = str(lk.get("target_card") or "")
            newer = cards_by_id.get(src_id, {})
            older = cards_by_id.get(tgt_id, {})
            if team_id and lk.get("workspace_id") and lk.get("workspace_id") != team_id:
                continue
            pair = sorted([src_id, tgt_id])
            cid = _stable_id("conf", pair[0], pair[1])
            older_status = str(older.get("status") or "active")
            out.append(
                {
                    "id": cid,
                    "link_id": str(lk.get("id") or ""),
                    "kind": "conflict",
                    "team_id": str(lk.get("workspace_id") or team_id or ""),
                    "relation_type": str(lk.get("relation_type") or "contradicts"),
                    "older_card_id": tgt_id,
                    "older_claim": str(older.get("summary") or older.get("title") or older.get("source_quote") or tgt_id),
                    "older_title": str(older.get("title") or ""),
                    "older_source": str(older.get("source_provider") or lk.get("source_provider_b") or "manual"),
                    "older_date": str(older.get("card_date") or str(older.get("created_at") or "")[:10]),
                    "newer_card_id": src_id,
                    "newer_claim": str(newer.get("summary") or newer.get("title") or newer.get("source_quote") or src_id),
                    "newer_title": str(newer.get("title") or ""),
                    "newer_source": str(newer.get("source_provider") or lk.get("source_provider_a") or "manual"),
                    "newer_date": str(newer.get("card_date") or str(newer.get("created_at") or "")[:10]),
                    "explanation": str(lk.get("explanation") or lk.get("reason") or ""),
                    "similarity": float(lk.get("confidence") or 0.0),
                    "status": "resolved" if older_status == "resolved" else "open",
                    "created_at": str(lk.get("created_at") or ""),
                }
            )
        return out
    except Exception:
        return []


def list_alerts_payload(team_id: Optional[str] = None) -> dict[str, Any]:
    """Return unified conflicts and repeated discussions for the given team."""
    with _LOCK:
        store = _read_store()

    conflicts_map: dict[str, dict[str, Any]] = {}
    for c in _load_supabase_link_conflicts(team_id):
        conflicts_map[c["id"]] = c
    for c in store["conflicts"]:
        if team_id and c.get("team_id") and c.get("team_id") != team_id:
            continue
        existing = conflicts_map.get(c["id"])
        # Preserve local resolution state even if Supabase link row still exists
        if existing and c.get("status") == "resolved":
            existing["status"] = "resolved"
        elif not existing:
            conflicts_map[c["id"]] = c

    conflicts = sorted(
        conflicts_map.values(),
        key=lambda x: (0 if x.get("status") == "open" else 1, str(x.get("created_at") or "")),
        reverse=False,
    )
    repeats = [
        r
        for r in store["repeats"]
        if not team_id or not r.get("team_id") or r.get("team_id") == team_id
    ]
    open_count = sum(1 for c in conflicts if c.get("status") == "open") + sum(
        1 for r in repeats if r.get("status") == "open"
    )
    return {
        "conflicts": conflicts,
        "repeats": repeats,
        "open_count": open_count,
    }


def resolve_alert_record(alert_id: str) -> Optional[dict[str, Any]]:
    """Mark a conflict or repeat alert resolved and keep newer decision canonical."""
    now = _now_iso()
    target: Optional[dict[str, Any]] = None
    with _LOCK:
        store = _read_store()
        for bucket in ("conflicts", "repeats"):
            for item in store[bucket]:
                if item.get("id") == alert_id:
                    item["status"] = "resolved"
                    item["resolved_at"] = now
                    target = dict(item)
                    break
            if target:
                break
        if target:
            _write_store(store)

    if target is None:
        # Check if alert_id came directly from Supabase memory_links
        for c in _load_supabase_link_conflicts():
            if c["id"] == alert_id or c.get("link_id") == alert_id:
                target = {**c, "status": "resolved", "resolved_at": now}
                with _LOCK:
                    store = _read_store()
                    store["conflicts"].insert(0, target)
                    _write_store(store)
                break

    if target and target.get("older_card_id"):
        supabase = get_supabase_client()
        if supabase:
            try:
                supabase.table("memory_cards").update({"status": "superseded"}).eq("id", target["older_card_id"]).execute()
            except Exception:
                pass
            if target.get("newer_card_id"):
                try:
                    supabase.table("memory_cards").update({"status": "active"}).eq("id", target["newer_card_id"]).execute()
                except Exception:
                    pass
    return target
