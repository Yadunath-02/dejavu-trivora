"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, ExternalLink, Send } from "lucide-react";
import Logo from "./Logo";
import PageHeader from "./PageHeader";
import SourceBadge from "./SourceBadge";
import { api, fmtTime } from "@/lib/client";
import {
  appendChatSessionMessages,
  askBackendChat,
  createChatSession,
  fetchChatSession,
  type BackendCitation,
} from "@/lib/backend";

type Cite = {
  n: number;
  id: string;
  sender: string;
  sender_tag: string;
  sent_at: string | null;
  subject: string | null;
  body: string;
  url?: string | null;
  source_kind?: string;
  source_name: string;
  hits: string[];
  score: number;
};

type Meta = {
  mode: string;
  citations: Cite[];
  why: string;
  suggestions?: string[];
  terms?: string[];
  filters?: Record<string, string>;
};

type Turn = {
  id: string;
  role: "user" | "assistant";
  content: string;
  meta?: Meta;
  created_at: string;
};

function isStructuredFilterQuery(text: string): boolean {
  const s = text.trim();
  if (/(?:^|\s)(?:from|tag|source|after|before):/i.test(s)) return true;
  if (/"[^"]+"/.test(s)) return true;
  if (/^(?:summary of|find)\b/i.test(s)) return true;
  return false;
}

function mapBackendCitations(citations: BackendCitation[] = []): Cite[] {
  return citations.map((c) => ({
    n: c.ref,
    id: `${c.doc_title}-${c.ref}`,
    sender: c.sender || c.doc_title || c.source_provider || "Document",
    sender_tag: "",
    sent_at: c.date || null,
    subject: c.doc_title || (c.page ? `Page ${c.page}` : null),
    body: c.quote || "",
    url: c.source_url ?? null,
    source_kind: c.source_provider || c.source_type || undefined,
    source_name: c.doc_title || "Knowledge Base",
    hits: [],
    score: c.similarity ?? 1,
  }));
}

function fmtCitationDate(val: string | null | undefined): string {
  if (!val || val === "N/A") return "";
  const parsed = new Date(val);
  if (Number.isNaN(parsed.getTime())) return val;
  return fmtTime(val);
}

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const tokenRe = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^)]+\)|\[\d+\])/g;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const tok = match[0];
    if (tok.startsWith("**") && tok.endsWith("**")) {
      parts.push(<strong key={key++} className="font-semibold text-zinc-950">{tok.slice(2, -2)}</strong>);
    } else if (tok.startsWith("*") && tok.endsWith("*")) {
      parts.push(<em key={key++} className="italic">{tok.slice(1, -1)}</em>);
    } else if (tok.startsWith("`") && tok.endsWith("`")) {
      parts.push(
        <code key={key++} className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[12.5px] text-zinc-800">
          {tok.slice(1, -1)}
        </code>
      );
    } else if (tok.startsWith("[") && tok.includes("](")) {
      const splitIdx = tok.indexOf("](");
      const label = tok.slice(1, splitIdx);
      const href = tok.slice(splitIdx + 2, -1);
      parts.push(
        <a
          key={key++}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-accent underline underline-offset-2 hover:opacity-80"
        >
          {label}
        </a>
      );
    } else if (/^\[\d+\]$/.test(tok)) {
      parts.push(
        <sup
          key={key++}
          className="ml-0.5 inline-flex items-center rounded bg-zinc-100 px-1.5 py-px font-mono text-[11.5px] font-semibold text-[#52525B]"
        >
          {tok}
        </sup>
      );
    } else {
      parts.push(tok);
    }
    lastIndex = tokenRe.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

function RichMarkdown({ content }: { content: string }) {
  const lines = content.split(/\r?\n/);
  const blocks: React.ReactNode[] = [];
  let listItems: string[] = [];
  let listOrdered = false;
  let quoteLines: string[] = [];
  let blockKey = 0;

  const flushList = () => {
    if (!listItems.length) return;
    const Tag = listOrdered ? "ol" : "ul";
    blocks.push(
      <Tag
        key={blockKey++}
        className={`my-3 space-y-2.5 pl-5 text-[15.5px] leading-[1.68] text-[#1C1C1E] ${
          listOrdered ? "list-decimal" : "list-disc"
        }`}
      >
        {listItems.map((item, idx) => (
          <li key={idx}>{renderInlineMarkdown(item)}</li>
        ))}
      </Tag>
    );
    listItems = [];
  };

  const flushQuote = () => {
    if (!quoteLines.length) return;
    blocks.push(
      <blockquote
        key={blockKey++}
        className="my-3 rounded-r-xl border-l-2 border-accent/50 bg-[#FAFAFA] px-3.5 py-2.5 text-[14.5px] leading-[1.6] text-[#52525B]"
      >
        {quoteLines.map((q, idx) => (
          <p key={idx} className={idx > 0 ? "mt-1" : ""}>
            {renderInlineMarkdown(q)}
          </p>
        ))}
      </blockquote>
    );
    quoteLines = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    const trimmed = line.trim();

    if (!trimmed) {
      flushList();
      flushQuote();
      continue;
    }

    if (trimmed.startsWith("### ")) {
      flushList();
      flushQuote();
      blocks.push(
        <h3 key={blockKey++} className="mt-4 mb-1.5 text-[15.5px] font-semibold text-[#111111] first:mt-0">
          {renderInlineMarkdown(trimmed.slice(4))}
        </h3>
      );
      continue;
    }

    if (trimmed.startsWith("## ")) {
      flushList();
      flushQuote();
      blocks.push(
        <h2 key={blockKey++} className="mt-4 mb-1.5 text-[17px] font-semibold text-[#111111] first:mt-0">
          {renderInlineMarkdown(trimmed.slice(3))}
        </h2>
      );
      continue;
    }

    if (trimmed.startsWith("# ")) {
      flushList();
      flushQuote();
      blocks.push(
        <h2 key={blockKey++} className="mt-4 mb-1.5 text-[18px] font-semibold text-[#111111] first:mt-0">
          {renderInlineMarkdown(trimmed.slice(2))}
        </h2>
      );
      continue;
    }

    if (trimmed.startsWith("> ")) {
      flushList();
      quoteLines.push(trimmed.slice(2));
      continue;
    }

    const ulMatch = /^(?:[-*•])\s+(.+)$/.exec(trimmed);
    if (ulMatch) {
      flushQuote();
      if (listItems.length && listOrdered) flushList();
      listOrdered = false;
      listItems.push(ulMatch[1]);
      continue;
    }

    const olMatch = /^\d+\.\s+(.+)$/.exec(trimmed);
    if (olMatch) {
      flushQuote();
      if (listItems.length && !listOrdered) flushList();
      listOrdered = true;
      listItems.push(olMatch[1]);
      continue;
    }

    flushList();
    flushQuote();
    blocks.push(
      <p key={blockKey++} className="my-2.5 text-[15.5px] leading-[1.68] text-[#1C1C1E] first:mt-0 last:mb-0">
        {renderInlineMarkdown(trimmed)}
      </p>
    );
  }

  flushList();
  flushQuote();

  return <div className="space-y-2.5">{blocks}</div>;
}

export default function AskEcho({
  teamId,
  sessionId,
  onSessionCreated,
  onSessionsChanged,
}: {
  teamId: string;
  sessionId: string | null;
  onSessionCreated?: (id: string) => void;
  onSessionsChanged?: () => void;
}) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [loadingSession, setLoadingSession] = useState(false);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const skipNextLoadRef = useRef<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const prefill = new URLSearchParams(window.location.search).get("prefill");
    if (prefill && prefill.trim()) {
      setQ(prefill);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, []);

  useEffect(() => {
    if (!sessionId) {
      setTurns([]);
      setLoadingSession(false);
      return;
    }
    if (skipNextLoadRef.current === sessionId) {
      skipNextLoadRef.current = null;
      return;
    }
    let cancelled = false;
    setLoadingSession(true);
    fetchChatSession(sessionId)
      .then((sess) => {
        if (cancelled) return;
        const mapped: Turn[] = (sess.messages ?? []).map((m, idx) => ({
          id: `${sessionId}-${idx}`,
          role: m.role,
          content: m.content,
          created_at: m.timestamp || sess.updated_at || sess.created_at,
          meta:
            m.role === "assistant"
              ? {
                  mode: m.mode || "answer",
                  citations: mapBackendCitations(m.citations ?? []),
                  why: m.why || "",
                }
              : undefined,
        }));
        setTurns(mapped);
      })
      .catch(() => {
        if (!cancelled) setTurns([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingSession(false);
      });
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth" });
  }, [turns]);

  async function ask(text: string) {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    setQ("");
    const recentHistory = turns.slice(-12).map((t) => ({ role: t.role, content: t.content }));
    const now = new Date().toISOString();
    setTurns((t) => [...t, { id: `u${now}`, role: "user", content: trimmed, created_at: now }]);
    setBusy(true);

    try {
      let activeSessionId = sessionId;
      if (isStructuredFilterQuery(trimmed)) {
        if (!activeSessionId) {
          try {
            const created = await createChatSession(teamId);
            activeSessionId = created.id;
            skipNextLoadRef.current = activeSessionId;
            onSessionCreated?.(activeSessionId);
          } catch {
            // Backend offline fallback still works without persistence
          }
        }
        const r = await api<{ reply: string; meta: Meta }>("/api/chat", {
          teamId,
          message: trimmed,
          history: recentHistory,
        });
        setTurns((t) => [
          ...t,
          { id: `a${Date.now()}`, role: "assistant", content: r.reply, meta: r.meta, created_at: new Date().toISOString() },
        ]);
        if (activeSessionId) {
          await appendChatSessionMessages(
            activeSessionId,
            [
              { role: "user", content: trimmed },
              {
                role: "assistant",
                content: r.reply,
                mode: r.meta?.mode,
                why: r.meta?.why,
                citations: (r.meta?.citations ?? []).map((c) => ({
                  ref: c.n,
                  doc_title: c.source_name || c.sender,
                  quote: c.body,
                  source_provider: c.source_kind ?? null,
                  source_url: c.url ?? null,
                  similarity: c.score,
                })),
              },
            ],
            teamId,
            trimmed
          ).catch(() => {});
          onSessionsChanged?.();
        }
      } else {
        try {
          const b = await askBackendChat({
            question: trimmed,
            session_id: activeSessionId ?? undefined,
            team_id: teamId,
            history: recentHistory,
          });
          if (b.session_id && b.session_id !== activeSessionId) {
            skipNextLoadRef.current = b.session_id;
            onSessionCreated?.(b.session_id);
          }
          const citations = mapBackendCitations(b.citations ?? []);
          const whyParts = [b.confidence_note, b.proactive_insight].filter(Boolean);
          const meta: Meta = {
            mode: b.evidence_status || "answer",
            citations,
            why: whyParts.join(" — ") || "Answered using Hybrid NLP retrieval across synced memory.",
            suggestions: (b.suggestions ?? b.suggested_followups ?? []).slice(0, 2),
          };
          const replyText = b.answer;
          setTurns((t) => [
            ...t,
            { id: `a${Date.now()}`, role: "assistant", content: replyText, meta, created_at: new Date().toISOString() },
          ]);
          onSessionsChanged?.();
        } catch {
          const r = await api<{ reply: string; meta: Meta }>("/api/chat", {
            teamId,
            message: trimmed,
            history: recentHistory,
          });
          setTurns((t) => [
            ...t,
            { id: `a${Date.now()}`, role: "assistant", content: r.reply, meta: r.meta, created_at: new Date().toISOString() },
          ]);
        }
      }
    } catch (e) {
      setTurns((t) => [
        ...t,
        {
          id: `e${Date.now()}`,
          role: "assistant",
          content: `Something went wrong: ${(e as Error).message}`,
          created_at: new Date().toISOString(),
        },
      ]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Ask DejaVu" />

      <div className="min-h-0 w-full flex-1 overflow-y-auto">
        <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-6 py-6">
          {loadingSession ? (
            <div className="flex flex-1 items-center justify-center text-[15px] text-[#52525B]">Loading conversation…</div>
          ) : !turns.length ? (
            <div className="flex flex-1 flex-col items-center justify-center px-4 text-center">
              <div className="mb-4 rounded-2xl border border-[#E5E5EA] bg-white p-3.5 shadow-xs">
                <Logo size={40} />
              </div>
              <h2 className="text-[22px] font-semibold tracking-[-0.02em] text-[#111111]">
                Ask anything about your team&apos;s memory
              </h2>
            </div>
          ) : (
            <div className="space-y-6">
              {turns.map((t, idx) => (
                <TurnView
                  key={t.id}
                  t={t}
                  isLatest={idx === turns.length - 1 && !busy}
                  onFollowup={(nextQ) => ask(nextQ)}
                />
              ))}
              {busy && <p className="text-[14.5px] font-medium text-[#52525B]">DejaVu is thinking…</p>}
              <div ref={end} />
            </div>
          )}
        </div>
      </div>

      <div className="w-full shrink-0 bg-[#FAFAFA] px-6 pb-5 pt-2">
        <form onSubmit={(e) => { e.preventDefault(); ask(q); }} className="mx-auto flex w-full max-w-3xl gap-2.5">
          <label htmlFor="ask" className="sr-only">Ask DejaVu</label>
          <input
            ref={inputRef}
            id="ask"
            className="input min-h-[48px] text-[15px]"
            placeholder="Ask anything about your team's memory…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <button className="btn-primary min-h-[48px] px-5 text-[14.5px]" disabled={busy || !q.trim()}>
            <Send className="h-4 w-4" />
            <span>Ask</span>
          </button>
        </form>
      </div>
    </div>
  );
}

function TurnView({
  t,
  isLatest = false,
  onFollowup,
}: {
  t: Turn;
  isLatest?: boolean;
  onFollowup?: (q: string) => void;
}) {
  const [why, setWhy] = useState(false);
  const [copied, setCopied] = useState(false);

  if (t.role === "user") {
    return (
      <div className="ml-auto w-fit max-w-[80%] rounded-2xl rounded-br-sm bg-[#111111] px-4 py-3 text-[15.5px] leading-[1.65] text-white">
        {t.content}
      </div>
    );
  }

  const cites = t.meta?.citations ?? [];
  const suggestions = t.meta?.suggestions ?? [];

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(t.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  }

  return (
    <div className="card max-w-[92%] px-5 py-4.5">
      <RichMarkdown content={t.content} />

      <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-[#E5E5EA] pt-3 text-[13px] font-medium text-[#52525B]">
        <span className="tabular-nums">{fmtTime(t.created_at)}</span>
        <button
          type="button"
          onClick={handleCopy}
          title="Copy response"
          aria-label="Copy response"
          className="inline-flex items-center gap-1 rounded-lg p-1.5 text-[#52525B] transition hover:bg-zinc-100 hover:text-[#111111]"
        >
          {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
        </button>

        {cites.length > 0 && (
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            {cites.map((c) =>
              c.url ? (
                <a
                  key={`chip-${c.id}-${c.n}`}
                  href={c.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={`${c.source_name || c.sender}${c.sent_at ? ` · ${fmtCitationDate(c.sent_at)}` : ""}`}
                  className="inline-flex max-w-[200px] items-center gap-1.5 rounded-full border border-[#E5E5EA] bg-[#FAFAFA] px-2.5 py-1 text-[13px] font-medium text-[#52525B] transition hover:border-accent/40 hover:bg-accent/5 hover:text-accent"
                >
                  <span className="font-mono font-semibold text-accent">[{c.n}]</span>
                  <span className="truncate">{c.source_name || c.sender}</span>
                  <ExternalLink className="h-3 w-3 shrink-0" />
                </a>
              ) : (
                <button
                  key={`chip-${c.id}-${c.n}`}
                  type="button"
                  onClick={() => setWhy((v) => !v)}
                  title={`${c.source_name || c.sender}${c.sent_at ? ` · ${fmtCitationDate(c.sent_at)}` : ""}`}
                  className="inline-flex max-w-[200px] items-center gap-1.5 rounded-full border border-[#E5E5EA] bg-[#FAFAFA] px-2.5 py-1 text-[13px] font-medium text-[#52525B] transition hover:border-accent/40 hover:bg-accent/5 hover:text-accent"
                >
                  <span className="font-mono font-semibold text-accent">[{c.n}]</span>
                  <span className="truncate">{c.source_name || c.sender}</span>
                </button>
              )
            )}
            <button
              type="button"
              onClick={() => setWhy(!why)}
              aria-expanded={why}
              className="ml-1 text-[13px] font-medium text-[#52525B] hover:text-accent hover:underline"
            >
              {why ? "Hide" : "Details"}
            </button>
          </div>
        )}
      </div>

      {isLatest && suggestions.length > 0 && onFollowup && (
        <div className="mt-3.5 flex flex-wrap gap-2">
          {suggestions.slice(0, 2).map((s, idx) => (
            <button
              key={`sug-${idx}`}
              type="button"
              onClick={() => onFollowup(s)}
              className="rounded-full border border-[#E5E5EA] bg-[#FAFAFA] px-3.5 py-1.5 text-left text-[13.5px] font-medium text-[#111111] transition hover:border-zinc-400 hover:bg-white"
            >
              {s}
            </button>
          ))}
        </div>
      )}

      {why && cites.length > 0 && (
        <div className="mt-3.5 space-y-2.5">
          {t.meta?.why && <p className="rounded-xl bg-[#FAFAFA] p-3.5 text-[13.5px] leading-[1.5] text-[#52525B]">{t.meta.why}</p>}
          {cites.map((c) => (
            <div key={c.id + c.n} className="rounded-2xl border border-[#E5E5EA] bg-[#FAFAFA] p-4 text-[13.5px]">
              <div className="mb-1.5 flex flex-wrap items-center gap-2">
                <span className="font-mono font-semibold text-accent">[{c.n}]</span>
                <b className="text-[#111111]">{c.sender}</b>
                {c.source_kind && <SourceBadge kind={c.source_kind} url={c.url} size="sm" />}
                {c.sender_tag && <span className={`chip tag-${c.sender_tag}`}>{c.sender_tag}</span>}
                <span className="ml-auto tabular-nums text-[13px] font-medium text-[#52525B]">{fmtCitationDate(c.sent_at)}</span>
              </div>
              {c.subject && <div className="mb-1 font-semibold text-[#111111]">{c.subject}</div>}
              <div className="whitespace-pre-wrap leading-[1.6] text-[#1C1C1E]">{c.body.slice(0, 400)}</div>
              <div className="mt-2 flex items-center justify-between gap-2 text-[13px] text-[#52525B]">
                <span>
                  {c.source_name && <>from {c.source_name} · </>}
                  {c.hits?.length ? <>matched: {c.hits.join(", ")}</> : null}
                </span>
                {c.url && (
                  <a
                    href={c.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex shrink-0 items-center gap-1 font-medium text-accent hover:underline"
                  >
                    Open source <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
