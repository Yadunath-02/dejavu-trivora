# DejaVu Connected Organizational Memory — Architecture

## 1. System Architecture & Workspace Isolation

DejaVu extends manual document ingestion with a connector registry, backend-only OAuth 2.0 + AEAD Fernet token vault, incremental sync checkpoints, cross-source relationship linking, and proactive Radar alerts.

```mermaid
flowchart LR
  UI["React UI (Connected Sources, Hub, Ask, Radar, Timeline)"] --> API["FastAPI Backend"]
  API --> Auth["Workspace Auth & Isolation Guard"]
  Auth --> Reg["Connector Registry"]
  Reg --> Gmail["Gmail Connector (OAuth PKCE + historyId)"]
  Reg --> Drive["Google Drive Connector (Export + changes)"]
  Reg --> Meet["Google Meet (Transcripts only)"]
  Reg --> Cal["Google Calendar (syncToken)"]
  Reg --> GH["GitHub / Slack (policy-gated) / Teams"]
  API --> Vault["integration_credentials (Fernet AEAD)"]
  API --> Sync["Sync Engine (sync_jobs + sync_state)"]
  Sync --> Ingest["Chunking + 768-d Gemini Embeddings"]
  Ingest --> Rel["Cross-Source Relationship Engine (memory_links)"]
  Rel --> Alerts["Proactive Radar Trigger Service (radar_alerts)"]
  Ingest --> DB[("Supabase PostgreSQL + pgvector VECTOR(768)")]
```

## 2. Gmail OAuth 2.0 + Incremental Sync Flow

```mermaid
sequenceDiagram
  participant U as Workspace Owner
  participant FE as Connected Sources UI
  participant BE as FastAPI Backend
  participant G as Google OAuth / Gmail API
  participant DB as Supabase (service_role)

  U->>FE: Click Connect Gmail
  FE->>BE: POST /integrations/gmail/connect
  BE->>DB: Store short-lived oauth_states (PKCE verifier + nonce)
  BE-->>FE: Return signed authorization_url (gmail.readonly)
  U->>G: Authorize read-only access
  G-->>BE: GET /integrations/google/callback?code=...&state=...
  BE->>G: Exchange code + PKCE verifier for tokens
  BE->>DB: Encrypt tokens (Fernet) -> integration_credentials
  U->>FE: Confirm filters & consent, click Sync Now
  BE->>G: Fetch incremental historyId / messages -> parse MIME
  BE->>DB: Store source_records, chunks (768-d), memory_cards, links & radar_alerts
  BE->>DB: Commit sync_state cursor ONLY after durable commit
```
