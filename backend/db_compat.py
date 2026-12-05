"""Database schema compatibility helpers so DejaVu stays reliable before & after migrations."""

from __future__ import annotations

from typing import Any


def is_missing_relation_or_column(exc: Exception) -> bool:
    """Detect PostgREST / PostgreSQL errors caused by un-applied migration 002."""
    msg = str(exc).lower()
    markers = (
        "does not exist",
        "could not find the table",
        "could not find the",
        "schema cache",
        "pgrst204",
        "pgrst205",
        "pgrst202",
        "42p01",
        "42703",
        "42883",
    )
    return any(marker in msg for marker in markers)


def safe_select_all(
    client: Any,
    table: str,
    filters: dict[str, Any] | None = None,
    order_desc_col: str | None = None,
    limit: int | None = None,
) -> tuple[list[dict[str, Any]], bool]:
    """Execute a select query, returning `(rows, schema_ready)` cleanly."""
    try:
        query = client.table(table).select("*")
        if filters:
            for key, value in filters.items():
                if value is None:
                    query = query.is_(key, "null")
                else:
                    query = query.eq(key, value)
        if order_desc_col:
            query = query.order(order_desc_col, desc=True)
        if limit is not None:
            query = query.limit(limit)
        resp = query.execute()
        return (resp.data or []), True
    except Exception as exc:
        if is_missing_relation_or_column(exc):
            return [], False
        raise
