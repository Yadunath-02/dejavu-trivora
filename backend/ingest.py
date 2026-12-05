"""Document parsing, chunking, embedding, MemoryCard extraction, and collision detection."""

from datetime import date
import io
import re
from typing import Any, Optional

from pypdf import PdfReader

from backend.ai import embed_text, generate_json
from backend.db import require_supabase_client
from backend.models import CollisionSummary, IngestResponse

VALID_CARD_TYPES = {"decision", "incident", "lesson", "architecture", "policy"}
VALID_STATUSES = {"active", "resolved"}
VALID_RELATIONS = {"contradicts", "supersedes", "relates_to", "none"}
COLLISION_SIMILARITY_THRESHOLD = 0.72


def extract_pages_from_pdf(content_bytes: bytes) -> list[tuple[int, str]]:
    """Extract text page-by-page from PDF bytes, preserving 1-indexed page numbers."""
    reader = PdfReader(io.BytesIO(content_bytes))
    pages: list[tuple[int, str]] = []
    for page_num, page in enumerate(reader.pages, start=1):
        text = (page.extract_text() or "").strip()
        if text:
            pages.append((page_num, text))
    return pages


def extract_pages_from_text(text: str) -> list[tuple[int, str]]:
    """Wrap raw text or markdown into a 1-indexed page tuple."""
    cleaned = (text or "").strip()
    return [(1, cleaned)] if cleaned else []


def chunk_text(text: str, chunk_size: int = 900, overlap: int = 150) -> list[str]:
    """Split text into ~900-char overlapping chunks, breaking cleanly at boundaries."""
    cleaned = re.sub(r"\n{3,}", "\n\n", (text or "").strip())
    if not cleaned:
        return []

    chunks: list[str] = []
    start = 0
    text_len = len(cleaned)
    safe_overlap = min(overlap, max(0, chunk_size // 3))

    while start < text_len:
        end = min(text_len, start + chunk_size)
        if end < text_len:
            # Prefer breaking on paragraph, newline, or space near the end
            window_start = start + int(chunk_size * 0.6)
            break_pos = -1
            for sep in ("\n\n", "\n", ". ", " "):
                pos = cleaned.rfind(sep, window_start, end)
                if pos != -1:
                    break_pos = pos + len(sep)
                    break
            if break_pos > start:
                end = break_pos

        piece = cleaned[start:end].strip()
        if piece:
            chunks.append(piece)

        if end >= text_len:
            break
        start = max(start + 1, end - safe_overlap)

    return chunks


def build_chunk_records(pages: list[tuple[int, str]]) -> list[dict[str, Any]]:
    """Convert page-text pairs into indexed chunk dictionaries."""
    records: list[dict[str, Any]] = []
    chunk_idx = 0
    for page_num, page_text in pages:
        for piece in chunk_text(page_text):
            records.append(
                {
                    "chunk_index": chunk_idx,
                    "page": page_num,
                    "text": piece,
                }
            )
            chunk_idx += 1
    return records


def _normalize_iso_date(raw_date: Any) -> str:
    """Validate YYYY-MM-DD date strings or fall back to today's date."""
    if isinstance(raw_date, str):
        candidate = raw_date.strip()[:10]
        if re.match(r"^\d{4}-\d{2}-\d{2}$", candidate):
            try:
                date.fromisoformat(candidate)
                return candidate
            except ValueError:
                pass
    return date.today().isoformat()


def _resolve_chunk_id(
    chunk_index: Any,
    source_quote: str,
    inserted_chunks: list[dict[str, Any]],
) -> Optional[str]:
    """Map an extracted card back to the matching Supabase chunk UUID."""
    if not inserted_chunks:
        return None

    # 1. Exact/substring quote match takes priority for accurate provenance
    quote_norm = re.sub(r"\s+", " ", (source_quote or "").strip().lower())
    if len(quote_norm) >= 12:
        snippet = quote_norm[:80]
        for ch in inserted_chunks:
            ch_norm = re.sub(r"\s+", " ", ch["text"].lower())
            if snippet in ch_norm:
                return str(ch["id"])

    # 2. Fall back to the LLM-provided chunk_index
    try:
        idx = int(chunk_index)
        for ch in inserted_chunks:
            if ch["chunk_index"] == idx:
                return str(ch["id"])
    except (TypeError, ValueError):
        pass

    return str(inserted_chunks[0]["id"])


def _extract_cards_from_batch(
    batch_chunks: list[dict[str, Any]],
    doc_title: str,
    doc_project: Optional[str],
) -> list[dict[str, Any]]:
    """Extract structured Memory Card candidates from a batch of document chunks."""
    formatted_chunks = "\n\n".join(
        f"[Chunk {c['chunk_index']} | Page {c['page']}]\n{c['text']}"
        for c in batch_chunks
    )

    system_instruction = (
        "You are DejaVu, an organizational memory extraction engine. "
        "Extract only substantive, high-value organizational knowledge (technical decisions, "
        "incidents/postmortems, lessons learned, architecture choices, or policies). "
        "Do not invent facts or quotes. Every source_quote MUST appear verbatim in the provided chunks."
    )

    prompt = f"""Document Title: {doc_title}
Default Project: {doc_project or "General"}

Analyze the document chunks below and extract structured Memory Cards as JSON.
Return a JSON object with a single key "cards" containing an array of card objects.
Each card object MUST have these exact keys:
- "type": one of "decision", "incident", "lesson", "architecture", "policy"
- "title": concise, specific title (max 12 words)
- "summary": 1-2 sentence summary
- "reasoning": why the decision was made or root cause of the incident (string, "" if N/A)
- "solution": action taken or fix applied (string, "" if N/A)
- "people": list of names or team roles mentioned (e.g. ["Priya", "Backend Team"])
- "project": project name (use "{doc_project or 'General'}" if not explicitly stated)
- "card_date": ISO date "YYYY-MM-DD" if found in the text, otherwise null
- "status": "active" or "resolved"
- "source_quote": exact short verbatim quote (1-2 sentences) from the chunk supporting this card
- "chunk_index": integer chunk index from the [Chunk X | Page Y] header where source_quote appears

Chunks:
{formatted_chunks}
"""

    result = generate_json(
        prompt=prompt,
        system_instruction=system_instruction,
        default={"cards": []},
        temperature=0.1,
    )
    raw_cards = result.get("cards", []) if isinstance(result, dict) else result
    if not isinstance(raw_cards, list):
        return []
    return [c for c in raw_cards if isinstance(c, dict) and c.get("title") and c.get("summary")]


def _check_card_relationship(
    new_card: dict[str, Any],
    existing_card: dict[str, Any],
) -> tuple[str, str]:
    """Ask Gemini whether a newly extracted card contradicts or supersedes an existing card."""
    system_instruction = (
        "You are DejaVu Radar, an organizational memory conflict and supersession detector. "
        "Compare the NEW memory card against the EXISTING memory card carefully and conservatively."
    )
    prompt = f"""Compare these two organizational memory cards and classify their relationship.

NEW CARD:
- Type: {new_card.get('type')}
- Title: {new_card.get('title')}
- Date: {new_card.get('card_date')}
- Summary: {new_card.get('summary')}
- Reasoning: {new_card.get('reasoning')}
- Solution: {new_card.get('solution')}

EXISTING CARD:
- Type: {existing_card.get('type')}
- Title: {existing_card.get('title')}
- Date: {existing_card.get('card_date')}
- Status: {existing_card.get('status')}
- Summary: {existing_card.get('summary')}
- Reasoning: {existing_card.get('reasoning')}
- Solution: {existing_card.get('solution')}

Return strict JSON with:
- "relation_type": strictly one of "contradicts", "supersedes", "relates_to", or "none"
  * "supersedes": NEW card explicitly replaces, updates, or deprecates the EXISTING decision/policy/architecture.
  * "contradicts": NEW card conflicts with or proposes something incompatible with an active EXISTING card without acknowledging replacement.
  * "relates_to": closely related context or follow-up on the same system without conflict.
  * "none": unrelated or distinct topics.
- "explanation": 1 concise sentence explaining the relationship (empty string if "none").
"""

    res = generate_json(
        prompt=prompt,
        system_instruction=system_instruction,
        default={"relation_type": "none", "explanation": ""},
        temperature=0.0,
    )
    if not isinstance(res, dict):
        return "none", ""
    rel = str(res.get("relation_type", "none")).strip().lower()
    if rel not in VALID_RELATIONS:
        rel = "none"
    explanation = str(res.get("explanation", "")).strip()
    return rel, explanation


def _run_collision_checks(
    supabase: Any,
    document_id: str,
    new_card_row: dict[str, Any],
    card_embedding: list[float],
) -> tuple[int, list[CollisionSummary]]:
    """Compare a newly inserted memory card against existing cards via match_memory_cards."""
    links_created = 0
    collisions: list[CollisionSummary] = []

    rpc_res = supabase.rpc(
        "match_memory_cards",
        {"query_embedding": card_embedding, "match_count": 5},
    ).execute()
    candidates = rpc_res.data or []

    new_card_id = str(new_card_row["id"])
    for cand in candidates:
        cand_id = str(cand.get("id", ""))
        similarity = float(cand.get("similarity") or 0.0)
        if not cand_id or cand_id == new_card_id or similarity < COLLISION_SIMILARITY_THRESHOLD:
            continue

        rel_type, explanation = _check_card_relationship(new_card_row, cand)
        if rel_type == "none":
            continue

        supabase.table("memory_links").insert(
            {
                "source_card": new_card_id,
                "target_card": cand_id,
                "relation_type": rel_type,
                "explanation": explanation,
            }
        ).execute()
        links_created += 1

        if rel_type == "supersedes":
            old_status = str(cand.get("status") or "active")
            supabase.table("memory_cards").update({"status": "superseded"}).eq("id", cand_id).execute()
            supabase.table("memory_events").insert(
                {
                    "card_id": cand_id,
                    "event_type": "superseded",
                    "old_value": old_status,
                    "new_value": "superseded",
                    "source_document": document_id,
                }
            ).execute()
        elif rel_type == "contradicts":
            supabase.table("memory_events").insert(
                {
                    "card_id": new_card_id,
                    "event_type": "conflict_detected",
                    "old_value": str(cand.get("title") or ""),
                    "new_value": explanation,
                    "source_document": document_id,
                }
            ).execute()

        if rel_type in {"contradicts", "supersedes"}:
            collisions.append(
                CollisionSummary(
                    relation_type=rel_type,
                    explanation=explanation,
                    source_card_id=new_card_id,
                    source_card_title=str(new_card_row.get("title") or ""),
                    target_card_id=cand_id,
                    target_card_title=str(cand.get("title") or ""),
                    similarity=round(similarity, 4),
                )
            )

    return links_created, collisions


def _ingest_pages(
    title: str,
    pages: list[tuple[int, str]],
    source_type: str,
    project: Optional[str],
) -> IngestResponse:
    """Persist document, chunks, extracted Memory Cards, and collision links."""
    supabase = require_supabase_client()
    chunk_records = build_chunk_records(pages)
    if not chunk_records:
        raise ValueError("No readable text content found in the provided document.")

    # 1. Insert parent document row
    doc_res = (
        supabase.table("documents")
        .insert(
            {
                "title": title.strip() or "Untitled Document",
                "project": project.strip() if project and project.strip() else None,
                "source_type": source_type.strip() if source_type else "document",
            }
        )
        .execute()
    )
    if not doc_res.data:
        raise RuntimeError("Failed to insert document into Supabase.")
    document_id = str(doc_res.data[0]["id"])

    # 2. Embed and store each chunk
    inserted_chunks: list[dict[str, Any]] = []
    for ch in chunk_records:
        emb = embed_text(ch["text"])
        row_res = (
            supabase.table("chunks")
            .insert(
                {
                    "document_id": document_id,
                    "text": ch["text"],
                    "page": ch["page"],
                    "embedding": emb,
                }
            )
            .execute()
        )
        if row_res.data:
            inserted_row = row_res.data[0]
            inserted_row["chunk_index"] = ch["chunk_index"]
            inserted_chunks.append(inserted_row)

    # 3. Extract Memory Cards in batches (~10 chunks per LLM call)
    raw_cards: list[dict[str, Any]] = []
    batch_size = 10
    for i in range(0, len(chunk_records), batch_size):
        batch = chunk_records[i : i + batch_size]
        raw_cards.extend(_extract_cards_from_batch(batch, title, project))

    # 4. Embed, insert Memory Cards, log 'created' events, and check collisions
    created_cards: list[dict[str, Any]] = []
    total_links_created = 0
    all_collisions: list[CollisionSummary] = []

    for raw in raw_cards:
        card_type = str(raw.get("type", "decision")).strip().lower()
        if card_type not in VALID_CARD_TYPES:
            card_type = "lesson"

        status = str(raw.get("status", "active")).strip().lower()
        if status not in VALID_STATUSES:
            status = "active"

        people_raw = raw.get("people") or []
        people = [str(p).strip() for p in people_raw if str(p).strip()] if isinstance(people_raw, list) else []

        card_project = str(raw.get("project") or "").strip() or (project.strip() if project else None)
        card_title = str(raw.get("title", "")).strip()
        summary = str(raw.get("summary", "")).strip()
        reasoning = str(raw.get("reasoning") or "").strip()
        solution = str(raw.get("solution") or "").strip()
        source_quote = str(raw.get("source_quote") or "").strip()
        card_date = _normalize_iso_date(raw.get("card_date"))
        source_chunk_id = _resolve_chunk_id(raw.get("chunk_index"), source_quote, inserted_chunks)

        card_embed_text = "\n".join(
            part for part in [card_title, summary, f"Reasoning: {reasoning}", f"Solution: {solution}"] if part
        )
        card_embedding = embed_text(card_embed_text)

        card_payload = {
            "type": card_type,
            "title": card_title,
            "summary": summary,
            "reasoning": reasoning,
            "solution": solution,
            "people": people,
            "project": card_project,
            "card_date": card_date,
            "status": status,
            "source_chunk_id": source_chunk_id,
            "source_quote": source_quote,
            "embedding": card_embedding,
        }
        card_res = supabase.table("memory_cards").insert(card_payload).execute()
        if not card_res.data:
            continue

        inserted_card = card_res.data[0]
        # Strip raw 768-d vector before returning JSON response to client
        clean_card = {k: v for k, v in inserted_card.items() if k != "embedding"}
        created_cards.append(clean_card)

        supabase.table("memory_events").insert(
            {
                "card_id": inserted_card["id"],
                "event_type": "created",
                "old_value": None,
                "new_value": card_title,
                "source_document": document_id,
            }
        ).execute()

        links_count, card_collisions = _run_collision_checks(
            supabase=supabase,
            document_id=document_id,
            new_card_row=clean_card,
            card_embedding=card_embedding,
        )
        total_links_created += links_count
        all_collisions.extend(card_collisions)

    return IngestResponse(
        document_id=document_id,
        title=title,
        chunks_created=len(inserted_chunks),
        cards_created=len(created_cards),
        cards=created_cards,
        links_created=total_links_created,
        collisions=all_collisions,
    )


def ingest_file(
    title: str,
    filename: str,
    content_bytes: bytes,
    source_type: str = "document",
    project: Optional[str] = None,
) -> IngestResponse:
    """Ingest an uploaded PDF, TXT, or Markdown file."""
    lower_name = (filename or "").lower()
    if lower_name.endswith(".pdf"):
        pages = extract_pages_from_pdf(content_bytes)
    elif lower_name.endswith((".txt", ".md", ".markdown")):
        decoded = content_bytes.decode("utf-8", errors="ignore")
        pages = extract_pages_from_text(decoded)
    else:
        raise ValueError("Unsupported file type. Please upload a .pdf, .txt, or .md file.")

    resolved_title = (title or "").strip() or (filename or "Untitled Document")
    return _ingest_pages(
        title=resolved_title,
        pages=pages,
        source_type=source_type,
        project=project,
    )


def ingest_raw_text(
    title: str,
    text: str,
    source_type: str = "meeting_notes",
    project: Optional[str] = None,
) -> IngestResponse:
    """Ingest pasted notes, Slack threads, or raw text."""
    pages = extract_pages_from_text(text)
    return _ingest_pages(
        title=title.strip() or "Untitled Notes",
        pages=pages,
        source_type=source_type,
        project=project,
    )
