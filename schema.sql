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
-- 5. Permissions for Supabase service_role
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
