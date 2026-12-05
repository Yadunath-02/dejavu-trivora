"""Central connector registry mapping provider IDs to BaseConnector implementations."""

from __future__ import annotations

from backend.integrations.base import BaseConnector, ConnectorError
from backend.integrations.github import GitHubConnector
from backend.integrations.google.calendar import GoogleCalendarConnector
from backend.integrations.google.drive import GoogleDriveConnector
from backend.integrations.google.gmail import GmailConnector
from backend.integrations.google.meet import GoogleMeetConnector
from backend.integrations.microsoft_teams import MicrosoftTeamsConnector
from backend.integrations.slack import SlackConnector

_CONNECTORS: dict[str, BaseConnector] = {
    "gmail": GmailConnector(),
    "google_drive": GoogleDriveConnector(),
    "google_meet": GoogleMeetConnector(),
    "google_calendar": GoogleCalendarConnector(),
    "github": GitHubConnector(),
    "slack": SlackConnector(),
    "microsoft_teams": MicrosoftTeamsConnector(),
}


def list_connectors() -> list[BaseConnector]:
    """Return connectors ordered by product priority (Gmail first)."""
    return list(_CONNECTORS.values())


def get_connector(provider: str) -> BaseConnector:
    """Resolve a provider key to its connector implementation or raise 404."""
    key = (provider or "").strip().lower()
    connector = _CONNECTORS.get(key)
    if not connector:
        raise ConnectorError(f"Unknown integration provider: '{provider}'.", status_code=404, code="unknown_provider")
    return connector
