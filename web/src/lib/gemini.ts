// Gemini is used ONLY for language work: summaries and answer phrasing.
// Supports comma-separated GEMINI_API_KEYS and automatic 429 model fallback.

const BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const MODEL_FALLBACKS = ["gemini-3.5-flash-lite", "gemini-2.5-flash-lite", "gemini-2.5-flash"];

function getApiKeys(): string[] {
  const raw = [process.env.GEMINI_API_KEYS || "", process.env.GEMINI_API_KEY || ""].join(",");
  const keys: string[] = [];
  for (const part of raw.split(",")) {
    const k = part.trim();
    if (k && !keys.includes(k)) keys.push(k);
  }
  return keys;
}

function getCandidateModels(): string[] {
  const primary = (process.env.GEMINI_MODEL || "").trim();
  const out: string[] = [];
  for (const m of [primary, ...MODEL_FALLBACKS]) {
    if (m && !out.includes(m)) out.push(m);
  }
  return out;
}

export function geminiEnabled() {
  return getApiKeys().length > 0;
}

export async function gemini(prompt: string, { maxTokens = 600 } = {}): Promise<string> {
  const keys = getApiKeys();
  if (!keys.length) throw new Error("GEMINI_API_KEY is not configured");
  const models = getCandidateModels();

  let lastErr: Error = new Error("Gemini request failed");
  for (const key of keys) {
    for (const model of models) {
      try {
        const res = await fetch(`${BASE}/${model}:generateContent`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": key },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.0, maxOutputTokens: maxTokens },
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          lastErr = new Error(`Gemini ${res.status}`);
          if (res.status === 429 || res.status === 404 || res.status >= 500) {
            continue;
          }
          throw lastErr;
        }
        const text = (data?.candidates?.[0]?.content?.parts ?? [])
          .map((p: { text?: string }) => p.text ?? "")
          .join("")
          .trim();
        if (text) return text;
      } catch (e) {
        lastErr = e instanceof Error ? e : new Error(String(e));
      }
    }
  }
  throw lastErr;
}

type Msg = { sender: string; sent_at: string | null; body: string; subject?: string | null };

export function formatForPrompt(msgs: Msg[]) {
  return msgs
    .map((m, i) => `[${i + 1}] ${m.sent_at ? new Date(m.sent_at).toISOString().slice(0, 16).replace("T", " ") : "?"} ${m.sender}: ${m.subject ? `(${m.subject}) ` : ""}${m.body.replace(/\s+/g, " ").slice(0, 500)}`)
    .join("\n");
}

export function summaryPrompt(topic: string, msgs: Msg[]) {
  return `You summarise a team's chat and email history for a memory app.
Topic: "${topic}"
Write 3-5 short bullet points covering what was discussed, decided, and still open, for this topic only.
After each bullet put the source numbers in square brackets like [2][5]. Use only the messages below. No intro line.

Messages:
${formatForPrompt(msgs)}`;
}

export function answerPrompt(question: string, msgs: Msg[]) {
  return `You are DejaVu, a team memory assistant. Answer the question using ONLY the numbered messages below.
Cite sources inline like [1][3]. If the messages don't contain the answer, say "I couldn't find that in the team's memory." Keep it under 120 words.

Question: ${question}

Messages:
${formatForPrompt(msgs)}`;
}
