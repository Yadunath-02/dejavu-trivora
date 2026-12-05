"""Application configuration loaded safely from environment variables."""

from functools import lru_cache
import os
from pathlib import Path
import re

from dotenv import load_dotenv

# Always load .env from the repository root if present
_ROOT_ENV = Path(__file__).resolve().parent.parent / ".env"
load_dotenv(dotenv_path=_ROOT_ENV, override=True)


def _clean_supabase_url(raw_url: str) -> str:
    """Trim whitespace and strip trailing /rest/v1/ or trailing slashes from SUPABASE_URL."""
    url = (raw_url or "").strip()
    url = re.sub(r"/rest/v1/?$", "", url, flags=re.IGNORECASE)
    return url.rstrip("/")


def _is_real_secret(value: str, placeholder_prefixes: tuple[str, ...]) -> bool:
    """Return True when an env value is non-empty and not a template placeholder."""
    cleaned = (value or "").strip()
    if not cleaned:
        return False
    return not any(cleaned.lower().startswith(prefix.lower()) for prefix in placeholder_prefixes)


class Settings:
    """Centralized runtime settings for DejaVu backend services."""

    def __init__(self) -> None:
        # Refresh from .env if it exists on disk so updated keys are picked up cleanly
        if _ROOT_ENV.exists():
            load_dotenv(dotenv_path=_ROOT_ENV, override=True)

        self.GEMINI_API_KEY: str = os.getenv("GEMINI_API_KEY", "").strip()
        self.GEMINI_MODEL: str = (
            os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite").strip() or "gemini-3.5-flash-lite"
        )
        self.GEMINI_EMBED_MODEL: str = (
            os.getenv("GEMINI_EMBED_MODEL", "gemini-embedding-2").strip() or "gemini-embedding-2"
        )
        self.GEMINI_USE_VERTEXAI: bool = (
            os.getenv("GEMINI_USE_VERTEXAI", "").strip().lower() in {"1", "true", "yes"}
        )
        self.EMBEDDING_DIMENSIONS: int = 768

        self.SUPABASE_URL: str = _clean_supabase_url(os.getenv("SUPABASE_URL", ""))
        self.SUPABASE_KEY: str = os.getenv("SUPABASE_KEY", "").strip()
        self.BACKEND_URL: str = os.getenv("BACKEND_URL", "http://127.0.0.1:8000").strip().rstrip("/")

    @property
    def gemini_configured(self) -> bool:
        """Whether a valid Gemini API key (e.g. AQ.* or AIza*) is configured."""
        key = self.GEMINI_API_KEY
        if key.startswith(("AQ.", "AIza")):
            return len(key) > 10
        return _is_real_secret(key, ("your_", "<"))

    @property
    def supabase_configured(self) -> bool:
        """Whether valid Supabase URL and key (e.g. sb_secret_* or eyJ*) are configured."""
        url_ok = _is_real_secret(self.SUPABASE_URL, ("https://your-", "your_", "<"))
        if self.SUPABASE_KEY.startswith(("sb_secret_", "sb_publishable_", "eyJ")):
            key_ok = len(self.SUPABASE_KEY) > 12
        else:
            key_ok = _is_real_secret(self.SUPABASE_KEY, ("your_", "<"))
        return url_ok and key_ok


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return a cached Settings instance."""
    return Settings()
