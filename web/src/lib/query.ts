// Rule-based intent detection and filter parsing for the Ask Echo chat. No AI.
//
// Modes:
//   summary : "summary of deployment", "summarize gmail", "tl;dr", "overall summary"
//   search  : "find supabase", "search \"redirect uri\" from:Kiran source:whatsapp after:2026-12-03"
//   answer  : anything else -> top matching messages are sent to Gemini to phrase a cited answer
//
// Filters (work in search and answer modes):
//   from:<name>   tag:client|dev|other   source:whatsapp|gmail   after:YYYY-MM-DD   before:YYYY-MM-DD

import { tokenize } from "./topics";

export type Filters = {
  from?: string;
  tag?: string;
  source?: string;
  after?: string;
  before?: string;
};

export type ParsedQuery = {
  mode: "summary" | "search" | "answer";
  terms: string[];    // keywords / phrases to look for
  filters: Filters;
  text: string;       // query without filters
};

const SUMMARY_RE = /^(summary|summari[sz]e|summarise|recap|tl;?dr|overview|give me (a )?summary|what('s| is) the summary)\b(\s+(of|about|on|for))?/i;
const SEARCH_RE = /^(find|search|keyword|look up|lookup|show( me)?( messages)?( about| with| for)?)\b:?/i;

export function parseQuery(input: string): ParsedQuery {
  let text = input.trim();
  const filters: Filters = {};
  text = text.replace(/\b(from|tag|source|after|before):("[^"]+"|\S+)/gi, (_, k: string, v: string) => {
    filters[k.toLowerCase() as keyof Filters] = v.replace(/"/g, "");
    return " ";
  }).replace(/\s+/g, " ").trim();

  let mode: ParsedQuery["mode"] = "answer";
  if (SUMMARY_RE.test(text)) { mode = "summary"; text = text.replace(SUMMARY_RE, "").trim(); }
  else if (SEARCH_RE.test(text)) { mode = "search"; text = text.replace(SEARCH_RE, "").trim(); }
  else if (/^".+"$/.test(text) || (text.split(" ").length <= 2 && !text.endsWith("?") && text.length > 0)) mode = "search";

  const phrases = [...text.matchAll(/"([^"]+)"/g)].map((m) => m[1].toLowerCase());
  const rest = text.replace(/"[^"]+"/g, " ");
  const terms = [...phrases, ...tokenize(rest)];
  return { mode, terms: [...new Set(terms)], filters, text: text.replace(/[?"]/g, "").trim() };
}

type Row = { sender: string; sender_tag: string; sent_at: string | null; body: string; subject?: string | null; source_kind?: string };

export function applyFilters<T extends Row>(rows: T[], f: Filters): T[] {
  return rows.filter((r) => {
    if (f.from && !r.sender.toLowerCase().includes(f.from.toLowerCase())) return false;
    if (f.tag && r.sender_tag.toLowerCase() !== f.tag.toLowerCase()) return false;
    if (f.source && r.source_kind !== f.source.toLowerCase()) return false;
    if (f.after && r.sent_at && r.sent_at < new Date(f.after).toISOString()) return false;
    if (f.before && r.sent_at && r.sent_at >= new Date(new Date(f.before).getTime() + 86400000).toISOString()) return false;
    return true;
  });
}

// Simple keyword score: phrase hits count double, newer messages win ties.
export function rankByTerms<T extends Row>(rows: T[], terms: string[]): (T & { score: number; hits: string[] })[] {
  if (!terms.length) return rows.map((r) => ({ ...r, score: 0, hits: [] }));
  return rows
    .map((r) => {
      const text = `${r.subject ?? ""} ${r.body}`.toLowerCase();
      const hits = terms.filter((t) => text.includes(t));
      const score = hits.reduce((s, t) => s + (t.includes(" ") ? 2 : 1), 0);
      return { ...r, score, hits };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || (b.sent_at ?? "").localeCompare(a.sent_at ?? ""));
}
