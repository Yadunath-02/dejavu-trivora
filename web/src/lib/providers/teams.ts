import type { SourceRecord } from "./types";

// Microsoft Teams channel messages via Microsoft Graph with a delegated access token
// (Graph Explorer works for a demo). Needs Team.ReadBasic.All, Channel.ReadBasic.All and ChannelMessage.Read.All.
const GRAPH = "https://graph.microsoft.com/v1.0";

async function graph<T>(token: string, path: string): Promise<T> {
  const res = await fetch(path.startsWith("http") ? path : `${GRAPH}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) throw new Error("Microsoft rejected the token. It may have expired (about an hour). Paste a fresh one.");
    throw new Error(`Microsoft Graph ${res.status}: ${data?.error?.message ?? res.statusText}`);
  }
  return data as T;
}

type Msg = {
  id: string; createdDateTime: string; webUrl?: string; subject?: string | null; messageType?: string; deletedDateTime?: string | null;
  from?: { user?: { displayName?: string } | null; application?: { displayName?: string } | null } | null;
  body?: { content?: string; contentType?: string };
};

const strip = (html: string) => html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n").replace(/<[^>]+>/g, "")
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();

export async function fetchTeams(token: string, cfg: Record<string, string>): Promise<SourceRecord[]> {
  let pairs: { team: string; channel: string; label: string }[] = [];
  const teamId = (cfg.teamId ?? "").trim();
  const channelIds = (cfg.channelIds ?? "").split(",").map((c) => c.trim()).filter(Boolean);
  if (teamId && channelIds.length) {
    pairs = channelIds.map((c) => ({ team: teamId, channel: c, label: "" }));
  } else {
    // no ids given: use the first channels of the teams this user belongs to
    const teams = teamId ? [{ id: teamId, displayName: "" }] : (await graph<{ value: { id: string; displayName: string }[] }>(token, "/me/joinedTeams")).value.slice(0, 3);
    for (const t of teams) {
      const ch = await graph<{ value: { id: string; displayName: string }[] }>(token, `/teams/${t.id}/channels`);
      for (const c of ch.value.slice(0, 3)) pairs.push({ team: t.id, channel: c.id, label: `${t.displayName} › ${c.displayName}` });
    }
  }
  if (!pairs.length) throw new Error("No Teams channels found for this account.");
  const out: SourceRecord[] = [];
  for (const p of pairs) {
    const { value } = await graph<{ value: Msg[] }>(token, `/teams/${p.team}/channels/${encodeURIComponent(p.channel)}/messages?$top=50`);
    for (const m of value) {
      if (m.deletedDateTime || (m.messageType && m.messageType !== "message")) continue;
      const text = m.body?.contentType === "html" ? strip(m.body?.content ?? "") : (m.body?.content ?? "").trim();
      if (!text) continue;
      out.push({
        externalId: `microsoft_teams:${p.channel}:${m.id}`, provider: "microsoft_teams", sourceType: "chat_message",
        title: m.subject || p.label || null, content: text.slice(0, 4000),
        author: m.from?.user?.displayName || m.from?.application?.displayName || "Teams", url: m.webUrl ?? null, timestamp: m.createdDateTime,
      });
    }
  }
  return out;
}
