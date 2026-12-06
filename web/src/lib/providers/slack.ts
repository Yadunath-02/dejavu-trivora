import type { SourceRecord } from "./types";

async function slack<T>(token: string, method: string, params: Record<string, string>): Promise<T> {
  const res = await fetch(`https://slack.com/api/${method}?${new URLSearchParams(params)}`, { headers: { Authorization: `Bearer ${token}` } });
  const data = await res.json();
  if (!data.ok) throw new Error(`Slack ${method}: ${data.error}`);
  return data as T;
}

type Msg = { ts: string; user?: string; text: string; subtype?: string };

// Latest messages from the listed channels, with real names instead of user ids.
export async function fetchSlack(token: string, channels: string, limit = 100): Promise<SourceRecord[]> {
  const ids = (channels ?? "").split(",").map((c) => c.trim()).filter(Boolean);
  if (!ids.length) throw new Error("Add at least one channel ID first.");
  const users = await slack<{ members: { id: string; real_name?: string; name: string }[] }>(token, "users.list", { limit: "500" });
  const name = new Map(users.members.map((u) => [u.id, u.real_name || u.name]));
  const out: SourceRecord[] = [];
  for (const ch of ids) {
    const h = await slack<{ messages: Msg[] }>(token, "conversations.history", { channel: ch, limit: String(limit) });
    for (const m of h.messages) {
      if (m.subtype || !m.text?.trim()) continue; // skip joins, bot notices
      out.push({
        externalId: `slack:${ch}:${m.ts}`, provider: "slack", sourceType: "chat_message", title: null,
        content: m.text.replace(/<@(\w+)>/g, (_, id) => `@${name.get(id) ?? id}`).slice(0, 4000),
        author: name.get(m.user ?? "") ?? m.user ?? "unknown", url: null,
        timestamp: new Date(Number(m.ts) * 1000).toISOString(),
      });
    }
  }
  return out;
}
