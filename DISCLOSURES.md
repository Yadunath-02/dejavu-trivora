# Third-Party Frameworks, Libraries & External API Disclosures

This document lists the frameworks, open-source libraries, and external APIs integrated into **DejaVu**.

## Frontend (`web/`)
- **Next.js (`16.5.0`)** & **React (`19.3.1`)**: Application routing, SSR/RSC, and UI rendering.
- **Tailwind CSS (`v4`)**: Utility-first styling system.
- **Lucide React**: UI iconography (alongside custom inline SVG brand logos in `web/src/components/BrandIcons.tsx`).
- **`@supabase/supabase-js`**: Authentication, database queries, and real-time subscriptions.
- **IBM Plex Sans & IBM Plex Mono (`@fontsource/ibm-plex-sans`, `@fontsource/ibm-plex-mono`)**: Typography.

## Backend (`backend/`)
- **FastAPI & Uvicorn**: Asynchronous REST API server, background task execution, and `lifespan` auto-sync worker.
- **Pydantic**: Request/response schema validation and settings management.
- **`google-genai`**: Official Google Gemini SDK (`gemini-3.5-flash-lite` for Q&A, memory extraction, and conflict checks; `gemini-embedding-2` for embeddings).
- **`supabase` (Python SDK)**: PostgreSQL + `pgvector` storage, RPC similarity search (`match_chunks`, `match_memory_cards`), and persistence.
- **`pypdf`**: PDF text extraction (`PdfReader`).
- **`python-docx`**: Microsoft Word (`.docx`) text extraction.
- **`openpyxl` / `xlrd`**: Spreadsheet parsing support.
- **`httpx`**: Async/sync HTTP client for OAuth token exchange and external connector APIs.
- **`cryptography`**: Fernet symmetric encryption and HMAC payload signing for OAuth state and stored connector tokens.

## External APIs & OAuth Scopes
- **Google Gemini API**: Text generation and vector embeddings.
- **Google Workspace OAuth 2.0 & REST APIs**:
  - `https://www.googleapis.com/auth/gmail.readonly` (Gmail threads)
  - `https://www.googleapis.com/auth/drive.readonly` (Google Drive documents)
  - `https://www.googleapis.com/auth/calendar.readonly` (Google Calendar events)
  - `https://www.googleapis.com/auth/userinfo.email` (Connected account identity)
- **GitHub OAuth 2.0 & REST API**:
  - `read:user`, `repo` (Repositories, issues, and pull request discussions)
- **Slack & Microsoft Teams (Optional Token Connectors)**:
  - Slack Web API (`xoxb-...` bot token) and Microsoft Graph API (`eyJ...` bearer token).
