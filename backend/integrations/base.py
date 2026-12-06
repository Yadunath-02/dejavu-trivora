"""Abstract connector contracts and normalized external source record models."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Optional


@dataclass(frozen=True)
class ProviderCapabilities:
    """Metadata describing an external integration provider's supported features."""

    provider: str
    display_name: str
    category: str
    auth_type: str  # "oauth2", "token_or_oauth", "policy_gated_oauth"
    supports_incremental_sync: bool = True
    supports_webhooks: bool = False
    supports_scope_preview: bool = False
    supports_selective_sync: bool = True
    required_env_vars: tuple[str, ...] = ()
    recommended_scopes: tuple[str, ...] = ()
    default_sync_interval_minutes: int = 60
    policy_notes: str = ""


@dataclass
class NormalizedSourceRecord:
    """Provider-agnostic organizational record ready for normalization & ingestion."""

    external_id: str
    provider: str
    source_type: str
    title: str
    content: str
    author: Optional[str] = None
    participants: list[str] = field(default_factory=list)
    thread_id: Optional[str] = None
    project_hint: Optional[str] = None
    source_url: Optional[str] = None
    source_timestamp: Optional[datetime] = None
    raw_metadata: dict[str, Any] = field(default_factory=dict)
    visibility: str = "workspace"
    relevance_score: float = 1.0
    skip_reason: Optional[str] = None


@dataclass
class SyncFetchResult:
    """Output returned by a single bounded connector incremental sync run."""

    records: list[NormalizedSourceRecord] = field(default_factory=list)
    deleted_external_ids: list[str] = field(default_factory=list)
    skipped_items: list[dict[str, Any]] = field(default_factory=list)
    scanned_count: int = 0
    cursor_type: Optional[str] = None
    cursor_value: Optional[str] = None
    next_page_token: Optional[str] = None
    metadata_updates: dict[str, Any] = field(default_factory=dict)


@dataclass
class ConnectorStatusReport:
    """Honest runtime & policy readiness report for a connector."""

    provider: str
    display_name: str
    status: str  # connected | disconnected | setup_required | policy_restricted | consent_required | token_expired | error | not_yet_available
    configured: bool
    policy_ok: bool
    account_label: Optional[str] = None
    missing_requirements: list[str] = field(default_factory=list)
    setup_instructions: str = ""
    last_synced_at: Optional[str] = None
    sync_config: dict[str, Any] = field(default_factory=dict)
    last_error: Optional[str] = None
    granted_scopes: list[str] = field(default_factory=list)
    capabilities: Optional[ProviderCapabilities] = None


class ConnectorError(RuntimeError):
    """Structured integration error with optional HTTP/policy status hint."""

    def __init__(self, message: str, status_code: int = 400, code: str = "connector_error") -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code


class BaseConnector(ABC):
    """Base contract implemented by every DejaVu external platform connector."""

    @abstractmethod
    def capabilities(self) -> ProviderCapabilities:
        """Return static capability and requirement metadata for this provider."""

    @abstractmethod
    def evaluate_readiness(self, stored_integration: Optional[dict[str, Any]] = None) -> ConnectorStatusReport:
        """Return an honest, live assessment of credentials, policy status, and connection state."""

    def build_authorization_url(
        self,
        *,
        state: str,
        code_challenge: Optional[str] = None,
        extra_scopes: Optional[list[str]] = None,
    ) -> str:
        """Build an OAuth 2.0 authorization URL when supported by the provider."""
        raise ConnectorError(
            f"OAuth authorization is not supported or not configured for {self.capabilities().display_name}.",
            status_code=501,
            code="oauth_not_supported",
        )

    def exchange_code(self, *, code: str, code_verifier: Optional[str] = None) -> dict[str, Any]:
        """Exchange an OAuth authorization code for credentials & account identity."""
        raise ConnectorError(
            f"OAuth token exchange is not supported for {self.capabilities().display_name}.",
            status_code=501,
            code="oauth_not_supported",
        )

    def refresh_credentials(self, *, refresh_token: str) -> dict[str, Any]:
        """Refresh an expired OAuth access token using a decrypted refresh token."""
        raise ConnectorError(
            f"Token refresh is not supported for {self.capabilities().display_name}.",
            status_code=501,
            code="refresh_not_supported",
        )

    def revoke_credentials(self, *, token: str) -> bool:
        """Revoke provider OAuth tokens when disconnecting cleanly."""
        return False

    def preview_scope(
        self,
        *,
        access_token: str,
        sync_config: dict[str, Any],
    ) -> dict[str, Any]:
        """Preview items matching selected filters before ingesting anything."""
        raise ConnectorError(
            f"Scope preview is not supported for {self.capabilities().display_name}.",
            status_code=501,
            code="preview_not_supported",
        )

    @abstractmethod
    def fetch_incremental(
        self,
        *,
        access_token: Optional[str],
        sync_state: Optional[dict[str, Any]],
        sync_config: dict[str, Any],
        limit: int = 25,
    ) -> SyncFetchResult:
        """Fetch and normalize new/updated records since the last committed checkpoint."""
