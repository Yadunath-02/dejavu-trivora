"""Shared Google GenAI helpers for embeddings and structured JSON generation."""

from functools import lru_cache
import json
import re
from typing import Any

from google import genai
from google.genai import errors as genai_errors
from google.genai import types

from backend.config import get_settings

GENERATE_MODEL_FALLBACKS = [
    "gemini-3.5-flash-lite",
    "gemini-3.8-flash",
    "gemini-3.5-flash",
    "gemini-2.5-flash",
]
EMBED_MODEL_FALLBACKS = [
    "gemini-embedding-2",
    "gemini-embedding-001",
]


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


def _candidate_models(primary: str, fallbacks: list[str]) -> list[str]:
    """Build an ordered, deduplicated list starting with the configured primary model."""
    ordered: list[str] = []
    for name in [primary, *fallbacks]:
        cleaned = (name or "").strip()
        if cleaned and cleaned not in ordered:
            ordered.append(cleaned)
    return ordered


@lru_cache(maxsize=1)
def get_genai_client() -> genai.Client:
    """Initialize and cache the official google-genai client."""
    settings = get_settings()
    if not settings.gemini_configured:
        raise RuntimeError(
            "GEMINI_API_KEY is not configured. Set a valid key in .env or environment variables."
        )
    if settings.GEMINI_USE_VERTEXAI:
        return genai.Client(vertexai=True, api_key=settings.GEMINI_API_KEY)
    return genai.Client(api_key=settings.GEMINI_API_KEY)


def embed_text(text: str) -> list[float]:
    """Return a 768-dimensional embedding vector with automatic 404 model fallback."""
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
            response = client.models.embed_content(
                model=model_id,
                contents=cleaned,
                config=types.EmbedContentConfig(
                    output_dimensionality=settings.EMBEDDING_DIMENSIONS,
                ),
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
    """Call Gemini with JSON response MIME type, defensive parsing, and 404 model fallback."""
    settings = get_settings()
    client = get_genai_client()

    config_kwargs: dict[str, Any] = {
        "response_mime_type": "application/json",
        "temperature": temperature,
    }
    if system_instruction.strip():
        config_kwargs["system_instruction"] = system_instruction.strip()

    candidates = _candidate_models(settings.GEMINI_MODEL, GENERATE_MODEL_FALLBACKS)
    last_exc: Exception | None = None
    response = None

    for model_id in candidates:
        try:
            response = client.models.generate_content(
                model=model_id,
                contents=prompt,
                config=types.GenerateContentConfig(**config_kwargs),
            )
            break
        except (genai_errors.APIError, Exception) as exc:
            last_exc = exc
            if _is_not_found_error(exc):
                continue
            raise

    if response is None:
        raise RuntimeError(f"All generation models failed ({candidates}): {last_exc}")

    raw = getattr(response, "text", None) or ""
    parsed = parse_json_safely(raw, default=default)
    if isinstance(parsed, (dict, list)):
        return parsed
    return {} if default is None else default
