"""Application configuration loaded safely from environment variables."""

from functools import lru_cache
import os
from pathlib import Path

from dotenv import load_dotenv

# Load .env from the repository root if present (never fail if missing)
_ROOT_ENV = Path(__file__).resolve().parent.parent / ".env"
load_dotenv(dotenv_path=_ROOT_ENV, override=False)


def _is_real_secret(value: str, placeholder_prefixes: tuple[str, ...]) -> bool:
    """Return True when an env value is non-empty and not a template placeholder."""
    cleaned = value.strip()
    if not cleaned:
        return False
    return not any(cleaned.startswith(prefix) for prefix in placeholder_prefixes)


class Settings:
    """Centralized runtime settings for DejaVu backend services."""

    def __init__(self) -> None:
        self.GEMINI_API_KEY: str = os.getenv("GEMINI_API_KEY", "").strip()
        self.GEMINI_MODEL: str = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite").strip() or "gemini-3.5-flash-lite"
        self.GEMINI_EMBED_MODEL: str = (
            os.getenv("GEMINI_EMBED_MODEL", "gemini-embedding-2").strip() or "gemini-embedding-2"
        )
        self.EMBEDDING_DIMENSIONS: int = 768

        self.SUPABASE_URL: str = os.getenv("SUPABASE_URL", "").strip()
        self.SUPABASE_KEY: str = os.getenv("SUPABASE_KEY", "").strip()
        self.BACKEND_URL: str = os.getenv("BACKEND_URL", "http://127.0.0.1:8000").strip()

    @property
    def gemini_configured(self) -> bool:
        """Whether a non-placeholder Gemini API key is configured."""
        return _is_real_secret(self.GEMINI_API_KEY, ("your_", "<"))

    @property
    def supabase_configured(self) -> bool:
        """Whether non-placeholder Supabase URL and key are configured."""
        url_ok = _is_real_secret(self.SUPABASE_URL, ("https://your-", "your_", "<"))
        key_ok = _is_real_secret(self.SUPABASE_KEY, ("your_", "<"))
        return url_ok and key_ok


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return a cached Settings instance."""
    return Settings()
