import type { SupabaseClient } from "@supabase/supabase-js";
import { gemini, geminiEnabled, summaryPrompt } from "./gemini";
import { extractiveSummary } from "./topics";

export async function summarizeTopic(db: SupabaseClient, teamId: string, topicId: string) {
  const { data: topic, error } = await db.from("topics").select("id, name, keywords").eq("id", topicId).eq("team_id", teamId).single();
  if (error) throw error;
  const { data: links, error: e2 } = await db
    .from("message_topics")
    .select("messages(id, sender, sent_at, subject, body)")
    .eq("topic_id", topicId)
    .limit(400);
  if (e2) throw e2;
  type M = { id: string; sender: string; sent_at: string | null; subject: string | null; body: string };
  const msgs = (links ?? [])
    .map((l) => (Array.isArray(l.messages) ? l.messages[0] : l.messages) as M)
    .filter(Boolean)
    .sort((a, b) => (a.sent_at ?? "").localeCompare(b.sent_at ?? ""))
    .slice(-60); // newest 60 keeps the prompt small
  if (!msgs.length) return { summary: "No messages in this topic yet.", engine: "rules", sources: [] };

  let summary: string;
  let engine = "gemini";
  if (geminiEnabled()) {
    try {
      summary = await gemini(summaryPrompt(topic.name, msgs));
    } catch (e) {
      summary = extractiveSummary(msgs, topic.keywords) + `\n\n(Gemini unavailable: ${(e as Error).message})`;
      engine = "rules";
    }
  } else {
    summary = extractiveSummary(msgs, topic.keywords);
    engine = "rules";
  }
  await db.from("topics").update({ summary, summary_updated_at: new Date().toISOString() }).eq("id", topicId);
  return { summary, engine, sources: msgs.map((m, i) => ({ n: i + 1, ...m })) };
}
