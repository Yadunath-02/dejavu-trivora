import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_TOPICS, discoverTopics, matchTopics } from "./topics";
import { loadTeamMessages } from "./server";
import { findConflict } from "./rules";

// Re-tag every team message against the team's topic keywords (rule-based).
// First run seeds DEFAULT_TOPICS + up to 5 discovered topics from frequent words.
export async function rebuildTopics(db: SupabaseClient, teamId: string) {
  const msgs = await loadTeamMessages(db, teamId);
  const res = await db.from("topics").select("id, name, keywords").eq("team_id", teamId);
  if (res.error) throw res.error;
  let topics = res.data;

  if (!topics?.length && msgs.length) {
    const seeds = [...DEFAULT_TOPICS, ...discoverTopics(msgs.map((m) => `${m.subject ?? ""} ${m.body}`), DEFAULT_TOPICS)];
    const ins = await db
      .from("topics")
      .insert(seeds.map((s) => ({ team_id: teamId, name: s.name, keywords: s.keywords })))
      .select("id, name, keywords");
    if (ins.error) throw ins.error;
    topics = ins.data;
  }
  topics = topics ?? [];

  const links: { message_id: string; topic_id: string; team_id: string; matched_keywords: string[] }[] = [];
  const stats = new Map<string, { n: number; first: string | null; last: string | null }>();
  const byTopic = new Map<string, typeof msgs>();
  for (const m of msgs) {
    for (const { topic, matched } of matchTopics(`${m.subject ?? ""} ${m.body}`, topics)) {
      links.push({ message_id: m.id, topic_id: topic.id, team_id: teamId, matched_keywords: matched });
      const s = stats.get(topic.id) ?? { n: 0, first: null, last: null };
      s.n++;
      if (m.sent_at && (!s.first || m.sent_at < s.first)) s.first = m.sent_at;
      if (m.sent_at && (!s.last || m.sent_at > s.last)) s.last = m.sent_at;
      stats.set(topic.id, s);
      byTopic.set(topic.id, [...(byTopic.get(topic.id) ?? []), m]);
    }
  }

  const del = await db.from("message_topics").delete().eq("team_id", teamId);
  if (del.error) throw del.error;
  for (let i = 0; i < links.length; i += 500) {
    const r = await db.from("message_topics").insert(links.slice(i, i + 500));
    if (r.error) throw r.error;
  }
  await Promise.all(
    topics.map((t) => {
      const s = stats.get(t.id) ?? { n: 0, first: null, last: null };
      const conflict = findConflict(byTopic.get(t.id) ?? []);
      return db.from("topics").update({ message_count: s.n, first_seen: s.first, last_seen: s.last, conflict }).eq("id", t.id);
    }),
  );
  return { messages: msgs.length, topics: topics.length, links: links.length };
}
