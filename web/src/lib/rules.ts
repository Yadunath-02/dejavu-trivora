// Rule-based detectors (no AI): decisions, conflicts, and Echo Alerts (repeats of older discussions).
import { tokenize } from "./topics";

// ---------- Decision log ----------
const DECISION_RULES: { name: string; re: RegExp }[] = [
  { name: "decided", re: /\b(we('ve| have)?|ok|okay|so)?\s*decided\b|\bdecision\b/i },
  { name: "final", re: /\bfinal(i[sz]ed?)?\b(?!\s*(year|exam|round|run|review|demo))/i },
  { name: "agreed", re: /\bagreed\b|\bdeal\b(?!\s*with)/i },
  { name: "go with", re: /\b(let'?s|we('ll| will)?)\s+go\s+with\b|\b\w+\s+it is\b/i },
  { name: "we will use", re: /\bwe('ll| will| are going to)\s+use\b/i },
  { name: "confirmed", re: /\bconfirm(ed)?\b/i },
  { name: "approved", re: /\bapproved?\b/i },
];

export function detectDecision(text: string): string | null {
  for (const r of DECISION_RULES) if (r.re.test(text)) return r.name;
  return null;
}

// ---------- Conflict flags ----------
// A "slot" is something the team must pick one value for. If messages in the same topic
// name different values for the same slot, the topic is flagged as a possible conflict.
// GUESS: slot list tuned for a software project chat; extend as needed.
export const SLOTS: { slot: string; values: string[] }[] = [
  { slot: "Database", values: ["supabase", "firebase", "mongodb", "mysql", "postgres", "sqlite", "dynamodb"] },
  { slot: "Hosting", values: ["vercel", "render", "netlify", "heroku", "railway", "aws", "azure", "gcp"] },
  { slot: "Frontend framework", values: ["next.js", "nextjs", "react", "vue", "angular", "svelte", "flutter"] },
  { slot: "Backend", values: ["fastapi", "express", "django", "flask", "node", "spring"] },
  { slot: "AI model", values: ["gemini", "gpt", "openai", "claude", "llama", "mistral"] },
  { slot: "Login method", values: ["email password", "google sign in", "otp", "magic link", "github login"] },
];

const DATE_RE = /\b(\d{1,2})(st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/gi;
const norm = (v: string) => (v === "nextjs" ? "next.js" : v);

type Msg = { id: string; sender: string; sent_at: string | null; body: string; is_decision?: boolean };
export type Conflict = { slot: string; values: { value: string; sender: string; sent_at: string | null; message_id: string }[] };

// One value named -> that's the choice. Several -> take the first value right after a choice word
// ("we will use Firebase instead of Supabase" -> firebase). Otherwise it's a comparison -> ignore.
const CHOICE_CUE = /\b(use|using|with|decided|final|choose|chose|pick|picked|switch(ing)? to|go for)\b/g;
function pickChoice(t: string, values: string[]): string[] {
  const pos = values
    .map((v) => ({ v: norm(v), i: t.search(new RegExp(`(^|[^a-z])${v.replace(".", "\\.")}([^a-z]|$)`)) }))
    .filter((x) => x.i >= 0)
    .sort((a, b) => a.i - b.i);
  const uniq = [...new Map(pos.map((p) => [p.v, p])).values()];
  if (uniq.length <= 1) return uniq.map((p) => p.v);
  for (const cue of t.matchAll(CHOICE_CUE)) {
    const next = uniq.find((p) => p.i >= (cue.index ?? 0));
    if (next) return [next.v];
  }
  return [];
}

// Only decision-like messages count, so "Supabase or Firebase?" is not a conflict but
// "decided Supabase" vs a later "final: Firebase" is.
export function findConflict(msgs: Msg[]): Conflict | null {
  const decisions = msgs.filter((m) => m.is_decision ?? detectDecision(m.body));
  const checks = [...SLOTS, { slot: "Deadline", values: [] as string[] }];
  for (const { slot, values } of checks) {
    const seen = new Map<string, Conflict["values"][number]>();
    for (const m of decisions) {
      const t = m.body.toLowerCase();
      const found = slot === "Deadline"
        ? (/deadline|due|submission/.test(t) ? [...t.matchAll(DATE_RE)].map((x) => `${x[1]} ${x[3]}`) : [])
        : pickChoice(t, values);
      if (found.length === 1 && !seen.has(found[0])) {
        seen.set(found[0], { value: found[0], sender: m.sender, sent_at: m.sent_at, message_id: m.id });
      }
    }
    if (seen.size > 1) return { slot, values: [...seen.values()] };
  }
  return null;
}

// ---------- Echo Alerts ----------
// New message repeats an older one if they share >= 3 meaningful words and Jaccard >= 0.3.
export function findRepeats<T extends Msg & { source_id?: string }>(
  newMsgs: T[],
  oldMsgs: T[],
  { minShared = 3, minScore = 0.3, max = 20, minGapHours = 12 } = {},
) {
  const oldTok = oldMsgs.map((m) => ({ m, t: new Set(tokenize(m.body)) })).filter((x) => x.t.size >= 3);
  const out: { message: T; match: T; score: number; shared: string[] }[] = [];
  for (const n of newMsgs) {
    const nt = new Set(tokenize(n.body));
    if (nt.size < 3) continue;
    let best: { match: T; score: number; shared: string[] } | null = null;
    for (const o of oldTok) {
      if (o.m.id === n.id) continue;
      // the older message must be at least minGapHours earlier (so normal back-and-forth isn't flagged)
      if (n.sent_at && o.m.sent_at && new Date(n.sent_at).getTime() - new Date(o.m.sent_at).getTime() < minGapHours * 3600_000) continue;
      const shared = [...nt].filter((w) => o.t.has(w));
      if (shared.length < minShared) continue;
      const score = shared.length / (nt.size + o.t.size - shared.length);
      if (score >= minScore && (!best || score > best.score)) best = { match: o.m, score, shared };
    }
    if (best) out.push({ message: n, ...best });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, max);
}
