import type { SourceRecord } from "./types";
import { chunkText } from "../chunk";

// Notion pages shared with an internal integration (token starts with ntn_ or secret_).
const API = "https://api.notion.com/v1";

async function notion<T>(token: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${token}`, "Notion-Version": "2022-06-28", "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(res.status === 401 ? "Notion rejected the token. Check the integration secret." : `Notion ${res.status}: ${data?.message ?? res.statusText}`);
  return data as T;
}

type Rich = { plain_text: string }[];
type Page = { id: string; url: string; last_edited_time: string; created_by?: { id: string }; properties: Record<string, { type: string; title?: Rich }> };
type Block = { type: string; has_children?: boolean; [k: string]: unknown };

const TEXT_BLOCKS = ["paragraph", "heading_1", "heading_2", "heading_3", "bulleted_list_item", "numbered_list_item", "to_do", "quote", "callout", "toggle", "code"];

function blockText(b: Block) {
  if (!TEXT_BLOCKS.includes(b.type)) return "";
  const rich = ((b[b.type] as { rich_text?: Rich })?.rich_text ?? []).map((r) => r.plain_text).join("");
  if (!rich.trim()) return "";
  if (b.type.startsWith("heading")) return `\n${rich}`;
  if (b.type.endsWith("list_item")) return `- ${rich}`;
  if (b.type === "to_do") return `[${(b.to_do as { checked?: boolean })?.checked ? "x" : " "}] ${rich}`;
  return rich;
}

export async function fetchNotion(token: string, cfg: Record<string, string>): Promise<SourceRecord[]> {
  const query = (cfg.search ?? "").trim();
  const res = await notion<{ results: Page[] }>(token, "/search", {
    query, filter: { property: "object", value: "page" }, sort: { direction: "descending", timestamp: "last_edited_time" }, page_size: 15,
  });
  if (!res.results.length) throw new Error("No pages found. In Notion, open a page › ••• › Connections, and add your integration.");
  const names = new Map<string, string>();
  const out: SourceRecord[] = [];
  for (const p of res.results) {
    const titleProp = Object.values(p.properties ?? {}).find((v) => v.type === "title");
    const title = titleProp?.title?.map((t) => t.plain_text).join("") || "Untitled page";
    const blocks = await notion<{ results: Block[] }>(token, `/blocks/${p.id}/children?page_size=100`);
    const text = blocks.results.map(blockText).filter(Boolean).join("\n").trim();
    if (!text) continue;
    const uid = p.created_by?.id ?? "";
    if (uid && !names.has(uid)) {
      const u = await notion<{ name?: string }>(token, `/users/${uid}`).catch(() => ({ name: undefined }));
      names.set(uid, u.name ?? "Notion");
    }
    const parts = chunkText(text.slice(0, 40000));
    parts.forEach((c, i) => out.push({
      externalId: `notion:${p.id}:${p.last_edited_time}:${i}`, provider: "notion", sourceType: "page",
      title: parts.length > 1 ? `${title} (part ${i + 1})` : title, content: c, author: names.get(uid) ?? "Notion",
      url: p.url, timestamp: p.last_edited_time,
    }));
  }
  return out;
}
