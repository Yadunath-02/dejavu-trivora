"""Document parsing, chunking, embedding, and MemoryCard extraction pipeline.

Owner: Ingestion Lead
"""

from typing import Optional

from backend.models import IngestResponse, MemoryCard


def chunk_text(text: str, chunk_size: int = 1000, overlap: int = 150) -> list[str]:
    """Split raw document text into overlapping character chunks."""
    cleaned = text.strip()
    if not cleaned:
        return []
    chunks: list[str] = []
    start = 0
    step = max(1, chunk_size - overlap)
    while start < len(cleaned):
        chunks.append(cleaned[start : start + chunk_size])
        start += step
    return chunks


def extract_memory_cards(chunk: str, project: Optional[str] = None) -> list[MemoryCard]:
    """Starter stub: extract structured MemoryCard records from a chunk via Gemini."""
    # TODO(Ingestion Lead): Call google-genai with settings.GEMINI_MODEL and structured output.
    _ = (chunk, project)
    return []


def ingest_document(
    title: str,
    content_bytes: bytes,
    source_type: str = "text",
    project: Optional[str] = None,
) -> IngestResponse:
    """Starter stub: store document, embed chunks (768-d), and extract memory cards."""
    # TODO(Ingestion Lead):
    # 1. Extract text (pypdf for PDFs, UTF-8 decode for md/txt).
    # 2. Insert row into `documents` via require_supabase_client().
    # 3. Chunk text, generate 768-d embeddings via `gemini-embedding-2` (output_dimensionality=768).
    # 4. Insert `chunks` and extracted `memory_cards`, then trigger `check_collisions(...)`.
    text_preview = content_bytes.decode("utf-8", errors="ignore")
    chunks = chunk_text(text_preview)
    return IngestResponse(
        title=title,
        chunks_created=len(chunks),
        cards_extracted=0,
        message=f"Starter stub: parsed {len(chunks)} chunk(s) for '{title}' ({source_type}, project={project}).",
    )
