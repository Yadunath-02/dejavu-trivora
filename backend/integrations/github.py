"""GitHub read-only connector: Issues, Pull Requests, Reviews, ADRs & HMAC webhook verification."""

from __future__ import annotations

from datetime import datetime
import hashlib
import hmac
from typing import Any, Optional
from urllib.parse import urlencode

import httpx

from backend.config import get_settings
from backend.integrations.base import (
    BaseConnector,
    ConnectorError,
    ConnectorStatusReport,
    NormalizedSourceRecord,
    ProviderCapabilities,
    SyncFetchResult,
)
from backend.services.normalization_service import (
    http_request_with_retry,
    infer_project_from_text,
    normalize_whitespace,
)

GITHUB_AUTH_URL = "https://github.com/login/oauth/authorize"
GITHUB_TOKEN_URL = "https://github.com/login/oauth/access_token"
GITHUB_API_BASE = "https://api.github.com"


def verify_github_webhook_signature(raw_body: bytes, signature_header: Optional[str], secret: str) -> bool:
    """Verify `X-Hub-Signature-256` with constant-time HMAC comparison."""
    if not secret or not signature_header or not signature_header.startswith("sha256="):
        return False
    expected = "sha256=" + hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature_header.strip())


def _parse_iso(raw: Optional[str]) -> Optional[datetime]:
    if not raw:
        return None
    try:
        return datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except Exception:
        return None


class GitHubConnector(BaseConnector):
    """Read-only GitHub engineering memory connector (Issues, PRs, ADR docs)."""

    def capabilities(self) -> ProviderCapabilities:
        return ProviderCapabilities(
            provider="github",
            display_name="GitHub",
            category="Engineering & Decisions",
            auth_type="token_or_oauth",
            supports_incremental_sync=True,
            supports_webhooks=True,
            supports_scope_preview=True,
            supports_selective_sync=True,
            required_env_vars=(
                "GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET (or GITHUB_TOKEN)",
                "INTEGRATION_TOKEN_ENCRYPTION_KEY",
            ),
            recommended_scopes=("read:user", "repo"),
            default_sync_interval_minutes=45,
            policy_notes="Strictly read-only ingestion of selected repository issues, PR discussions, and ADR docs.",
        )

    def evaluate_readiness(self, stored_integration: Optional[dict[str, Any]] = None) -> ConnectorStatusReport:
        caps = self.capabilities()
        settings = get_settings()
        missing: list[str] = []
        if not settings.github_oauth_configured and not settings.github_pat_configured:
            missing.append("GITHUB_CLIENT_ID + GITHUB_CLIENT_SECRET (or GITHUB_TOKEN)")
        if not settings.token_encryption_configured and settings.github_oauth_configured:
            missing.append("INTEGRATION_TOKEN_ENCRYPTION_KEY")

        db_status = (stored_integration or {}).get("status") or "disconnected"
        last_error = (stored_integration or {}).get("last_error")

        if missing:
            status = "setup_required"
            instructions = "Configure `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` (or read-only `GITHUB_TOKEN`) and encryption key."
        elif db_status == "connected":
            status = "connected"
            instructions = "Connected; syncs selected repo issues, PRs, and ADR markdown files."
        elif db_status in {"token_expired", "error"}:
            status = db_status
            instructions = last_error or "Reconnect GitHub."
        else:
            status = "disconnected"
            instructions = "Connect GitHub OAuth or save repository scope (`owner/repo`) to begin syncing."

        return ConnectorStatusReport(
            provider=caps.provider,
            display_name=caps.display_name,
            status=status,
            configured=not missing,
            policy_ok=True,
            account_label=(stored_integration or {}).get("account_label"),
            missing_requirements=missing,
            setup_instructions=instructions,
            last_synced_at=(stored_integration or {}).get("last_synced_at"),
            sync_config=dict((stored_integration or {}).get("sync_config") or {}),
            last_error=last_error,
            granted_scopes=list((stored_integration or {}).get("granted_scopes") or []),
            capabilities=caps,
        )

    def build_authorization_url(
        self, *, state: str, code_challenge: Optional[str] = None, extra_scopes: Optional[list[str]] = None
    ) -> str:
        settings = get_settings()
        if not settings.github_oauth_configured:
            raise ConnectorError("GitHub OAuth client credentials are not configured.", status_code=400)
        params = {
            "client_id": settings.GITHUB_CLIENT_ID,
            "redirect_uri": settings.GITHUB_REDIRECT_URI,
            "scope": " ".join(extra_scopes or ["read:user", "repo"]),
            "state": state,
        }
        return f"{GITHUB_AUTH_URL}?{urlencode(params)}"

    def exchange_code(self, *, code: str, code_verifier: Optional[str] = None) -> dict[str, Any]:
        settings = get_settings()
        redirect_uri = settings.GITHUB_REDIRECT_URI or f"{settings.BACKEND_URL}/integrations/github/callback"
        resp = http_request_with_retry(
            lambda: httpx.post(
                GITHUB_TOKEN_URL,
                headers={"Accept": "application/json"},
                data={
                    "client_id": settings.GITHUB_CLIENT_ID,
                    "client_secret": settings.GITHUB_CLIENT_SECRET,
                    "code": code,
                    "redirect_uri": redirect_uri,
                },
                timeout=12.0,
            )
        )
        if resp.status_code != 200 or not resp.json().get("access_token"):
            raise ConnectorError("GitHub OAuth token exchange failed.", status_code=400)
        data = resp.json()
        token = data["access_token"]
        user_resp = httpx.get(
            f"{GITHUB_API_BASE}/user",
            headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"},
            timeout=8.0,
        )
        user = user_resp.json() if user_resp.status_code == 200 else {}
        return {
            "access_token": token,
            "refresh_token": None,
            "token_type": "Bearer",
            "expires_at": None,
            "scopes": [s.strip() for s in str(data.get("scope") or "").split(",") if s.strip()],
            "account_label": user.get("login"),
            "external_account_id": str(user.get("id") or ""),
        }

    def fetch_incremental(
        self,
        *,
        access_token: Optional[str],
        sync_state: Optional[dict[str, Any]],
        sync_config: dict[str, Any],
        limit: int = 25,
    ) -> SyncFetchResult:
        token = access_token or get_settings().GITHUB_TOKEN
        if not token:
            raise ConnectorError("GitHub access token is missing.", status_code=401, code="token_missing")

        repo = str(sync_config.get("repo") or "").strip()
        if "/" not in repo:
            raise ConnectorError("Configure `repo` (`owner/name`) in GitHub sync settings first.", status_code=400)

        headers = {"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"}
        since = (sync_state or {}).get("cursor_value") if (sync_state or {}).get("cursor_type") == "github_updated_at" else None
        bounded_limit = min(max(int(sync_config.get("limit") or limit), 1), 30)

        params: dict[str, Any] = {"state": "all", "sort": "updated", "direction": "desc", "per_page": bounded_limit}
        if since:
            params["since"] = since

        resp = http_request_with_retry(
            lambda: httpx.get(f"{GITHUB_API_BASE}/repos/{repo}/issues", headers=headers, params=params, timeout=15.0)
        )
        if resp.status_code == 401:
            raise ConnectorError("GitHub token expired or unauthorized.", status_code=401, code="token_expired")
        if resp.status_code != 200:
            raise ConnectorError(f"GitHub issues fetch failed ({resp.status_code}).", status_code=400)

        items = resp.json() if isinstance(resp.json(), list) else []
        records: list[NormalizedSourceRecord] = []
        skipped: list[dict[str, Any]] = []
        latest_updated = since

        for item in items:
            number = item.get("number")
            updated_at = str(item.get("updated_at") or "")
            if updated_at and (not latest_updated or updated_at > latest_updated):
                latest_updated = updated_at
            is_pr = "pull_request" in item
            title = normalize_whitespace(str(item.get("title") or ""))
            body = normalize_whitespace(str(item.get("body") or ""))
            author = str((item.get("user") or {}).get("login") or "")
            labels = [str(lbl.get("name") or "") for lbl in (item.get("labels") or [])]

            if len(body) < 25:
                skipped.append({"external_id": f"gh:{repo}#{number}", "title": title, "reason": "minimal_description"})
                continue

            kind_label = "Pull Request" if is_pr else "Issue"
            full_text = (
                f"GitHub {kind_label} {repo}#{number}: {title}\n"
                f"State: {item.get('state')} | Author: {author} | Labels: {', '.join(labels) or 'none'}\n\n"
                f"{body}"
            )
            records.append(
                NormalizedSourceRecord(
                    external_id=f"gh:{repo}#{number}",
                    provider="github",
                    source_type="github_pr" if is_pr else "github_issue",
                    title=f"{repo}#{number}: {title}",
                    author=author,
                    participants=[author] if author else [],
                    project_hint=infer_project_from_text(title, body, fallback=repo.split("/")[-1]),
                    source_url=item.get("html_url"),
                    source_timestamp=_parse_iso(updated_at),
                    content=full_text,
                    raw_metadata={"repo": repo, "number": number, "is_pr": is_pr, "labels": labels},
                    visibility="workspace",
                )
            )

        return SyncFetchResult(
            records=records,
            skipped_items=skipped,
            scanned_count=len(items),
            cursor_type="github_updated_at" if latest_updated else None,
            cursor_value=latest_updated,
        )
