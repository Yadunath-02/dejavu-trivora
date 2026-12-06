"""Shared Google GenAI helpers for embeddings and structured JSON generation."""

from functools import lru_cache
import json
import os
import random
import re
import time
from typing import Any, Callable, TypeVar

from google import genai
from google.genai import errors as genai_errors
from google.genai import types

from backend.config import get_settings

T = TypeVar("T")

GENERATE_MODEL_FALLBACKS = [
    "gemini-3.5-flash-lite",
    "gemini-2.5-flash-lite",
    "gemini-2.5-flash",
]
EMBED_MODEL_FALLBACKS = [
    "gemini-embedding-2",
    "gemini-embedding-001",
]
TRANSIENT_STATUS_CODES = {429, 500, 502, 503, 504}


def _is_not_found_error(exc: Exception) -> bool:
    """Return True if an exception represents a 404 / NOT_FOUND model error."""
    code = getattr(exc, "code", None)
    status = str(getattr(exc, "status", "") or "").upper()
    msg = str(exc).upper()
    return (
        code == 404
        or "NOT_FOUND" in status
        or "404" in msg
        or "NOT_FOUND" in msg
        or "NOT FOUND" in msg
    )


def _is_transient_error(exc: Exception) -> bool:
    """Return True for rate-limit (429), 5xx, or transient network/timeout errors."""
    code = getattr(exc, "code", None)
    if code in TRANSIENT_STATUS_CODES:
        return True
    msg = str(exc).upper()
    return any(
        token in msg
        for token in (
            "429",
            "RESOURCE_EXHAUSTED",
            "RATE LIMIT",
            "503",
            "UNAVAILABLE",
            "TIMEOUT",
            "TIMED OUT",
            "CONNECTION",
            "TEMPORARILY",
        )
    )


def _candidate_models(primary: str, fallbacks: list[str]) -> list[str]:
    """Build an ordered, deduplicated list starting with the configured primary model."""
    ordered: list[str] = []
    for name in [primary, *fallbacks]:
        cleaned = (name or "").strip()
        if cleaned and cleaned not in ordered:
            ordered.append(cleaned)
    return ordered


def _run_with_retry(fn: Callable[[], T], max_retries: int = 2) -> T:
    """Execute a transient-prone SDK call with bounded jittered exponential backoff."""
    attempt = 0
    while True:
        try:
            return fn()
        except Exception as exc:
            if attempt >= max_retries or not _is_transient_error(exc):
                raise
            delay = (0.75 * (2**attempt)) + random.uniform(0.0, 0.35)
            time.sleep(delay)
            attempt += 1


def _get_api_keys() -> list[str]:
    """Return ordered, deduplicated Gemini API keys from GEMINI_API_KEYS / GEMINI_API_KEY."""
    settings = get_settings()
    raw = ",".join(
        p for p in [os.getenv("GEMINI_API_KEYS", ""), settings.GEMINI_API_KEY or ""] if p
    )
    keys: list[str] = []
    for part in raw.split(","):
        cleaned = part.strip()
        if cleaned and cleaned not in keys:
            keys.append(cleaned)
    return keys


@lru_cache(maxsize=8)
def _get_genai_client_for_key(api_key: str) -> genai.Client:
    """Initialize and cache a google-genai client for a specific API key."""
    settings = get_settings()
    if settings.GEMINI_USE_VERTEXAI:
        return genai.Client(vertexai=True, api_key=api_key)
    return genai.Client(api_key=api_key)


@lru_cache(maxsize=1)
def get_genai_client() -> genai.Client:
    """Initialize and cache the official google-genai client."""
    keys = _get_api_keys()
    if not keys:
        raise RuntimeError(
            "GEMINI_API_KEY is not configured. Set a valid key in .env or environment variables."
        )
    return _get_genai_client_for_key(keys[0])


def embed_text(text: str) -> list[float]:
    """Return a 768-dimensional embedding vector with automatic 404 fallback and bounded retries."""
    settings = get_settings()
    client = get_genai_client()
    cleaned = (text or "").strip()
    if not cleaned:
        raise ValueError("Cannot embed empty text.")

    candidates = _candidate_models(settings.GEMINI_EMBED_MODEL, EMBED_MODEL_FALLBACKS)
    last_exc: Exception | None = None
    response = None

    for model_id in candidates:
        try:
            response = _run_with_retry(
                lambda m=model_id: client.models.embed_content(
                    model=m,
                    contents=cleaned,
                    config=types.EmbedContentConfig(
                        output_dimensionality=settings.EMBEDDING_DIMENSIONS,
                    ),
                )
            )
            break
        except (genai_errors.APIError, Exception) as exc:
            last_exc = exc
            if _is_not_found_error(exc):
                continue
            raise

    if response is None:
        raise RuntimeError(f"All embedding models failed ({candidates}): {last_exc}")

    if not response.embeddings:
        raise RuntimeError("Gemini embed_content returned no embeddings.")

    values = [float(v) for v in response.embeddings[0].values]
    if len(values) != settings.EMBEDDING_DIMENSIONS:
        raise RuntimeError(
            f"Expected {settings.EMBEDDING_DIMENSIONS}-d embedding, got {len(values)}-d."
        )
    return values


def embed_texts_batch(texts: list[str], batch_size: int = 16) -> list[list[float]]:
    """Embed a list of strings into 768-d vectors using batch calls with single-call fallback."""
    if not texts:
        return []

    settings = get_settings()
    client = get_genai_client()
    candidates = _candidate_models(settings.GEMINI_EMBED_MODEL, EMBED_MODEL_FALLBACKS)
    results: list[list[float]] = []

    for i in range(0, len(texts), batch_size):
        batch = [(t or "").strip() for t in texts[i : i + batch_size]]
        if any(not t for t in batch):
            raise ValueError("Cannot embed empty text in batch.")

        content_items = [types.Content(parts=[types.Part(text=t)]) for t in batch]
        batch_vectors: list[list[float]] | None = None

        for model_id in candidates:
            try:
                response = _run_with_retry(
                    lambda m=model_id, items=content_items: client.models.embed_content(
                        model=m,
                        contents=items,
                        config=types.EmbedContentConfig(
                            output_dimensionality=settings.EMBEDDING_DIMENSIONS,
                        ),
                    )
                )
                embs = response.embeddings or []
                if len(embs) == len(batch):
                    parsed = [[float(v) for v in e.values] for e in embs]
                    if all(len(v) == settings.EMBEDDING_DIMENSIONS for v in parsed):
                        batch_vectors = parsed
                        break
            except (genai_errors.APIError, Exception) as exc:
                if _is_not_found_error(exc):
                    continue
                break

        if batch_vectors is None:
            batch_vectors = [embed_text(item) for item in batch]

        results.extend(batch_vectors)

    return results


def parse_json_safely(raw_text: str, default: Any = None) -> Any:
    """Parse JSON defensively, stripping markdown code fences and recovering embedded blocks."""
    fallback = {} if default is None else default
    text = (raw_text or "").strip()
    if not text:
        return fallback

    fence_match = re.match(r"^```(?:json)?\s*(.*?)\s*```$", text, flags=re.DOTALL | re.IGNORECASE)
    if fence_match:
        text = fence_match.group(1).strip()

    try:
        return json.loads(text)
    except json.JSONDecodeError:
        pass

    obj_start, obj_end = text.find("{"), text.rfind("}")
    arr_start, arr_end = text.find("["), text.rfind("]")

    candidates: list[str] = []
    if obj_start != -1 and obj_end > obj_start:
        candidates.append(text[obj_start : obj_end + 1])
    if arr_start != -1 and arr_end > arr_start:
        candidates.append(text[arr_start : arr_end + 1])

    for candidate in candidates:
        try:
            return json.loads(candidate)
        except json.JSONDecodeError:
            continue

    return fallback


def generate_json(
    prompt: str,
    system_instruction: str = "",
    default: Any = None,
    temperature: float = 0.1,
) -> dict | list:
    """Call Gemini with JSON response MIME type, key/model 429 fallback, and defensive parsing."""
    settings = get_settings()
    keys = _get_api_keys()
    if not keys:
        raise RuntimeError(
            "GEMINI_API_KEY is not configured. Set a valid key in .env or environment variables."
        )

    config_kwargs: dict[str, Any] = {
        "response_mime_type": "application/json",
        "temperature": temperature,
    }
    if system_instruction.strip():
        config_kwargs["system_instruction"] = system_instruction.strip()

    candidates = _candidate_models(settings.GEMINI_MODEL, GENERATE_MODEL_FALLBACKS)
    last_exc: Exception | None = None
    response = None

    for api_key in keys:
        client = _get_genai_client_for_key(api_key)
        for model_id in candidates:
            try:
                response = _run_with_retry(
                    lambda c=client, m=model_id: c.models.generate_content(
                        model=m,
                        contents=prompt,
                        config=types.GenerateContentConfig(**config_kwargs),
                    ),
                    max_retries=1,
                )
                break
            except (genai_errors.APIError, Exception) as exc:
                last_exc = exc
                if _is_not_found_error(exc) or _is_transient_error(exc):
                    continue
                raise
        if response is not None:
            break

    if response is None:
        raise RuntimeError(f"All generation models failed ({candidates}): {last_exc}")

    raw = getattr(response, "text", None) or ""
    parsed = parse_json_safely(raw, default=default)
    if isinstance(parsed, (dict, list)):
        return parsed
    return {} if default is None else default
