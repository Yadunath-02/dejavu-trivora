"""Deterministic content normalization, boilerplate stripping, hashing, and HTTP retry helpers."""

from __future__ import annotations

from html.parser import HTMLParser
import hashlib
import re
import time
from typing import Any, Callable, Optional

import httpx


class _HTMLTextExtractor(HTMLParser):
    """Lightweight dependency-free HTML-to-text converter skipping script/style tags."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self._skip_depth = 0
        self._parts: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, Optional[str]]]) -> None:
        tag_l = tag.lower()
        if tag_l in {"script", "style", "head", "noscript"}:
            self._skip_depth += 1
        elif tag_l in {"p", "br", "div", "li", "tr", "h1", "h2", "h3", "h4"} and self._skip_depth == 0:
            self._parts.append("\n")

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() in {"script", "style", "head", "noscript"} and self._skip_depth > 0:
            self._skip_depth -= 1

    def handle_data(self, data: str) -> None:
        if self._skip_depth == 0 and data:
            self._parts.append(data)

    def get_text(self) -> str:
        return "".join(self._parts)


def html_to_clean_text(html_body: str) -> str:
    """Strip HTML tags safely without executing markup or external loads."""
    if not html_body:
        return ""
    parser = _HTMLTextExtractor()
    parser.feed(html_body)
    parser.close()
    return normalize_whitespace(parser.get_text())


def normalize_whitespace(text: str) -> str:
    """Normalize line endings and collapse excessive blank lines safely."""
    if not text:
        return ""
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    lines = [re.sub(r"[ \t]+", " ", line).strip() for line in text.split("\n")]
    collapsed: list[str] = []
    blank_streak = 0
    for line in lines:
        if not line:
            blank_streak += 1
            if blank_streak <= 1:
                collapsed.append("")
        else:
            blank_streak = 0
            collapsed.append(line)
    return "\n".join(collapsed).strip()


def strip_email_boilerplate(text: str) -> str:
    """Remove standard email signatures, confidentiality footers, and deep quote blocks."""
    if not text:
        return ""
    lines = normalize_whitespace(text).split("\n")
    cleaned: list[str] = []
    for line in lines:
        stripped = line.strip()
        if stripped == "--":
            break
        if re.match(r"^On .+ wrote:$", stripped):
            break
        if stripped.startswith(("-----Original Message-----", "________________________________", "Sent from my iPhone", "Sent from my Android")):
            break
        if stripped.startswith(">"):
            continue
        cleaned.append(line)
    return normalize_whitespace("\n".join(cleaned))


def compute_content_hash(content: str, title: str = "", extra: str = "") -> str:
    """Return a deterministic SHA-256 content hash for deduplication."""
    payload = f"{title.strip()}\n---\n{normalize_whitespace(content)}\n---\n{extra.strip()}"
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def infer_project_from_text(title: str, content: str, fallback: str = "General") -> str:
    """Infer an organizational project tag cleanly when provider metadata doesn't specify one."""
    combined = f"{title} {content[:600]}".lower()
    heuristics = (
        ("Payments", ("payment", "checkout", "stripe", "razorpay", "gateway", "settlement", "retry")),
        ("Auth", ("oauth", "jwt", "session", "sso", "rbac", "auth", "token", "login")),
        ("Infrastructure", ("postgres", "pgbouncer", "redis", "kubernetes", "render", "latency", "connection pool", "cpu")),
        ("Search & AI", ("embedding", "gemini", "vector", "pgvector", "rag", "llm")),
        ("Security", ("encryption", "kms", "secret", "vulnerability", "incident", "compliance")),
    )
    for project_name, keywords in heuristics:
        if any(kw in combined for kw in keywords):
            return project_name
    return fallback


def http_request_with_retry(
    func: Callable[[], httpx.Response],
    *,
    max_attempts: int = 3,
    base_delay_seconds: float = 0.8,
) -> httpx.Response:
    """Execute an external HTTP call with bounded Retry-After and transient backoff."""
    last_response: Optional[httpx.Response] = None
    last_exc: Optional[Exception] = None
    for attempt in range(max_attempts):
        try:
            resp = func()
            last_response = resp
            if resp.status_code not in {429, 500, 502, 503, 504}:
                return resp
            if attempt == max_attempts - 1:
                return resp
            retry_after = resp.headers.get("Retry-After")
            if retry_after and retry_after.isdigit():
                delay = min(float(retry_after), 5.0)
            else:
                delay = base_delay_seconds * (2 ** attempt)
            time.sleep(delay)
        except httpx.RequestError as exc:
            last_exc = exc
            if attempt == max_attempts - 1:
                raise
            time.sleep(base_delay_seconds * (2 ** attempt))
    if last_response is not None:
        return last_response
    assert last_exc is not None
    raise last_exc
