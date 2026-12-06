# DejaVu — Single-Project Vercel Deployment Guide

Deploy **DejaVu** (`web/` Next.js + `backend/` FastAPI) as **ONE single Vercel project** on a single shared domain using **Vercel Services** (`vercel.json` at the repo root).

All FastAPI routes are exposed automatically under **`/svc/api/*`**, while Next.js handles **`/*`** and server-side `/api/*` routes—zero CORS issues and zero extra backend domain configuration required.

---

## Step 1 — Prepare Supabase Tables (Recommended)

Run this lightweight SQL snippet in **Supabase → SQL Editor** so connector credentials, sub-app toggles, custom connectors, and chat history persist reliably across serverless invocations:

```sql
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

CREATE TABLE IF NOT EXISTS public.app_state (
    key TEXT PRIMARY KEY,
    value JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.chat_sessions (
    id TEXT PRIMARY KEY,
    team_id TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL DEFAULT 'New Chat',
    messages JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

GRANT ALL PRIVILEGES ON TABLE public.app_integrations TO service_role;
GRANT ALL PRIVILEGES ON TABLE public.app_state TO service_role;
GRANT ALL PRIVILEGES ON TABLE public.chat_sessions TO service_role;

NOTIFY pgrst, 'reload schema';
```

*(Ensure `schema.sql` and `migrations/*.sql` have also been run in your Supabase project.)*

---

## Step 2 — Import as ONE Project on Vercel

1. In the **Vercel Dashboard**, click **Add New → Project** and import your GitHub repository.
2. **Keep Root Directory as repo root (`./`)** — do **not** point it to `web/` or `backend/`.
   - Vercel automatically reads the root `vercel.json` and provisions both the **`frontend`** (Next.js) and **`backend`** (`main:app` FastAPI) services on one shared URL (`https://<your-app>.vercel.app`), injecting `BACKEND_URL` automatically via service bindings.

---

## Step 3 — Paste Environment Variables Once

Add the following variables under **Project Settings → Environment Variables**:

| Variable | Value / Notes |
|---|---|
| `DEJAVU_ENV` | `production` |
| `GEMINI_API_KEY` | Your Gemini API key |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` |
| `GEMINI_EMBED_MODEL` | `gemini-embedding-2` |
| `SUPABASE_URL` | `https://<your-project>.supabase.co` |
| `SUPABASE_KEY` | Your Supabase `service_role` key (for backend) |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://<your-project>.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Your Supabase public anon key |
| `AUTH_SESSION_SECRET` | Random 32+ char string |
| `CONNECTOR_SECRET` | Random 32+ char string (for Next.js connector encryption) |
| `INTEGRATION_TOKEN_ENCRYPTION_KEY` | Optional 44-char Fernet key (encrypts stored OAuth/API tokens) |
| `GOOGLE_OAUTH_CLIENT_ID` | Google Cloud OAuth Client ID *(optional)* |
| `GOOGLE_OAUTH_CLIENT_SECRET` | Google Cloud OAuth Client Secret *(optional)* |
| `GITHUB_OAUTH_CLIENT_ID` | GitHub OAuth Client ID *(optional)* |
| `GITHUB_OAUTH_CLIENT_SECRET` | GitHub OAuth Client Secret *(optional)* |

> **Do NOT set `NEXT_PUBLIC_BACKEND_URL` in production.** In browser builds, `web/src/lib/backend.ts` automatically routes requests to same-origin `/svc/api`, and server-side routes use Vercel's injected `BACKEND_URL` service binding.
> **Optional:** `APP_URL` is auto-detected from Vercel's `VERCEL_PROJECT_PRODUCTION_URL` / `VERCEL_URL`—set `APP_URL=https://<your-app>.vercel.app` only if using a custom domain.

Click **Deploy** and note your deployed URL: `https://<your-app>.vercel.app`.

---

## Step 4 — Update Google & GitHub OAuth Callback URLs

Update your OAuth apps with the single-domain `/svc/api` callback paths:

1. **Google Cloud Console → APIs & Services → Credentials → OAuth 2.0 Client IDs → Authorized redirect URIs:**
   - `https://<your-app>.vercel.app/svc/api/integrations/gmail/callback`
   - `https://<your-app>.vercel.app/svc/api/integrations/google_drive/callback`
   - `https://<your-app>.vercel.app/svc/api/integrations/google_calendar/callback`
2. **GitHub → Settings → Developer settings → OAuth Apps:**
   - **Homepage URL:** `https://<your-app>.vercel.app`
   - **Authorization callback URL:** `https://<your-app>.vercel.app/svc/api/integrations/github/callback`

---

## Step 5 — Verify Health & Live Flows

1. **Test the FastAPI backend health endpoint:**
   ```bash
   curl https://<your-app>.vercel.app/svc/api/health
   ```
   Expected (`200 OK`):
   ```json
   {
     "status": "ok",
     "service": "dejavu-backend",
     "model": "gemini-3.5-flash-lite",
     "embed_model": "gemini-embedding-2",
     "supabase_configured": true,
     "gemini_configured": true
   }
   ```
2. Open `https://<your-app>.vercel.app/login`, sign in, and verify:
   - Uploading `web/sample-data/*` in **Ingest** updates **Memory Map**.
   - Connecting **Google Workspace** / **GitHub** (or configuring **Slack** / **Linear** / **Notion**) under **Connectors** persists across page reloads.
   - Asking *"Which connectors are connected?"* in **Ask DejaVu** hits `/svc/api/chat` and returns live status.
