# Third-Party Tools, APIs, and AI Disclosures — DejaVu

> **Team CodeBlooded — TRIVORA 2026 — Project Echo**
> Update this checklist before final submission to ensure full transparency.

## 1. External APIs & Cloud Services
- [ ] **Google Gemini API (`google-genai` SDK)**: Used for structured memory card extraction, grounded Q&A synthesis, and 768-d text embeddings (`gemini-3.5-flash-lite` / `gemini-3.8-flash`, `gemini-embedding-2`).
- [ ] **Supabase (PostgreSQL + `pgvector`)**: Used for relational storage (`documents`, `chunks`, `memory_cards`, `memory_links`, `memory_events`, `conversations`) and cosine vector similarity RPCs.
- [ ] **Render**: Cloud hosting for the FastAPI backend service.
- [ ] **Streamlit Community Cloud**: Cloud hosting for the Streamlit frontend application.

## 2. Open-Source Libraries
- **Backend**: `fastapi`, `uvicorn`, `google-genai`, `supabase`, `pypdf`, `pydantic`, `python-multipart`, `python-dotenv`, `httpx`.
- **Frontend**: `streamlit`, `requests`, `python-dotenv`.

## 3. Datasets & Sample Content
- [ ] Confirm all documents in `data/sample_docs/` are fictional/synthetic company artifacts created for the hackathon (no proprietary or confidential third-party data).

## 4. AI-Assisted Development Disclosure
- [ ] Document AI coding assistants used during repository scaffolding, prototyping, or evaluation generation in accordance with TRIVORA 2026 rules.
