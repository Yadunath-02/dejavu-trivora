import { NextResponse } from "next/server";
import { supabaseAsUser } from "./supabase";
import type { SupabaseClient, User } from "@supabase/supabase-js";

export type Ctx = { db: SupabaseClient; user: User };

// Every API route: read the caller's Supabase token, act as them (RLS applies).
export async function withUser(req: Request): Promise<Ctx | NextResponse> {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const db = supabaseAsUser(token);
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) return NextResponse.json({ error: "Session expired, sign in again" }, { status: 401 });
  return { db, user: data.user };
}

// RLS already hides other teams' rows; this gives a clear 403 instead of empty results.
export async function requireMember(db: SupabaseClient, teamId: string | undefined) {
  if (!teamId) return NextResponse.json({ error: "teamId is required" }, { status: 400 });
  const { data } = await db.from("teams").select("id").eq("id", teamId).maybeSingle();
  return data ? null : NextResponse.json({ error: "You are not a member of this team" }, { status: 403 });
}

export function fail(e: unknown, status = 500) {
  const msg = e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : String(e);
  return NextResponse.json({ error: msg }, { status });
}

// load every message of a team with its source kind (demo scale: a few thousand rows)
export async function loadTeamMessages(db: SupabaseClient, teamId: string) {
  const rows: MessageRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from("messages")
      .select("id, sender, sender_tag, sent_at, subject, body, url, source_id, is_decision, sources(kind, name)")
      .eq("team_id", teamId)
      .order("sent_at", { ascending: true })
      .range(from, from + 999);
    if (error) throw error;
    for (const r of data ?? []) {
      const s = (Array.isArray(r.sources) ? r.sources[0] : r.sources) as { kind: string; name: string } | null;
      rows.push({ ...r, source_kind: s?.kind ?? "", source_name: s?.name ?? "" } as MessageRow);
    }
    if (!data || data.length < 1000) break;
  }
  return rows;
}

export type MessageRow = {
  id: string;
  sender: string;
  sender_tag: string;
  sent_at: string | null;
  subject: string | null;
  body: string;
  url?: string | null;
  source_id: string;
  is_decision: boolean;
  source_kind: string;
  source_name: string;
};
