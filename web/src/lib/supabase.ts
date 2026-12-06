import { createClient, SupabaseClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

export const supabaseConfigured = Boolean(url && anon);

let browserClient: SupabaseClient | null = null;

// Browser client: holds the signed-in session. All reads/writes go through Row Level Security.
export function supabaseBrowser(): SupabaseClient {
  if (!browserClient) {
    browserClient = createClient(url || "http://localhost", anon || "missing-key", {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    });
  }
  return browserClient;
}

// Server client for API routes: acts as the calling user (their access token), so RLS still applies.
export function supabaseAsUser(accessToken: string): SupabaseClient {
  return createClient(url, anon, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
