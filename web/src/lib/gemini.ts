// Gemini is used ONLY for basic language work: summaries and answer phrasing.
// Everything else (parsing, tagging, topics, search) is rule-based.
// Key is read from GEMINI_API_KEY in .env.local (server only, never sent to the browser).

const BASE = "https://generativelanguage.googleapis.com/v1beta/models";

export function geminiEnabled() {
  return Boolean(process.env.GEMINI_API_KEY);
}

export async function gemini(prompt: string, { maxTokens = 600 } = {}): Promise<string> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY is not set");
  // GUESS: "gemini-flash-latest" always points to the newest Flash model. Pin one (e.g. gemini-2.5-flash) via GEMINI_MODEL if you prefer.
  const model = process.env.GEMINI_MODEL || "gemini-flash-latest";
  const res = await fetch(`${BASE}/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.2, maxOutputTokens: maxTokens },
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${data?.error?.message ?? "request failed"}`);
  const text = (data?.candidates?.[0]?.content?.parts ?? [])
    .map((p: { text?: string }) => p.text ?? "")
    .join("")
    .trim();
  if (!text) throw new Error("Gemini returned no text");
  return text;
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
  return `You are Echo, a team memory assistant. Answer the question using ONLY the numbered messages below.
Cite sources inline like [1][3]. If the messages don't contain the answer, say "I couldn't find that in the team's memory." Keep it under 120 words.

Question: ${question}

Messages:
${formatForPrompt(msgs)}`;
}
