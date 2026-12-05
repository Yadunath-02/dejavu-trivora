-- ============================================================================
-- DejaVu — Connected Organizational Memory System
-- Migration 002: Workspace Auth, Integrations, Encrypted Credentials,
--                Source Records, Sync State/Jobs, Proactive Radar Alerts,
--                and Workspace-Scoped Vector Retrieval (additive & idempotent)
-- ============================================================================

-- 1. Workspaces & Membership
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

CREATE INDEX IF NOT EXISTS workspace_members_user_idx
    ON public.workspace_members (user_id);

-- 2. Integrations (No secrets stored here!)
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

CREATE INDEX IF NOT EXISTS integrations_workspace_provider_idx
    ON public.integrations (workspace_id, provider);

-- 3. Backend-only Encrypted OAuth Credentials (AEAD Fernet ciphertext)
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

-- 4. Short-lived OAuth PKCE & CSRF State Store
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

CREATE INDEX IF NOT EXISTS oauth_states_expires_idx
    ON public.oauth_states (expires_at);

-- 5. External Source Records (Deduplication, Deletion & Traceability)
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

CREATE INDEX IF NOT EXISTS source_records_workspace_provider_idx
    ON public.source_records (workspace_id, provider, source_timestamp DESC);

-- 6. Sync State & Checkpoints (Updated only after durable commit)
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

-- 7. Persistent Sync Jobs (Render-safe progress & stale lock recovery)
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

CREATE INDEX IF NOT EXISTS sync_jobs_workspace_started_idx
    ON public.sync_jobs (workspace_id, started_at DESC);

-- 8. Proactive Radar Alerts (Deduplicated, Cooldown-Aware, Dismissible)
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

CREATE INDEX IF NOT EXISTS radar_alerts_workspace_status_idx
    ON public.radar_alerts (workspace_id, status, created_at DESC);

-- 9. Additive Columns on Existing Tables (Preserving Existing Records!)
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

CREATE INDEX IF NOT EXISTS documents_workspace_provider_idx
    ON public.documents (workspace_id, source_provider);

CREATE INDEX IF NOT EXISTS memory_cards_workspace_provider_idx
    ON public.memory_cards (workspace_id, source_provider);

-- 10. Workspace-Scoped Vector Search RPCs (Preserving VECTOR(768) & existing RPCs)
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

-- 11. Strict Role Grants (Secrets Isolated to service_role only)
REVOKE ALL ON TABLE public.integration_credentials FROM anon, authenticated;
REVOKE ALL ON TABLE public.oauth_states FROM anon, authenticated;

GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;

NOTIFY pgrst, 'reload schema';
