# DejaVu — AI Organizational Memory Platform

**DejaVu** is an AI-driven organizational memory platform that unifies team conversations, emails, documents, calendar events, and code repositories into a single searchable, conflict-aware knowledge workspace.

---

## Architecture Overview

```text
┌──────────────────────────────┐        HTTP / REST         ┌──────────────────────────────────┐
│   Next.js 16 Frontend (web/) │ ◄────────────────────────► │   FastAPI AI Backend (backend/)  │
│  • Memory Map & Replay       │                            │  • Hybrid Search (BM25 + Vector) │
│  • Team Chat & Ask DejaVu    │                            │  • Gemini 3.5 Flash-Lite Q&A     │
│  • Knowledge Hub & Decisions │                            │  • PDF/DOCX/Transcript Ingest    │
│  • Alerts & Connectors UI    │                            │  • 5-min Auto-Sync & OAuth 2.0   │
└──────────────┬───────────────┘                            └────────────────┬─────────────────┘
               │                                                             │
               └──────────────────────────┬──────────────────────────────────┘
                                          ▼
                         ┌─────────────────────────────────┐
                         │    Supabase (PostgreSQL +       │
                         │    pgvector + Auth + Realtime)  │
                         └─────────────────────────────────┘
```

### Core Grounding & Retrieval Guarantees
- **Hybrid Search (BM25 + `pgvector`)**: Combines lexical BM25 keyword ranking (`backend/nlp_processor.py`) with `gemini-embedding-2` semantic vector search across documents, memory cards, and chunks.
- **Zero-Guessing Grounding**: Factual queries run at `temperature=0.0` with strict evidence sufficiency checks and clickable inline source citations, while conversational greetings (`hi`, `thanks`, `who are you`) are handled naturally without false refusal badges.

---

## Key Features

- **Interactive Memory Map**: Full-viewport widescreen radial topic graph with pan/zoom (`0.6x`–`2.5x`), topic search highlighting, role filters (`All`, `Client`, `Dev`, `Other`), decision badges, and a **Replay** timeline slider.
- **Ask DejaVu**: Multi-turn AI copilot with persistent **Recent Chats** history (`backend/chat_store.py`), `+ New Chat`, structured search filters (`from:`, `tag:`, `source:`, `after:`, `before:`, `"exact phrase"`), and Markdown export.
- **Knowledge Hub**: Workspace overview metrics (`Documents`, `Memory Cards`, `Active Conflicts`) with structured entity filters by **Type** (`Decisions`, `Problems`, `Solutions`, `Action Items`), **Person**, **Project**, **Source**, and keyword.
- **DejaVu Alerts (Conflicts & Repeats)**: Automatic semantic/BM25 **Repeat Detection** (`>= 0.82` cosine similarity) and cross-source **Conflict / Supersession Detection** (`>= 0.72` similarity) with side-by-side *Earlier vs. Newer* comparison and one-click **Resolve**.
- **Team Chat & Decisions**: Real-time unified team timeline with automatic rule-based and AI decision logging.
- **Multi-Format Ingest**: Upload `.pdf` (`pypdf`), `.docx` (`python-docx`), `.txt`, `.md` meeting transcripts/reports, WhatsApp chat exports (`.txt`), or raw pasted notes.
- **Auto-Syncing Connectors**: Unified **Google Workspace** OAuth 2.0 (Gmail, Google Drive, Google Calendar with per-app ON/OFF toggles), **GitHub** OAuth 2.0, **Slack**, and **Microsoft Teams**, backed by a non-blocking 5-minute FastAPI `lifespan` background sync loop.

---

## Local Setup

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
- **Backend** (run `setup.bat` or create `.venv` manually):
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
