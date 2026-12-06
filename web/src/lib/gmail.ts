// Gmail API import (read-only). Needs an OAuth access token with scope
// https://www.googleapis.com/auth/gmail.readonly — from "Connect Gmail" (Google sign-in via Supabase)
// or pasted from Google OAuth Playground for a quick demo.

const API = "https://gmail.googleapis.com/gmail/v1/users/me";

type Part = { mimeType?: string; body?: { data?: string }; parts?: Part[] };
type GmailMsg = {
  id: string;
  internalDate?: string;
  snippet?: string;
  payload?: Part & { headers?: { name: string; value: string }[] };
};

function b64url(data: string) {
  return Buffer.from(data.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
}

function findText(p: Part | undefined, mime: string): string | null {
  if (!p) return null;
  if (p.mimeType === mime && p.body?.data) return b64url(p.body.data);
  for (const c of p.parts ?? []) {
    const t = findText(c, mime);
    if (t) return t;
  }
  return null;
}

// rule-based cleanup: drop quoted replies and signatures
export function cleanEmailBody(text: string) {
  const lines: string[] = [];
  for (const l of text.replace(/\r/g, "").split("\n")) {
    if (/^On .+wrote:$/.test(l.trim()) || /^-{2,}\s*$/.test(l) || /^_{5,}/.test(l) || /^From: /.test(l)) break;
    if (l.trim().startsWith(">")) continue;
    lines.push(l);
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

async function g<T>(token: string, path: string): Promise<T> {
  const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message ?? res.statusText;
    throw new Error(res.status === 401 ? `Gmail token expired or invalid (${msg}). Reconnect Gmail.` : `Gmail ${res.status}: ${msg}`);
  }
  return data as T;
}

export async function fetchGmail(token: string, query: string, max: number) {
  const list = await g<{ messages?: { id: string }[] }>(
    token,
    `/messages?maxResults=${Math.min(Math.max(max, 1), 100)}&q=${encodeURIComponent(query)}`,
  );
  const ids = (list.messages ?? []).map((m) => m.id);
  const out: { id: string; from: string; subject: string; sentAt: string | null; body: string }[] = [];
  for (let i = 0; i < ids.length; i += 10) {
    const batch = await Promise.all(ids.slice(i, i + 10).map((id) => g<GmailMsg>(token, `/messages/${id}?format=full`)));
    for (const m of batch) {
      const h = (n: string) => m.payload?.headers?.find((x) => x.name.toLowerCase() === n)?.value ?? "";
      const plain = findText(m.payload, "text/plain");
      const html = plain ? null : findText(m.payload, "text/html");
      const raw = plain ?? (html ? html.replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ") : m.snippet ?? "");
      out.push({
        id: m.id,
        from: h("from"),
        subject: h("subject"),
        sentAt: m.internalDate ? new Date(Number(m.internalDate)).toISOString() : null,
        body: cleanEmailBody(raw).slice(0, 4000) || m.snippet || "",
      });
    }
  }
  return out;
}
