import { NextResponse } from "next/server";
import { withUser, requireMember, fail, loadTeamMessages, MessageRow } from "@/lib/server";
import { parseQuery, applyFilters, rankByTerms } from "@/lib/query";
import { gemini, geminiEnabled, answerPrompt } from "@/lib/gemini";
import { keywordRegex, extractiveSummary } from "@/lib/topics";
import { summarizeTopic } from "@/lib/summarize";

type Cite = Pick<MessageRow, "id" | "sender" | "sender_tag" | "sent_at" | "subject" | "body" | "url" | "source_kind" | "source_name"> & {
  n: number; hits: string[]; score: number;
};

const cite = (rows: (MessageRow & { hits?: string[]; score?: number })[]): Cite[] =>
  rows.map((r, i) => ({
    n: i + 1, id: r.id, sender: r.sender, sender_tag: r.sender_tag, sent_at: r.sent_at, subject: r.subject,
    body: r.body, url: r.url ?? null, source_kind: r.source_kind, source_name: r.source_name, hits: r.hits ?? [], score: r.score ?? 0,
  }));

function isStructuredFilterQuery(text: string): boolean {
  const s = text.trim();
  if (/(?:^|\s)(?:from|tag|source|after|before):/i.test(s)) return true;
  if (/"[^"]+"/.test(s)) return true;
  if (/^(?:summary of|find)\b/i.test(s)) return true;
  return false;
}

// POST { teamId, message } -> { reply, meta: { mode, citations, why } }
export async function POST(req: Request) {
  const ctx = await withUser(req);
  if (ctx instanceof NextResponse) return ctx;
  try {
    const { teamId, message, history } = await req.json();
    const denied = await requireMember(ctx.db, teamId);
    if (denied) return denied;
    if (!teamId || !message?.trim()) return fail("Empty message", 400);

    // Forward natural-language questions directly to FastAPI POST /chat
    if (!isStructuredFilterQuery(message)) {
      try {
        const backendUrl = (
          process.env.BACKEND_URL ||
          process.env.NEXT_PUBLIC_BACKEND_URL ||
          "http://127.0.0.1:8000"
        ).replace(/\/+$/, "");
        const bRes = await fetch(`${backendUrl}/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            question: message,
            session_id: teamId,
            team_id: teamId,
            history: Array.isArray(history) ? history : undefined,
          }),
        });
        if (bRes.ok) {
          const b = await bRes.json();
          const bCites: Cite[] = (b.citations ?? []).map((c: { ref?: number; doc_title?: string; quote?: string; source_provider?: string; source_type?: string; source_url?: string; similarity?: number; sender?: string | null; date?: string | null }) => ({
            n: c.ref ?? 1,
            id: `${c.doc_title || "doc"}-${c.ref ?? 1}`,
            sender: c.sender || c.doc_title || c.source_provider || "Document",
            sender_tag: "",
            sent_at: c.date || null,
            subject: c.doc_title || null,
            body: c.quote || "",
            url: c.source_url ?? null,
            source_kind: c.source_provider || c.source_type || "",
            source_name: c.doc_title || "Knowledge Base",
            hits: [],
            score: c.similarity ?? 1,
          }));
          const meta = {
            mode: b.evidence_status || "answer",
            citations: bCites,
            why: b.confidence_note || "",
            suggestions: b.suggestions ?? b.suggested_followups ?? [],
          };
          await ctx.db.from("chat_messages").insert({ team_id: teamId, role: "user", content: message });
          await ctx.db.from("chat_messages").insert({ team_id: teamId, role: "assistant", content: b.answer, meta });
          return NextResponse.json({ reply: b.answer, meta });
        }
      } catch {
        // Fall through gracefully to local Supabase search if FastAPI is offline
      }
    }

    const q = parseQuery(message);
    await ctx.db.from("chat_messages").insert({ team_id: teamId, role: "user", content: message });

    let reply = "";
    let citations: Cite[] = [];
    let why = "";

    if (q.mode === "summary") {
      const { data: topics } = await ctx.db.from("topics").select("id, name, keywords, summary, message_count").eq("team_id", teamId);
      const t = (topics ?? []).find((t) =>
        q.text && (t.name.toLowerCase().includes(q.text.toLowerCase()) ||
          t.keywords.some((k: string) => keywordRegex(k).test(q.text.toLowerCase()) || q.terms.includes(k))));
      if (t) {
        const s = await summarizeTopic(ctx.db, teamId, t.id);
        reply = `**${t.name}** (${t.message_count} messages)\n\n${s.summary}`;
        citations = s.sources.map((m) => ({ ...m, sender_tag: "", source_kind: "", source_name: "", hits: [], score: 0 }));
        why = `Rule: your message starts with a summary word, and "${q.text}" matched the topic "${t.name}" (keywords: ${t.keywords.join(", ")}). Summary written by ${s.engine === "gemini" ? "Gemini from the numbered messages" : "the rule-based extractor"}.`;
      } else {
        const list = (topics ?? []).filter((t) => t.message_count > 0).sort((a, b) => b.message_count - a.message_count);
        reply = list.length
          ? `Overview of ${list.length} topics:\n\n` + list.map((t) => `• **${t.name}** (${t.message_count}): ${(t.summary ?? "no summary yet, open the topic to generate one").split("\n").slice(0, 2).join(" ").slice(0, 220)}`).join("\n")
          : "No topics yet. Upload a WhatsApp chat or import Gmail first.";
        why = q.text ? `No topic matched "${q.text}", so here is the overview of all topics.` : "Rule: summary request without a topic, so all topics are listed by message count.";
      }
    } else {
      const all = applyFilters(await loadTeamMessages(ctx.db, teamId), q.filters);
      const ranked = rankByTerms(all, q.terms);
      const filterText = Object.entries(q.filters).map(([k, v]) => `${k}:${v}`).join(" ");

      if (q.mode === "search") {
        const top = ranked.slice(0, 25);
        citations = cite(top);
        reply = top.length
          ? `Found ${ranked.length} message${ranked.length === 1 ? "" : "s"} for ${q.terms.map((t) => `"${t}"`).join(", ") || "your filters"}${filterText ? ` (${filterText})` : ""}. Newest and best matches first.`
          : `No messages found for ${q.terms.map((t) => `"${t}"`).join(", ")}${filterText ? ` with ${filterText}` : ""}.`;
        why = `Keyword search (no AI): looked for ${q.terms.join(", ") || "anything"} in ${all.length} messages${filterText ? ` after filters ${filterText}` : ""}; ranked by number of matching keywords, then by date.`;
      } else {
        const top = ranked.slice(0, 12);
        citations = cite(top);
        if (!top.length) {
          reply = "I couldn't find that in the team's memory. Try a keyword search like `find supabase`.";
          why = `None of the words ${q.terms.join(", ")} appear in the team's messages.`;
        } else if (geminiEnabled()) {
          try {
            reply = await gemini(answerPrompt(message, top));
          } catch {
            reply = extractiveSummary(top, q.terms, 4);
          }
          why = `Retrieved the ${top.length} best matches for ${q.terms.join(", ")}.`;
        } else {
          reply = extractiveSummary(top, q.terms, 4);
          why = `No Gemini key set, so these are the top keyword matches for ${q.terms.join(", ")}.`;
        }
      }
    }

    const meta = { mode: q.mode, citations, why, terms: q.terms, filters: q.filters };
    await ctx.db.from("chat_messages").insert({ team_id: teamId, role: "assistant", content: reply, meta });
    return NextResponse.json({ reply, meta });
  } catch (e) {
    return fail(e);
  }
}
