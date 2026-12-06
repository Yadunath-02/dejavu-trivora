# Disclosures & Technical Attribution — DejaVu

## 1. Project Overview

**DejaVu** is an AI-driven organizational memory platform that unifies team chats, emails, documents, calendar events, and code repositories into a single searchable, conflict-aware workspace.

---

## 2. Frontend Frameworks & Libraries (Verified from `web/package.json`)

| Package | Version (`web/package.json`) | Role in DejaVu |
|---|---|---|
| `next` | `16.5.0` | App Router framework, server/API routes, and production build |
| `react` / `react-dom` | `19.3.1` | Core UI component runtime |
| `typescript` | `^5` | Static type checking across `web/src/` |
| `tailwindcss` / `@tailwindcss/turbopack` | `4.3.3` | Utility-first styling system and CSS build integration |
| `@supabase/supabase-js` | `^2.120.0` | Authentication, multi-tenant team queries, and Realtime subscriptions |
| `lucide-react` | `^1.88.0` | UI iconography (paired with custom inline SVG brand logos in `BrandIcons.tsx`) |
| `@fontsource/ibm-plex-sans` / `@fontsource/ibm-plex-mono` | `^5.3.0` | Sans-serif and monospace typography |
| `unpdf` | `^2.2.3` | Client/Next.js API route PDF text extraction support |
| `mammoth` | `^1.13.1` | Client/Next.js API route DOCX text extraction support |
| `exceljs` / `jszip` | `^4.4.0` / `^3.10.2` | Spreadsheet and compressed document parsing in Next.js ingest routes |

---

## 3. Backend Frameworks & Python Libraries (Verified from `backend/requirements.txt` & `.venv`)

| Package | Spec (`backend/requirements.txt`) | Verified Version | Purpose in DejaVu |
|---|---|---|---|
| `fastapi` | `fastapi` | `0.165.1` | REST API server, `BackgroundTasks`, and `lifespan` auto-sync worker |
| `uvicorn[standard]` | `uvicorn[standard]` | `0.55.0` | ASGI server runtime |
| `supabase` | `supabase` | `2.34.1` | PostgreSQL + `pgvector` client for documents, chunks, Memory Cards, and RPCs |
| `google-genai` | `google-genai` | `3.7.0` | Official Google Gemini SDK for LLM generation and dense embeddings |
| `pypdf` | `pypdf` | `7.2.0` | Server-side PDF text extraction (`PdfReader`) |
| `python-docx` | `python-docx` | `1.2.0` | Server-side `.docx` document text extraction |
| `pydantic` | `pydantic` | `2.14.4` | Request/response schema validation and typed configuration |
| `python-multipart` | `python-multipart` | `0.0.34` | Multipart file upload handling for `POST /ingest/file` |
| `python-dotenv` | `python-dotenv` | `1.2.4` | Environment variable loading from `.env` |
| `httpx` | `httpx` | `0.28.1` | HTTP client for Google/GitHub OAuth token exchange and connector sync |
| `openpyxl` / `xlrd` | `openpyxl` / `xlrd` | `3.1.5` / `2.0.2` | Excel spreadsheet ingestion (`.xlsx`, `.xlsm`, `.xls`) |
| `cryptography` | `cryptography>=43.0.0` | `51.0.1` | Fernet token encryption and HMAC payload signing for OAuth state |

*Note: Lexical BM25 ranking, entity fallback extraction, and email boilerplate cleaning are implemented in pure Python inside `backend/nlp_processor.py` and `backend/services/normalization_service.py` using Python standard library modules (`math`, `re`, `collections`, `html`).*

---

## 4. Database & Vector Storage

- **Supabase (PostgreSQL + `pgvector`)**:
  - **Multi-Tenant Organisations & Teams**: Stores organisations, teams, team memberships, messages, topics, message-topic links, and commit-style history.
  - **Structured Organizational Memory**: Stores ingested `documents`, `chunks` (with `pgvector` embeddings), `memory_cards` (`Decision`, `Problem`, `Solution`, `Action Item`), `memory_links` (`contradicts`, `supersedes`, `relates_to`), `memory_events`, and `conversations`.
  - **Hybrid Search**: Combines `pgvector` cosine similarity RPCs (`match_chunks`, `match_memory_cards`) with BM25 lexical scoring in `backend/nlp_processor.py` and `backend/qa.py`.

---

## 5. AI Models & External APIs

### Google Gemini API
| Model | Configuration | Role in DejaVu |
|---|---|---|
| `gemini-3.5-flash-lite` | `temperature=0.0` for RAG Q&A & conflict detection | Grounded Q&A synthesis with inline citations, follow-up query resolution, structured Memory Card extraction, and cross-source contradiction/supersession checks |
| `gemini-embedding-2` | Dense vector embeddings | Semantic chunk and Memory Card embeddings stored in `pgvector` |

### External OAuth 2.0 & Connector APIs
| Integration | Protocol / API | Requested Scopes / Data |
|---|---|---|
| **Google Workspace** (Unified Connector) | Google OAuth 2.0 & Gmail / Drive / Calendar REST APIs | `gmail.readonly`, `drive.readonly`, `calendar.readonly`, `userinfo.email` — reads email threads, Drive docs, and Calendar events/agendas |
| **GitHub** | GitHub OAuth 2.0 & REST API | `read:user`, `repo` — reads repository metadata, READMEs, issues, and pull request discussions |
| **Slack** *(Optional)* | Slack Web API (`xoxb-...` token) | Channel messages and threads when configured by the user |
| **Microsoft Teams** *(Optional)* | Microsoft Graph API (`eyJ...` token) | Team channel messages and meeting notes when configured by the user |

---

## 6. Data Privacy, Security & Grounding Disclosures

- **Read-Only Connector Policy**: All Google Workspace and GitHub OAuth integrations request **read-only** scopes only. DejaVu never modifies, sends, or deletes user emails, Drive files, Calendar events, or GitHub repositories.
- **Secret & Runtime Store Isolation**: API keys, OAuth client secrets, and Supabase keys are stored strictly in git-ignored `.env` and `web/.env.local` files. Runtime connector tokens (`backend/integrations_store.json`), chat histories (`backend/chat_history.json`), and alert stores (`backend/alerts_store.json`) are excluded from version control via `.gitignore`, and connector tokens are encrypted at rest with Fernet (`cryptography`).
- **Zero-Guessing RAG Grounding**: Factual queries in **Ask DejaVu** run at `temperature=0.0` with strict evidence sufficiency checks and source citations. When no supporting evidence exists in synced team memory, DejaVu returns a clear refusal (`insufficient`) rather than fabricating an answer.
