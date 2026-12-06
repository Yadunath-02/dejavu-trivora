# DejaVu — AI Organizational Memory Platform

**DejaVu** is an AI-driven organizational memory platform that unifies team chats, emails, documents, calendar events, and code repositories into a single searchable, conflict-aware workspace.

---

## System Architecture

```mermaid
flowchart LR
    subgraph Sources["Sources & Ingestion"]
        GW["Google Workspace OAuth (Gmail, Drive, Calendar)"]
        GH["GitHub OAuth (Repos, Issues, PRs)"]
        ST["Slack & Microsoft Teams (Optional)"]
        MAN["Manual Ingest (WhatsApp .txt, PDF, DOCX, Transcripts)"]
    end

    subgraph Backend["FastAPI Backend (backend/)"]
        SYNC["5-Min Lifespan Auto-Sync Worker"]
        PARSE["pypdf & python-docx Parsers + nlp_processor.py"]
        API["FastAPI REST API & BackgroundTasks"]
    end

    subgraph Storage["Hybrid Storage (Supabase)"]
        PG["PostgreSQL (Teams, Messages, Topics, Alerts, Chat History)"]
        VEC["pgvector Dense Embeddings (gemini-embedding-2)"]
    end

    subgraph Engine["AI & Retrieval Engine"]
        HYB["Hybrid Search (BM25 Lexical + pgvector Cosine)"]
        DET["Proactive Conflict & Repeat Detector"]
        RAG["gemini-3.5-flash-lite (temperature=0.0 Grounded RAG)"]
    end

    subgraph Frontend["Next.js Frontend (web/)"]
        MAP["Memory Map + Replay"]
        ASK["Ask DejaVu (Multi-Session Chat)"]
        HUB["Knowledge Hub (Entity Filters)"]
        ALERTS["Decisions, Alerts, Ingest & Connectors"]
    end

    GW --> SYNC
    GH --> SYNC
    ST --> API
    MAN --> PARSE
    SYNC --> PARSE
    PARSE --> API
    API --> PG
    API --> VEC
    PG --> HYB
    VEC --> HYB
    API --> DET
    DET --> PG
    HYB --> RAG
    RAG --> ASK
    API <--> Frontend
    PG <--> Frontend
```

---

## Hybrid NLP & AI Architecture

1. **Multi-Format Ingestion & Preprocessing (`backend/ingest.py`, `backend/nlp_processor.py`)**
   - Uploaded PDFs (`pypdf.PdfReader`), Word documents (`python-docx`), meeting transcripts, Markdown/text notes, WhatsApp exports, emails, and GitHub discussions are cleaned (`clean_email_text` / HTML & boilerplate stripping), segmented into overlapping chunks (`900` chars, `150` overlap), and tagged with source metadata (`sender`, `timestamp`, `source_type`, `source_provider`).

2. **Structured Entity & Memory Card Extraction (`backend/ingest.py`)**
   - `gemini-3.5-flash-lite` extracts structured organizational records (`Decision`, `Problem`, `Solution`, `Action Item`) alongside `people`, `project`, `card_date`, and verbatim `source_quote` verification, with regex/NER fallback enrichment from `extract_entities()` so raw chatter becomes filterable institutional memory in the **Knowledge Hub** and **Memory Map**.

3. **Hybrid Retrieval (`BM25` + `pgvector`) (`backend/nlp_processor.py`, `backend/qa.py`)**
   - DejaVu combines **lexical BM25 scoring** (`bm25_score_corpus`, `k1=1.5`, `b=0.75`)—which excels at exact identifiers, error codes, repository names, and people—with **dense semantic vector search** (`gemini-embedding-2` + Supabase `pgvector` cosine similarity RPCs `match_chunks` and `match_memory_cards`), merging both ranked candidate sets before answer synthesis.

4. **Zero-Guessing Grounded RAG (`temperature=0.0`) (`backend/main.py`, `backend/qa.py`)**
   - A lightweight intent router (`_match_small_talk_reply`) handles casual greetings (`hi`, `thanks`, `who are you`) cleanly with `evidence_status="chat"`, while routing all factual queries to strict RAG.
   - Factual answers are synthesized by `gemini-3.5-flash-lite` at `temperature=0.0` strictly from retrieved team context with inline citations (`[Subject — Sender, Date]`). If supporting evidence is absent, DejaVu returns an explicit `insufficient` refusal rather than hallucinating.

5. **Proactive Intelligence — Repeat & Conflict Detection (`backend/ingest.py`, `backend/alerts_store.py`)**
   - **Repeat / Echo Alerts:** Newly ingested records are checked against existing chunks (`>= 0.82` cosine similarity via `match_chunks` or `>= 0.45` BM25 token Jaccard overlap) to surface repeated discussions with links back to the original author, source, and date.
   - **Cross-Source Conflict Detection:** New `Decision` and `Solution` cards are compared against semantically similar existing decisions (`>= 0.72` similarity) via a `temperature=0.0` verification pass to flag `contradicts` or `supersedes` conflicts inside **DejaVu Alerts** and **Decisions**, complete with one-click resolution.

---

## Key Features

- **Interactive Memory Map**: Full-viewport widescreen radial topic graph with pan/zoom (`0.6x`–`2.5x`), real-time topic search highlighting, role filters (`All`, `Client`, `Dev`, `Other`), decision badges, and a **Replay** timeline slider.
- **Ask DejaVu**: Multi-turn AI copilot with persistent **Recent Chats** history (`backend/chat_store.py`), `+ New Chat`, structured search filters (`from:`, `tag:`, `source:`, `after:`, `before:`, `"exact phrase"`), and Markdown export on grounded answers.
- **Knowledge Hub**: Workspace overview metrics (`Documents`, `Memory Cards`, `Active Conflicts`) with structured entity filters by **Type** (`Decisions`, `Problems`, `Solutions`, `Action Items`), **Person**, **Project**, **Source**, and keyword.
- **DejaVu Alerts & Decisions**: Side-by-side *Earlier Decision vs. Newer Decision* conflict cards, semantic repeat alerts, and one-click conflict resolution.
- **Team Chat & Multi-Format Ingest**: Real-time team timeline plus `.pdf`, `.docx`, `.txt`, `.md` transcript/report uploads and WhatsApp `.txt` chat imports.
- **Auto-Syncing Connectors**: Unified **Google Workspace** OAuth 2.0 (Gmail, Google Drive, Google Calendar with per-app ON/OFF toggles), **GitHub** OAuth 2.0, **Slack**, and **Microsoft Teams**, powered by a 5-minute FastAPI `lifespan` background sync loop.

---

## Quick Start / Local Setup

### 1. Environment Templates
1. Copy `.env.example` to `.env` in the repository root and fill in your **Gemini**, **Supabase**, **Google OAuth**, and **GitHub OAuth** credentials:
   ```powershell
   copy .env.example .env
   ```
2. Copy `web/.env.local.example` to `web/.env.local` and configure your Supabase and FastAPI backend URL:
   ```powershell
   copy web\.env.local.example web\.env.local
   ```

### 2. Install Dependencies (First Time)
- **Backend** (or run `setup.bat`):
  ```powershell
  python -m venv .venv
  .\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
  ```
- **Frontend**:
  ```powershell
  cd web
  npm install
  ```

### 3. Run the Full Stack
Double-click **`run_dejavu.bat`** (or run it from terminal):
- **FastAPI Backend & API Docs**: `http://127.0.0.1:8000/docs`
- **Next.js Web UI**: `http://localhost:3000`
