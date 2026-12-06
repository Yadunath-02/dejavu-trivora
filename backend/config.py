"""Application configuration loaded safely from environment variables."""

from functools import lru_cache
import os
from pathlib import Path
import re

from dotenv import load_dotenv

# Always load .env from the repository root if present (local dev only)
_ROOT_ENV = Path(__file__).resolve().parent.parent / ".env"
if not os.environ.get("VERCEL"):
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
        # Refresh from .env in local dev so updated keys are picked up cleanly
        if not os.environ.get("VERCEL") and _ROOT_ENV.exists():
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
        self.IS_VERCEL: bool = bool(os.environ.get("VERCEL"))
        explicit_app_url = (os.getenv("APP_URL") or "").strip().rstrip("/")
        if explicit_app_url:
            self.APP_URL: str = explicit_app_url
        elif self.IS_VERCEL:
            vercel_host = (
                (os.getenv("VERCEL_PROJECT_PRODUCTION_URL") or "").strip()
                or (os.getenv("VERCEL_URL") or "").strip()
            )
            vercel_host = re.sub(r"^https?://", "", vercel_host, flags=re.IGNORECASE).rstrip("/")
            self.APP_URL = f"https://{vercel_host}" if vercel_host else "http://localhost:3000"
        else:
            self.APP_URL = (os.getenv("FRONTEND_URL") or "").strip().rstrip("/") or "http://localhost:3000"

        if self.IS_VERCEL:
            self.FRONTEND_URL: str = (os.getenv("FRONTEND_URL") or "").strip().rstrip("/") or self.APP_URL
            self.BACKEND_URL: str = (os.getenv("BACKEND_URL") or "").strip().rstrip("/") or f"{self.APP_URL}/svc/api"
        else:
            self.FRONTEND_URL = (os.getenv("FRONTEND_URL") or "").strip().rstrip("/") or self.APP_URL
            self.BACKEND_URL = (os.getenv("BACKEND_URL") or "").strip().rstrip("/") or "http://127.0.0.1:8000"
        self.ENV: str = (os.getenv("DEJAVU_ENV", os.getenv("ENV", "development")) or "development").strip().lower()

        raw_origins = os.getenv("ALLOWED_ORIGINS", "")
        parsed_origins = [o.strip().rstrip("/") for o in raw_origins.split(",") if o.strip()]
        default_origins = [
            self.APP_URL,
            self.FRONTEND_URL,
            "http://localhost:3000",
            "http://127.0.0.1:3000",
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:8501",
        ]
        self.ALLOWED_ORIGINS: list[str] = list(dict.fromkeys(o for o in (parsed_origins or default_origins) if o))

        # Security, encryption & workspace authentication
        self.INTEGRATION_TOKEN_ENCRYPTION_KEY: str = os.getenv("INTEGRATION_TOKEN_ENCRYPTION_KEY", "").strip()
        self.AUTH_SESSION_SECRET: str = os.getenv("AUTH_SESSION_SECRET", "").strip()
        self.WORKSPACE_PASSCODE: str = os.getenv("WORKSPACE_PASSCODE", "").strip()
        self.SYNC_ENDPOINT_SECRET: str = os.getenv("SYNC_ENDPOINT_SECRET", "").strip()
        self.REQUIRE_WORKSPACE_AUTH: bool = (
            os.getenv("REQUIRE_WORKSPACE_AUTH", "").strip().lower() in {"1", "true", "yes"}
        )

        # Google OAuth 2.0 & Workspace APIs (Gmail, Drive, Meet, Calendar)
        self.GOOGLE_OAUTH_CLIENT_ID: str = os.getenv("GOOGLE_OAUTH_CLIENT_ID", "").strip()
        self.GOOGLE_OAUTH_CLIENT_SECRET: str = os.getenv("GOOGLE_OAUTH_CLIENT_SECRET", "").strip()
        self.GOOGLE_OAUTH_REDIRECT_URI: str = (
            (os.getenv("GOOGLE_REDIRECT_URI") or os.getenv("GOOGLE_OAUTH_REDIRECT_URI") or "").strip()
            or f"{self.BACKEND_URL}/integrations/gmail/callback"
        )
        self.GOOGLE_PUBSUB_VERIFICATION_TOKEN: str = os.getenv("GOOGLE_PUBSUB_VERIFICATION_TOKEN", "").strip()
        self.GMAIL_POLICY_MODE: str = (os.getenv("GMAIL_POLICY_MODE", "user_consent_required") or "user_consent_required").strip().lower()

        # GitHub read-only integration
        self.GITHUB_CLIENT_ID: str = (
            os.getenv("GITHUB_OAUTH_CLIENT_ID", "") or os.getenv("GITHUB_CLIENT_ID", "")
        ).strip()
        self.GITHUB_CLIENT_SECRET: str = (
            os.getenv("GITHUB_OAUTH_CLIENT_SECRET", "") or os.getenv("GITHUB_CLIENT_SECRET", "")
        ).strip()
        self.GITHUB_REDIRECT_URI: str = (
            (os.getenv("GITHUB_REDIRECT_URI") or "").strip() or f"{self.BACKEND_URL}/integrations/github/callback"
        )
        self.GITHUB_WEBHOOK_SECRET: str = os.getenv("GITHUB_WEBHOOK_SECRET", "").strip()
        self.GITHUB_TOKEN: str = os.getenv("GITHUB_TOKEN", "").strip()

        # Slack integration (policy-gated for persistent retention compliance)
        self.SLACK_CLIENT_ID: str = os.getenv("SLACK_CLIENT_ID", "").strip()
        self.SLACK_CLIENT_SECRET: str = os.getenv("SLACK_CLIENT_SECRET", "").strip()
        self.SLACK_REDIRECT_URI: str = (
            os.getenv("SLACK_REDIRECT_URI", f"{self.BACKEND_URL}/integrations/slack/callback").strip()
        )
        self.SLACK_SIGNING_SECRET: str = os.getenv("SLACK_SIGNING_SECRET", "").strip()
        self.SLACK_ALLOW_PERSISTENT_STORAGE: bool = (
            os.getenv("SLACK_ALLOW_PERSISTENT_STORAGE", "").strip().lower() in {"1", "true", "yes"}
        )

        # Microsoft Teams / Graph integration
        self.MICROSOFT_CLIENT_ID: str = os.getenv("MICROSOFT_CLIENT_ID", "").strip()
        self.MICROSOFT_CLIENT_SECRET: str = os.getenv("MICROSOFT_CLIENT_SECRET", "").strip()
        self.MICROSOFT_TENANT_ID: str = os.getenv("MICROSOFT_TENANT_ID", "").strip()
        self.MICROSOFT_REDIRECT_URI: str = (
            os.getenv("MICROSOFT_REDIRECT_URI", f"{self.BACKEND_URL}/integrations/microsoft_teams/callback").strip()
        )

    @property
    def is_production(self) -> bool:
        return self.ENV in {"prod", "production"}

    @property
    def token_encryption_configured(self) -> bool:
        key = self.INTEGRATION_TOKEN_ENCRYPTION_KEY
        return _is_real_secret(key, ("your_", "<")) and len(key) >= 32

    @property
    def google_oauth_configured(self) -> bool:
        return (
            _is_real_secret(self.GOOGLE_OAUTH_CLIENT_ID, ("your_", "<"))
            and _is_real_secret(self.GOOGLE_OAUTH_CLIENT_SECRET, ("your_", "<"))
            and bool(self.GOOGLE_OAUTH_REDIRECT_URI)
        )

    @property
    def github_oauth_configured(self) -> bool:
        return _is_real_secret(self.GITHUB_CLIENT_ID, ("your_", "<")) and _is_real_secret(
            self.GITHUB_CLIENT_SECRET, ("your_", "<")
        )

    @property
    def github_pat_configured(self) -> bool:
        return _is_real_secret(self.GITHUB_TOKEN, ("your_", "<"))

    @property
    def slack_oauth_configured(self) -> bool:
        return _is_real_secret(self.SLACK_CLIENT_ID, ("your_", "<")) and _is_real_secret(
            self.SLACK_CLIENT_SECRET, ("your_", "<")
        )

    @property
    def microsoft_oauth_configured(self) -> bool:
        return (
            _is_real_secret(self.MICROSOFT_CLIENT_ID, ("your_", "<"))
            and _is_real_secret(self.MICROSOFT_CLIENT_SECRET, ("your_", "<"))
            and _is_real_secret(self.MICROSOFT_TENANT_ID, ("your_", "<"))
        )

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
