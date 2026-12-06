# DejaVu — System Architecture

> **Team CodeBlooded | Solution for TRIVORA 2026 — Project Echo**
> **Status:** Starter template (Step 1). Update diagrams and benchmarks as modules are implemented.

## 1. High-Level Components

- **Frontend (`frontend/app.py`)**: Streamlit web application deployed on Streamlit Community Cloud with 4 workflows:
  1. **Upload**: Document ingestion (PDF/Markdown/Text) with project & source-type tagging.
  2. **Ask**: Cited organizational Q&A with explicit evidence sufficiency badges (`sufficient`, `partial`, `insufficient`, `conflicting`).
  3. **DejaVu Radar**: Proactive collision & contradiction alerts comparing new/active decisions against prior memory cards.
  4. **Timeline**: Chronological evolution of decisions, owners, and superseded policies (`memory_events`).
- **Backend API (`backend/main.py`)**: FastAPI + Uvicorn service deployed on Render.
  - `backend/ingest.py`: Text extraction, chunking, embedding, and structured `MemoryCard` generation.
  - `backend/qa.py`: Vector retrieval + grounded synthesis with exact `source_quote` citations.
  - `backend/radar.py`: Semantic collision detection, conflict checks, and `memory_links` / `memory_events` tracking.
- **Database & Vector Store (`schema.sql`)**: Supabase PostgreSQL with `pgvector` (`VECTOR(768)` + HNSW cosine indexes).
- **AI Layer (`google-genai`)**:
  - Generation model configured via `GEMINI_MODEL` (default: `gemini-3.5-flash-lite`).
  - Embedding model configured via `GEMINI_EMBED_MODEL` (default: `gemini-embedding-2`, `output_dimensionality=768`).

## 2. Data Flow

### Ingestion Pipeline
1. User uploads a document in Streamlit -> `POST /ingest`.
2. Backend stores metadata in `documents`, splits text into overlapping chunks, generates 768-d embeddings, and inserts into `chunks`.
3. Gemini extracts structured `MemoryCard` objects (decisions, incidents, lessons, owners, dates, verbatim `source_quote`) and embeds them into `memory_cards`.
4. DejaVu Radar checks new cards against existing cards via `match_memory_cards` to flag collisions or contradictions (`memory_links` + `memory_events`).

### Question Answering Pipeline
1. User submits a question -> `POST /ask`.
2. Backend embeds the query with `gemini-embedding-2` (768-d) and calls `match_memory_cards` + `match_chunks`.
3. Grounded prompt enforces strict citation of retrieved `source_quote` passages and outputs an evidence sufficiency status.
4. Answer + citations are logged to `conversations`.

## 3. Reliability & Grounding Guardrails

- Every claim in an answer must map to a retrieved `Citation` (`document_id`, `chunk_id`, `source_quote`, `similarity`).
- When retrieved similarity is below threshold or evidence is missing, the system explicitly returns `insufficient` rather than hallucinating.
- Contradictory active cards trigger `conflicting` status and surface both viewpoints with dates.

## 4. Scaling & Cost Considerations

- **Vector Search**: HNSW indexes on `chunks.embedding` and `memory_cards.embedding` keep cosine lookup sub-50ms for hackathon and mid-sized org datasets.
- **Model Cost**: `gemini-3.5-flash-lite` keeps extraction and Q&A costs minimal; model names are environment-driven (`GEMINI_MODEL`) so heavier models (e.g., `gemini-3.8-flash`) can be swapped without code changes.
- **Hosting**: Render free/starter tier for FastAPI + Supabase free tier (500 MB Postgres) + Streamlit Community Cloud keep prototype hosting at \$0/month.
