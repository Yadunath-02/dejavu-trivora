-- ============================================================================
-- DejaVu — Persistent Connected Apps Table (API Keys & Gmail OAuth Tokens)
-- ============================================================================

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

GRANT ALL PRIVILEGES ON TABLE public.app_integrations TO service_role;

NOTIFY pgrst, 'reload schema';
