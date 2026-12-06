// Rule-based topic engine (no AI).
// A topic = a name + a keyword list. A message belongs to every topic whose keywords it contains.
// Members can edit keywords in the app; the defaults below are a starting guess for a
// hackathon product-planning chat. Unknown frequent words become "suggested" topics.

export type TopicRule = { name: string; keywords: string[] };

// GUESS: starter topics for a team chat about building Project Echo. Edit freely.
export const DEFAULT_TOPICS: TopicRule[] = [
  { name: "Login & Auth", keywords: ["login", "signin", "sign in", "signup", "sign up", "auth", "password", "otp", "supabase auth"] },
  { name: "Teams & Access", keywords: ["team", "join code", "invite", "member", "role", "access", "permission", "folder"] },
  { name: "Gmail & Connectors", keywords: ["gmail", "email", "mail", "api", "api key", "google", "connector", "oauth", "notion", "slack", "drive", "integration"] },
  { name: "WhatsApp Import", keywords: ["whatsapp", "export chat", "chat export", "group chat", "txt file"] },
  { name: "Graph & Summary Map", keywords: ["graph", "map", "tree", "node", "visual", "chart", "summary map", "mind map"] },
  { name: "AI & Gemini", keywords: ["gemini", "ai", "llm", "model", "prompt", "summary", "summarise", "summarize", "embedding"] },
  { name: "Search & Chat", keywords: ["search", "keyword", "ask echo", "chatbot", "query", "question", "answer", "filter"] },
  { name: "Frontend & UI", keywords: ["frontend", "ui", "ux", "design", "figma", "react", "next.js", "nextjs", "page", "button", "color", "colour", "theme"] },
  { name: "Backend & Database", keywords: ["backend", "database", "db", "postgres", "supabase", "table", "schema", "server", "fastapi", "pgvector"] },
  { name: "Deployment", keywords: ["deploy", "deployment", "vercel", "render", "hosting", "domain", "live link", "cloud"] },
  { name: "Deadline & Tasks", keywords: ["deadline", "submit", "submission", "tomorrow", "tonight", "today", "task", "todo", "assign", "plan", "timeline"] },
  { name: "Demo & Pitch", keywords: ["demo", "pitch", "judges", "presentation", "ppt", "slides", "video", "hackathon", "trivora"] },
  { name: "Decisions", keywords: ["decided", "decision", "final", "finalise", "finalize", "agreed", "let's go with", "lets go with", "we will use", "confirm"] },
  { name: "Bugs & Issues", keywords: ["bug", "error", "issue", "crash", "broken", "not working", "fix", "failed"] },
];

export const STOPWORDS = new Set(
  (
    "a an the and or but if then so to of in on at for from by with about as is are was were be been being am do does did doing have has had having " +
    "i me my we our you your he she it they them their this that these those there here what which who whom whose when where why how " +
    "not no yes ok okay k kk hmm haha hahaha lol bro da dei machan guys yeah ya yep nope pls plz please thanks thank thx " +
    "can could will would shall should may might must just also too very really much more most some any all each every " +
    "up down out over under again further once only own same than now get got go going gonna wanna like one two " +
    "its it's im i'm dont don't cant can't wont won't didnt didn't isnt isn't thats that's lets let's ill i'll ive i've " +
    "message deleted media omitted null edited na la ah oh ohh hi hello hey sure fine good nice cool done send sent ki hai ka ke ko se aur bhi " +
    "use used using add added later need needs want make made take think idea first after before time right left work works " +
    "project see look looks know new old way thing things something yes sir maam bhai tomorrow's still even well back put keep try"
  ).split(/\s+/),
);

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// whole word / phrase, allowing simple plural and verb endings ("deploy" matches "deployed")
export function keywordRegex(kw: string): RegExp {
  const k = escapeRe(kw.trim().toLowerCase()).replace(/\s+/g, "\\s+");
  const suffix = kw.trim().length >= 4 ? "(s|es|ed|d|ing)?" : "s?";
  return new RegExp(`(^|[^a-z0-9])${k}${suffix}(?=$|[^a-z0-9])`, "i");
}

export function matchTopics<T extends { id: string; keywords: string[] }>(
  text: string,
  topics: T[],
): { topic: T; matched: string[] }[] {
  const lower = text.toLowerCase();
  const out: { topic: T; matched: string[] }[] = [];
  for (const t of topics) {
    const matched = t.keywords.filter((k) => k.trim() && keywordRegex(k).test(lower));
    if (matched.length) out.push({ topic: t, matched });
  }
  return out;
}

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, " ")
    .split(/[^a-z0-9.#+]+/)
    .map((w) => w.replace(/^\.+|\.+$/g, ""))
    .filter((w) => w.length > 2 && !STOPWORDS.has(w) && !/^\d+$/.test(w));
}

// Frequent words that no topic covers -> suggested new topics.
export function discoverTopics(
  texts: string[],
  existing: TopicRule[],
  { minMessages = 4, limit = 3 } = {},
): TopicRule[] {
  const covered = existing.flatMap((t) => t.keywords.map((k) => k.toLowerCase()));
  const isCovered = (w: string) => covered.some((k) => k === w || keywordRegex(k).test(w));
  const docFreq = new Map<string, number>();
  for (const t of texts) {
    for (const w of new Set(tokenize(t))) docFreq.set(w, (docFreq.get(w) ?? 0) + 1);
  }
  return [...docFreq.entries()]
    .filter(([w, n]) => n >= minMessages && !isCovered(w))
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([w]) => ({ name: w.charAt(0).toUpperCase() + w.slice(1), keywords: [w] }));
}

// Extractive fallback summary used when no Gemini key is set:
// picks the messages that hit the most keywords, newest first.
export function extractiveSummary(
  msgs: { sender: string; body: string; sent_at: string | null }[],
  keywords: string[],
  max = 4,
): string {
  const scored = msgs.map((m) => ({
    m,
    s: keywords.filter((k) => keywordRegex(k).test(m.body.toLowerCase())).length + Math.min(m.body.length, 200) / 400,
  }));
  scored.sort((a, b) => b.s - a.s);
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const { m } of scored) {
    const cleanBody = m.body.replace(/\s+/g, " ").trim();
    const dedupeKey = `${m.sender.toLowerCase()}:${cleanBody.slice(0, 100).toLowerCase()}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    const datePart = m.sent_at ? `${m.sent_at.slice(0, 10)} · ` : "";
    lines.push(`• ${datePart}${m.sender}: ${cleanBody.slice(0, 180)}`);
    if (lines.length >= max) break;
  }
  return lines.join("\n");
}
