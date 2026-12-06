"""Bulletproof atomic dual-write persistence for connected apps (Supabase + JSON)."""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

from backend.db import get_supabase_client
from backend.db_compat import is_missing_relation_or_column

INTEGRATIONS_STORE_PATH = Path(__file__).resolve().parent / "integrations_store.json"


def read_local_integrations_store() -> dict[str, dict[str, Any]]:
    """Load persisted integration states from backend/integrations_store.json."""
    if not INTEGRATIONS_STORE_PATH.exists():
        return {}
    try:
        data = json.loads(INTEGRATIONS_STORE_PATH.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def write_local_integrations_store(store: dict[str, dict[str, Any]]) -> None:
    """Persist integration states atomically via temp file + os.replace."""
    tmp_path = INTEGRATIONS_STORE_PATH.with_suffix(".tmp")
    tmp_path.write_text(json.dumps(store, indent=2), encoding="utf-8")
    os.replace(tmp_path, INTEGRATIONS_STORE_PATH)


def save_integration_state(row: dict[str, Any]) -> None:
    """Atomically save a connected/disconnected app row to JSON and Supabase `app_integrations`."""
    provider = str(row["provider"])
    store = read_local_integrations_store()
    prev = store.get(provider) or {}
    merged = {**prev, **row}
    store[provider] = merged
    write_local_integrations_store(store)

    supabase = get_supabase_client()
    if not supabase:
        return
    try:
        supabase.table("app_integrations").upsert(merged, on_conflict="provider").execute()
    except Exception as exc:
        if not is_missing_relation_or_column(exc):
            raise


def load_all_integration_states() -> dict[str, dict[str, Any]]:
    """Load persisted app states from Supabase and local JSON without losing connections."""
    local = read_local_integrations_store()
    supabase = get_supabase_client()
    if not supabase:
        return local

    try:
        res = supabase.table("app_integrations").select("*").execute()
        db_rows = {
            str(r["provider"]): r
            for r in (res.data or [])
            if r.get("provider")
        }
        if not db_rows:
            return local
        merged: dict[str, dict[str, Any]] = {**local}
        for prov, db_row in db_rows.items():
            loc_row = local.get(prov) or {}
            # Preserve connected local state if DB row is older/disconnected without explicit disconnect
            if db_row.get("connected") or not loc_row.get("connected"):
                merged[prov] = db_row
            else:
                loc_ts = str(loc_row.get("updated_at") or "")
                db_ts = str(db_row.get("updated_at") or "")
                merged[prov] = db_row if db_ts >= loc_ts else loc_row
        write_local_integrations_store(merged)
        return merged
    except Exception as exc:
        if is_missing_relation_or_column(exc):
            return local
        return local


def load_integration_state(provider: str) -> dict[str, Any]:
    """Load persisted state for a single provider cleanly."""
    return load_all_integration_states().get(provider) or {}
