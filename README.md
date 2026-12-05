# DejaVu — AI Organizational Memory System

**Team CodeBlooded | Solution for TRIVORA 2026 — Project Echo**

DejaVu turns scattered company documents (RFCs, postmortems, meeting notes, Slack exports, PDFs) into structured, cited organizational memory cards with collision/conflict detection (**DejaVu Radar**) and chronological evolution (**Timeline**).

---

## 3-Step Teammate Setup (Windows)

### Step 1: Clone & One-Click Install
1. Clone the repository (`dejavu-trivora`) and open the `dejavu-trivora` folder.
2. Double-click **`setup.bat`**.
   - Checks Python 3.10+
   - Creates a single shared `.venv` in the repo root
   - Installs both `backend/requirements.txt` and `frontend/requirements.txt`
   - Copies `.env.example` to `.env` (if `.env` does not exist)
   - Verifies all Python imports

### Step 2: Configure Secrets & Database
1. Open `.env` in the repo root and fill in:
   - `GEMINI_API_KEY`
   - `SUPABASE_URL`
   - `SUPABASE_KEY`
2. *(Once per team)* Open your Supabase project's **SQL Editor**, paste the contents of [`schema.sql`](schema.sql), and click **Run** to create the `pgvector` tables and RPC functions.

### Step 3: Run Locally
Double-click **`run_local.bat`** to launch both servers in separate windows:
- **FastAPI Backend**: `http://127.0.0.1:8000` (Swagger docs at `http://127.0.0.1:8000/docs`)
- **React Web UI (Primary)**: `http://localhost:5173` (5 views: `Knowledge Hub`, `Ask DejaVu`, `DejaVu Radar`, `Timeline & Vault`, `Connected Sources`)
- **Streamlit Backup**: `http://localhost:8501`

### Database Migration (Connected Sources)
After running [`schema.sql`](schema.sql) in the Supabase SQL Editor, any existing Supabase project upgrading to Connected Sources should also execute [`migrations/002_connected_sources.sql`](migrations/002_connected_sources.sql) cleanly (all additive and idempotent). See [`docs/connected-architecture.md`](docs/connected-architecture.md) for OAuth setup, policy gates, and Mermaid diagrams.

---

## Repository Structure & Role Ownership

To avoid Git merge conflicts, each teammate owns clean module boundaries:

| Module / Path | Owner Role | Responsibility |
| --- | --- | --- |
| `backend/ingest.py` | **Ingestion Lead** | PDF/text parsing, chunking, 768-d embeddings, Memory Card extraction |
| `backend/qa.py` | **RAG & Grounding Lead** | Hybrid retrieval (`match_chunks`, `match_memory_cards`), cited Q&A, evidence sufficiency checks |
| `backend/radar.py` | **DejaVu Radar Lead** | Memory collision detection, contradiction/supersession links, timeline events |
| `frontend/app.py` | **Frontend Lead** | Streamlit 4-tab UI (`Upload`, `Ask`, `DejaVu Radar`, `Timeline`) |
| `data/sample_docs/` & `data/seed_data.py` | **Data & Eval Lead** | 12–15 realistic fictional company docs + batch seeding script |
| `eval/run_eval.py` | **Data & Eval Lead** | 20-question evaluation suite measuring grounding & refusal accuracy |
| `backend/config.py`, `db.py`, `models.py`, `main.py` | **Shared Core** | Coordinate before editing shared contracts |

---

## Tech Stack
- **Python 3.10+**
- **Backend**: FastAPI + Uvicorn (Render-ready via `render.yaml`)
- **Frontend**: Streamlit (Streamlit Community Cloud-ready)
- **Database & Vector Store**: Supabase PostgreSQL + `pgvector` (768 dimensions)
- **AI SDK**: Official `google-genai` SDK (`gemini-3.5-flash-lite` / `gemini-3.8-flash` + `gemini-embedding-2` with `output_dimensionality=768`)
