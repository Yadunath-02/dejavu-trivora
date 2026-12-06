"""Serverless-safe atomic persistence for connected apps (Supabase app_integrations / app_state + JSON)."""

from __future__ import annotations

from datetime import datetime, timezone
import json
import os
from pathlib import Path
from typing import Any

from backend.db import get_supabase_client
from backend.db_compat import is_missing_relation_or_column

IS_VERCEL = bool(os.environ.get("VERCEL"))
INTEGRATIONS_STORE_PATH = (
    Path("/tmp/integrations_store.json")
    if IS_VERCEL
    else Path(__file__).resolve().parent / "integrations_store.json"
)

_SUPABASE_CORE_FIELDS = {
    "provider",
    "connected",
    "api_key",
    "refresh_token",
    "masked_key",
    "account_email",
    "synced_records",
    "last_synced_at",
    "updated_at",
}


def read_local_integrations_store() -> dict[str, dict[str, Any]]:
    """Load persisted integration states from JSON store."""
    if not INTEGRATIONS_STORE_PATH.exists():
        return {}
    try:
        data = json.loads(INTEGRATIONS_STORE_PATH.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def write_local_integrations_store(store: dict[str, dict[str, Any]]) -> None:
    """Persist integration states atomically via temp file + os.replace (Vercel /tmp safe)."""
    try:
        INTEGRATIONS_STORE_PATH.parent.mkdir(parents=True, exist_ok=True)
        tmp_path = INTEGRATIONS_STORE_PATH.with_suffix(".tmp")
        tmp_path.write_text(json.dumps(store, indent=2), encoding="utf-8")
        os.replace(tmp_path, INTEGRATIONS_STORE_PATH)
    except OSError:
        pass


def _save_app_state_kv(store: dict[str, dict[str, Any]]) -> None:
    supabase = get_supabase_client()
    if not supabase:
        return
    try:
        supabase.table("app_state").upsert(
            {
                "key": "integrations_store",
                "value": store,
                "updated_at": datetime.now(timezone.utc).isoformat(),
            },
            on_conflict="key",
        ).execute()
    except Exception:
        pass


def _load_app_state_kv() -> dict[str, dict[str, Any]]:
    supabase = get_supabase_client()
    if not supabase:
        return {}
    try:
        res = supabase.table("app_state").select("value").eq("key", "integrations_store").limit(1).execute()
        rows = res.data or []
        if rows and isinstance(rows[0].get("value"), dict):
            return {str(k): v for k, v in rows[0]["value"].items() if isinstance(v, dict)}
    except Exception:
        pass
    return {}


def save_integration_state(row: dict[str, Any]) -> None:
    """Atomically save a connected/disconnected app row to JSON and Supabase."""
    provider = str(row["provider"])
    store = read_local_integrations_store()
    if not store:
        store = _load_app_state_kv()
    prev = store.get(provider) or {}
    merged = {**prev, **row}
    store[provider] = merged
    write_local_integrations_store(store)
    _save_app_state_kv(store)

    supabase = get_supabase_client()
    if not supabase:
        return
    db_payload = {k: v for k, v in merged.items() if k in _SUPABASE_CORE_FIELDS}
    try:
        supabase.table("app_integrations").upsert(db_payload, on_conflict="provider").execute()
    except Exception as exc:
        if not is_missing_relation_or_column(exc):
            pass


def delete_integration_state(provider: str) -> None:
    """Remove an integration row from JSON store, app_state, and app_integrations."""
    key = str(provider).strip()
    store = read_local_integrations_store() or _load_app_state_kv()
    if key in store:
        store.pop(key, None)
        write_local_integrations_store(store)
        _save_app_state_kv(store)

    supabase = get_supabase_client()
    if not supabase:
        return
    try:
        supabase.table("app_integrations").delete().eq("provider", key).execute()
    except Exception:
        pass


def load_all_integration_states() -> dict[str, dict[str, Any]]:
    """Load persisted app states from Supabase (app_state + app_integrations) and JSON."""
    local = read_local_integrations_store()
    kv_remote = _load_app_state_kv()
    if kv_remote:
        local = {**kv_remote, **local}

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
            if local:
                write_local_integrations_store(local)
            return local
        merged: dict[str, dict[str, Any]] = {**local}
        for prov, db_row in db_rows.items():
            loc_row = local.get(prov) or {}
            extended = {
                k: v
                for k, v in loc_row.items()
                if k not in _SUPABASE_CORE_FIELDS
            }
            if db_row.get("connected") or not loc_row.get("connected"):
                merged[prov] = {**extended, **db_row}
            else:
                loc_ts = str(loc_row.get("updated_at") or "")
                db_ts = str(db_row.get("updated_at") or "")
                chosen = db_row if db_ts >= loc_ts else loc_row
                merged[prov] = {**extended, **chosen}
        write_local_integrations_store(merged)
        return merged
    except Exception as exc:
        if is_missing_relation_or_column(exc):
            return local
        return local


def load_integration_state(provider: str) -> dict[str, Any]:
    """Load persisted state for a single provider cleanly."""
    return load_all_integration_states().get(provider) or {}
