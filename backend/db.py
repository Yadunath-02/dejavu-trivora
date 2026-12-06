"""Supabase client initialization helpers."""

from functools import lru_cache
from typing import Optional

from supabase import Client, create_client

from backend.config import get_settings


@lru_cache(maxsize=1)
def get_supabase_client() -> Optional[Client]:
    """Return a cached Supabase client, or None if credentials are not configured."""
    settings = get_settings()
    if not settings.supabase_configured:
        return None
    return create_client(settings.SUPABASE_URL, settings.SUPABASE_KEY)


def require_supabase_client() -> Client:
    """Return an initialized Supabase client or raise a clear configuration error."""
    client = get_supabase_client()
    if client is None:
        raise RuntimeError(
            "Supabase is not configured. Set SUPABASE_URL and SUPABASE_KEY in .env."
        )
    return client
