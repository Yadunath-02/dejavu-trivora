-- ============================================================================
-- DejaVu — AI Organizational Memory System (TRIVORA 2026 — Project Echo)
-- Supabase PostgreSQL + pgvector Schema (768-dimensional embeddings)
-- Safe & idempotent: can be re-run in the Supabase SQL Editor without errors.
-- ============================================================================

-- 1. Enable pgvector extension
CREATE EXTENSION IF NOT EXISTS vector;

-- ============================================================================
-- 2. Core Tables
-- ============================================================================

-- Uploaded source documents (meeting notes, RFCs, postmortems, Slack exports, PDFs)
CREATE TABLE IF NOT EXISTS documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title TEXT NOT NULL,
    project TEXT,
    source_type TEXT,
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Chunked text segments with 768-d Gemini embeddings
CREATE TABLE IF NOT EXISTS chunks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    text TEXT NOT NULL,
    page INT,
    embedding VECTOR(768)
);

-- Structured organizational memory cards extracted from chunks
CREATE TABLE IF NOT EXISTS memory_cards (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    summary TEXT NOT NULL,
    reasoning TEXT,
    solution TEXT,
    people TEXT[] NOT NULL DEFAULT '{}',
    project TEXT,
    card_date DATE,
    status TEXT NOT NULL DEFAULT 'active',
    source_chunk_id UUID REFERENCES chunks(id) ON DELETE SET NULL,
    source_quote TEXT,
    embedding VECTOR(768),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Semantic relationships between memory cards (e.g., supersedes, contradicts, supports)
CREATE TABLE IF NOT EXISTS memory_links (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_card UUID NOT NULL REFERENCES memory_cards(id) ON DELETE CASCADE,
    target_card UUID NOT NULL REFERENCES memory_cards(id) ON DELETE CASCADE,
    relation_type TEXT NOT NULL,
    explanation TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Chronological audit & evolution trail for memory cards
CREATE TABLE IF NOT EXISTS memory_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    card_id UUID NOT NULL REFERENCES memory_cards(id) ON DELETE CASCADE,
    event_type TEXT NOT NULL,
    old_value TEXT,
    new_value TEXT,
    source_document UUID REFERENCES documents(id) ON DELETE SET NULL,
    event_time TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Persisted Q&A sessions with grounded citations
CREATE TABLE IF NOT EXISTS conversations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id TEXT NOT NULL,
    question TEXT NOT NULL,
    answer TEXT NOT NULL,
    citations JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 3. Indexes for Fast Lookups & Vector Similarity Search
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_chunks_document_id ON chunks(document_id);
CREATE INDEX IF NOT EXISTS idx_memory_cards_project ON memory_cards(project);
CREATE INDEX IF NOT EXISTS idx_memory_cards_status ON memory_cards(status);
CREATE INDEX IF NOT EXISTS idx_memory_cards_source_chunk_id ON memory_cards(source_chunk_id);
CREATE INDEX IF NOT EXISTS idx_memory_links_source_card ON memory_links(source_card);
CREATE INDEX IF NOT EXISTS idx_memory_links_target_card ON memory_links(target_card);
CREATE INDEX IF NOT EXISTS idx_memory_events_card_id ON memory_events(card_id);
CREATE INDEX IF NOT EXISTS idx_conversations_session_id ON conversations(session_id);

-- HNSW cosine indexes work on empty tables and scale smoothly
CREATE INDEX IF NOT EXISTS idx_chunks_embedding
    ON chunks USING hnsw (embedding vector_cosine_ops);

CREATE INDEX IF NOT EXISTS idx_memory_cards_embedding
    ON memory_cards USING hnsw (embedding vector_cosine_ops);

-- ============================================================================
-- 4. Vector Similarity Search RPC Functions (Cosine Distance <=>)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.match_chunks(
    query_embedding VECTOR(768),
    match_count INT DEFAULT 6
)
RETURNS TABLE (
    id UUID,
    document_id UUID,
    text TEXT,
    page INT,
    similarity FLOAT
)
LANGUAGE SQL
STABLE
AS $$
    SELECT
        c.id,
        c.document_id,
        c.text,
        c.page,
        1 - (c.embedding <=> query_embedding) AS similarity
    FROM public.chunks c
    WHERE c.embedding IS NOT NULL
    ORDER BY c.embedding <=> query_embedding ASC
    LIMIT match_count;
$$;

CREATE OR REPLACE FUNCTION public.match_memory_cards(
    query_embedding VECTOR(768),
    match_count INT DEFAULT 6
)
RETURNS TABLE (
    id UUID,
    type TEXT,
    title TEXT,
    summary TEXT,
    reasoning TEXT,
    solution TEXT,
    people TEXT[],
    project TEXT,
    card_date DATE,
    status TEXT,
    source_chunk_id UUID,
    source_quote TEXT,
    similarity FLOAT
)
LANGUAGE SQL
STABLE
AS $$
    SELECT
        m.id,
        m.type,
        m.title,
        m.summary,
        m.reasoning,
        m.solution,
        m.people,
        m.project,
        m.card_date,
        m.status,
        m.source_chunk_id,
        m.source_quote,
        1 - (m.embedding <=> query_embedding) AS similarity
    FROM public.memory_cards m
    WHERE m.embedding IS NOT NULL
    ORDER BY m.embedding <=> query_embedding ASC
    LIMIT match_count;
$$;

-- ============================================================================
-- 5. Connected Sources & Workspace Isolation Extension (Migration 002)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.workspaces (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.workspace_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id TEXT NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL,
    email TEXT,
    role TEXT NOT NULL DEFAULT 'owner',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (workspace_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.integrations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    provider TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'disconnected',
    account_label TEXT,
    external_account_id TEXT,
    granted_scopes JSONB NOT NULL DEFAULT '[]'::jsonb,
    sync_config JSONB NOT NULL DEFAULT '{}'::jsonb,
    policy_status TEXT NOT NULL DEFAULT 'unknown',
    policy_message TEXT,
    last_error TEXT,
    last_synced_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (workspace_id, provider)
);

CREATE TABLE IF NOT EXISTS public.integration_credentials (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    integration_id UUID NOT NULL REFERENCES public.integrations(id) ON DELETE CASCADE,
    workspace_id TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    provider TEXT NOT NULL,
    encrypted_access_token TEXT,
    encrypted_refresh_token TEXT,
    token_type TEXT DEFAULT 'Bearer',
    expires_at TIMESTAMPTZ,
    scopes JSONB NOT NULL DEFAULT '[]'::jsonb,
    token_version INT NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (integration_id)
);

CREATE TABLE IF NOT EXISTS public.oauth_states (
    state TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    provider TEXT NOT NULL,
    code_verifier TEXT,
    redirect_after TEXT,
    scopes JSONB NOT NULL DEFAULT '[]'::jsonb,
    expires_at TIMESTAMPTZ NOT NULL,
    used BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.source_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    integration_id UUID REFERENCES public.integrations(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    external_id TEXT NOT NULL,
    thread_id TEXT,
    source_type TEXT NOT NULL,
    title TEXT,
    author TEXT,
    participants JSONB NOT NULL DEFAULT '[]'::jsonb,
    source_url TEXT,
    source_timestamp TIMESTAMPTZ,
    content_hash TEXT NOT NULL,
    raw_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    ingest_status TEXT NOT NULL DEFAULT 'pending',
    skip_reason TEXT,
    document_id UUID REFERENCES public.documents(id) ON DELETE SET NULL,
    visibility TEXT NOT NULL DEFAULT 'workspace',
    deleted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (integration_id, external_id)
);

CREATE TABLE IF NOT EXISTS public.sync_state (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    integration_id UUID NOT NULL REFERENCES public.integrations(id) ON DELETE CASCADE,
    workspace_id TEXT NOT NULL,
    provider TEXT NOT NULL,
    cursor_type TEXT,
    cursor_value TEXT,
    next_page_token TEXT,
    last_successful_sync_at TIMESTAMPTZ,
    last_attempted_sync_at TIMESTAMPTZ,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (integration_id)
);

CREATE TABLE IF NOT EXISTS public.sync_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    integration_id UUID NOT NULL REFERENCES public.integrations(id) ON DELETE CASCADE,
    workspace_id TEXT NOT NULL,
    provider TEXT NOT NULL,
    trigger_type TEXT NOT NULL DEFAULT 'manual',
    status TEXT NOT NULL DEFAULT 'queued',
    started_at TIMESTAMPTZ DEFAULT NOW(),
    finished_at TIMESTAMPTZ,
    heartbeat_at TIMESTAMPTZ DEFAULT NOW(),
    items_scanned INT NOT NULL DEFAULT 0,
    items_ingested INT NOT NULL DEFAULT 0,
    items_skipped INT NOT NULL DEFAULT 0,
    items_failed INT NOT NULL DEFAULT 0,
    cards_created INT NOT NULL DEFAULT 0,
    conflicts_detected INT NOT NULL DEFAULT 0,
    error_message TEXT,
    details JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.radar_alerts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id TEXT NOT NULL,
    owner_id TEXT,
    source_provider TEXT,
    source_record_id UUID REFERENCES public.source_records(id) ON DELETE SET NULL,
    related_card_id UUID REFERENCES public.memory_cards(id) ON DELETE CASCADE,
    trigger_type TEXT NOT NULL,
    severity TEXT NOT NULL DEFAULT 'medium',
    title TEXT NOT NULL,
    summary TEXT NOT NULL,
    reason TEXT,
    evidence_quote TEXT,
    confidence DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    dedupe_key TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    reviewed_at TIMESTAMPTZ,
    UNIQUE (workspace_id, dedupe_key)
);

ALTER TABLE public.documents
    ADD COLUMN IF NOT EXISTS workspace_id TEXT,
    ADD COLUMN IF NOT EXISTS owner_id TEXT,
    ADD COLUMN IF NOT EXISTS source_provider TEXT DEFAULT 'manual',
    ADD COLUMN IF NOT EXISTS source_record_id UUID,
    ADD COLUMN IF NOT EXISTS source_url TEXT,
    ADD COLUMN IF NOT EXISTS visibility TEXT DEFAULT 'workspace',
    ADD COLUMN IF NOT EXISTS ingested_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE public.chunks
    ADD COLUMN IF NOT EXISTS workspace_id TEXT,
    ADD COLUMN IF NOT EXISTS owner_id TEXT,
    ADD COLUMN IF NOT EXISTS source_provider TEXT DEFAULT 'manual',
    ADD COLUMN IF NOT EXISTS visibility TEXT DEFAULT 'workspace';

ALTER TABLE public.memory_cards
    ADD COLUMN IF NOT EXISTS workspace_id TEXT,
    ADD COLUMN IF NOT EXISTS owner_id TEXT,
    ADD COLUMN IF NOT EXISTS source_provider TEXT DEFAULT 'manual',
    ADD COLUMN IF NOT EXISTS source_record_id UUID,
    ADD COLUMN IF NOT EXISTS source_url TEXT,
    ADD COLUMN IF NOT EXISTS visibility TEXT DEFAULT 'workspace',
    ADD COLUMN IF NOT EXISTS event_timestamp TIMESTAMPTZ;

ALTER TABLE public.memory_links
    ADD COLUMN IF NOT EXISTS workspace_id TEXT,
    ADD COLUMN IF NOT EXISTS reason TEXT,
    ADD COLUMN IF NOT EXISTS confidence DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS source_provider_a TEXT,
    ADD COLUMN IF NOT EXISTS source_provider_b TEXT;

CREATE OR REPLACE FUNCTION public.match_chunks_scoped(
    query_embedding VECTOR(768),
    match_count INT DEFAULT 6,
    target_workspace_id TEXT DEFAULT NULL,
    include_legacy_public BOOLEAN DEFAULT FALSE,
    filter_source_provider TEXT DEFAULT NULL
)
RETURNS TABLE (
    id UUID,
    document_id UUID,
    text TEXT,
    page INT,
    workspace_id TEXT,
    source_provider TEXT,
    visibility TEXT,
    similarity FLOAT
)
LANGUAGE SQL
STABLE
AS $$
    SELECT
        c.id,
        c.document_id,
        c.text,
        c.page,
        c.workspace_id,
        c.source_provider,
        c.visibility,
        1 - (c.embedding <=> query_embedding) AS similarity
    FROM public.chunks c
    WHERE c.embedding IS NOT NULL
      AND (
          (target_workspace_id IS NOT NULL AND c.workspace_id = target_workspace_id)
          OR (include_legacy_public AND c.workspace_id IS NULL)
      )
      AND (filter_source_provider IS NULL OR c.source_provider = filter_source_provider)
    ORDER BY c.embedding <=> query_embedding ASC
    LIMIT match_count;
$$;

CREATE OR REPLACE FUNCTION public.match_memory_cards_scoped(
    query_embedding VECTOR(768),
    match_count INT DEFAULT 6,
    target_workspace_id TEXT DEFAULT NULL,
    include_legacy_public BOOLEAN DEFAULT FALSE,
    filter_source_provider TEXT DEFAULT NULL
)
RETURNS TABLE (
    id UUID,
    type TEXT,
    title TEXT,
    summary TEXT,
    reasoning TEXT,
    solution TEXT,
    people TEXT[],
    project TEXT,
    card_date DATE,
    status TEXT,
    source_chunk_id UUID,
    source_quote TEXT,
    workspace_id TEXT,
    source_provider TEXT,
    source_url TEXT,
    visibility TEXT,
    similarity FLOAT
)
LANGUAGE SQL
STABLE
AS $$
    SELECT
        m.id,
        m.type,
        m.title,
        m.summary,
        m.reasoning,
        m.solution,
        m.people,
        m.project,
        m.card_date,
        m.status,
        m.source_chunk_id,
        m.source_quote,
        m.workspace_id,
        m.source_provider,
        m.source_url,
        m.visibility,
        1 - (m.embedding <=> query_embedding) AS similarity
    FROM public.memory_cards m
    WHERE m.embedding IS NOT NULL
      AND (
          (target_workspace_id IS NOT NULL AND m.workspace_id = target_workspace_id)
          OR (include_legacy_public AND m.workspace_id IS NULL)
      )
      AND (filter_source_provider IS NULL OR m.source_provider = filter_source_provider)
    ORDER BY m.embedding <=> query_embedding ASC
    LIMIT match_count;
$$;

CREATE TABLE IF NOT EXISTS public.app_integrations (
    provider TEXT PRIMARY KEY,
    connected BOOLEAN NOT NULL DEFAULT FALSE,
    api_key TEXT,
    refresh_token TEXT,
    masked_key TEXT,
    account_email TEXT,
    synced_records INT NOT NULL DEFAULT 0,
    last_synced_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

REVOKE ALL ON TABLE public.integration_credentials FROM anon, authenticated;
REVOKE ALL ON TABLE public.oauth_states FROM anon, authenticated;

-- ============================================================================
-- 6. Permissions for Supabase service_role
-- ============================================================================

GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT ALL ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT ALL ON SEQUENCES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT EXECUTE ON FUNCTIONS TO service_role;

NOTIFY pgrst, 'reload schema';
