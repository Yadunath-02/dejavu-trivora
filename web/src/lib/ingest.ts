import type { SupabaseClient } from "@supabase/supabase-js";
import { detectDecision, findRepeats } from "./rules";
import { rebuildTopics } from "./rebuild";
import { loadTeamMessages } from "./server";

export type NewMessage = {
  sender: string;
  sender_tag: string;
  sent_at: string | null;
  body: string;
  subject?: string | null;
  external_id?: string | null;
  url?: string | null;
};

// Shared import pipeline for every connector:
// 1) rule-based decision detection  2) one-transaction insert (one revertible commit)
// 3) re-tag topics + conflict flags  4) Echo Alerts for content that repeats older messages
export async function ingestMessages(
  db: SupabaseClient,
  teamId: string,
  kind: string,
  name: string,
  meta: Record<string, unknown>,
  rows: NewMessage[],
) {
  const payload = rows.map((r) => {
    const rule = detectDecision(`${r.subject ?? ""} ${r.body}`);
    return { ...r, is_decision: Boolean(rule), decision_rule: rule };
  });
  const { data: sourceId, error } = await db.rpc("ingest_source", {
    p_team: teamId, p_kind: kind, p_name: name, p_meta: meta, p_messages: payload,
  });
  if (error) throw error;

  const topics = await rebuildTopics(db, teamId);

  return finishImport(db, teamId, sourceId as string, rows.length, payload.filter((p) => p.is_decision).length, topics);
}

// shared tail: Echo Alerts for the new messages of a source (optionally only ids created after `since`)
export async function finishImport(
  db: SupabaseClient, teamId: string, sourceId: string, requested: number, decisions: number,
  topics: Awaited<ReturnType<typeof rebuildTopics>>, onlyIds?: string[],
) {
  const all = await loadTeamMessages(db, teamId);
  const fresh = all.filter((m) => m.source_id === sourceId && (!onlyIds || onlyIds.includes(m.id)));
  const repeats = findRepeats(fresh, all);
  if (repeats.length) {
    const ins = await db.from("alerts").insert(
      repeats.map((r) => ({
        team_id: teamId, message_id: r.message.id, matched_message_id: r.match.id,
        score: Number(r.score.toFixed(3)), shared_terms: r.shared,
      })),
    );
    if (ins.error) throw ins.error;
  }
  return {
    sourceId,
    imported: fresh.length,
    duplicatesSkipped: Math.max(0, requested - fresh.length),
    decisions,
    alerts: repeats.map((r) => ({
      message: { sender: r.message.sender, sent_at: r.message.sent_at, body: r.message.body },
      match: { sender: r.match.sender, sent_at: r.match.sent_at, body: r.match.body, source: r.match.source_name },
      shared: r.shared,
    })),
    topics,
  };
}
