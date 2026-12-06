"use client";

import { useEffect, useRef, useState } from "react";
import { ExternalLink, PanelRightClose, PanelRightOpen, Send } from "lucide-react";
import Logo from "./Logo";
import PageHeader from "./PageHeader";
import SourceBadge from "./SourceBadge";
import { api, fmtTime } from "@/lib/client";
import { downloadText } from "@/lib/export";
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
        <code key={key++} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[13px] text-zinc-800">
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
        <span
          key={key++}
          className="mx-0.5 inline-flex items-center rounded bg-accent/10 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-accent"
        >
          {tok}
        </span>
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
        className={`my-2 space-y-1.5 pl-5 text-[15px] leading-relaxed text-zinc-900 ${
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
        className="my-2.5 border-l-2 border-accent/50 bg-slate-50/70 px-3 py-2 text-[14px] leading-relaxed text-slate-700"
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
        <h3 key={blockKey++} className="mt-4 mb-1.5 text-[15px] font-semibold text-zinc-950 first:mt-0">
          {renderInlineMarkdown(trimmed.slice(4))}
        </h3>
      );
      continue;
    }

    if (trimmed.startsWith("## ")) {
      flushList();
      flushQuote();
      blocks.push(
        <h2 key={blockKey++} className="mt-4 mb-1.5 text-[16px] font-semibold text-zinc-950 first:mt-0">
          {renderInlineMarkdown(trimmed.slice(3))}
        </h2>
      );
      continue;
    }

    if (trimmed.startsWith("# ")) {
      flushList();
      flushQuote();
      blocks.push(
        <h2 key={blockKey++} className="mt-4 mb-1.5 text-[17px] font-bold text-zinc-950 first:mt-0">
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
      <p key={blockKey++} className="my-1.5 text-[15px] leading-relaxed text-zinc-900 first:mt-0 last:mb-0">
        {renderInlineMarkdown(trimmed)}
      </p>
    );
  }

  flushList();
  flushQuote();

  return <div className="space-y-0.5">{blocks}</div>;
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
  const [showFilters, setShowFilters] = useState(true);
  const end = useRef<HTMLDivElement>(null);
  const skipNextLoadRef = useRef<string | null>(null);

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
        const r = await api<{ reply: string; meta: Meta }>("/api/chat", { teamId, message: trimmed });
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
          };
          const replyText =
            b.proactive_insight && !b.answer.includes(b.proactive_insight)
              ? `${b.answer}\n\nNote: ${b.proactive_insight}`
              : b.answer;
          setTurns((t) => [
            ...t,
            { id: `a${Date.now()}`, role: "assistant", content: replyText, meta, created_at: new Date().toISOString() },
          ]);
          onSessionsChanged?.();
        } catch {
          const r = await api<{ reply: string; meta: Meta }>("/api/chat", { teamId, message: trimmed });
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
      <PageHeader
        title="Ask DejaVu"
        actions={
          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            className="btn-ghost btn-sm"
            title={showFilters ? "Hide filters panel" : "Show filters panel"}
            aria-expanded={showFilters}
          >
            {showFilters ? <PanelRightClose className="h-4 w-4" /> : <PanelRightOpen className="h-4 w-4" />}
            <span className="hidden sm:inline">Filters</span>
          </button>
        }
      />

      <div className={`grid min-h-0 flex-1 ${showFilters ? "lg:grid-cols-[minmax(0,1fr)_300px]" : ""}`}>
        <div className="flex min-h-0 flex-col p-6">
          <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col min-h-0">
            <div className="flex-1 space-y-5 overflow-y-auto pb-4">
              {loadingSession ? (
                <div className="flex h-full items-center justify-center text-sm text-slate-600">Loading conversation…</div>
              ) : !turns.length ? (
                <div className="flex h-full flex-col items-center justify-center text-center px-4">
                  <div className="mb-4 rounded-2xl border border-zinc-200/80 bg-white p-3.5 shadow-xs">
                    <Logo size={40} />
                  </div>
                  <h2 className="text-xl font-semibold tracking-tight text-zinc-900">
                    Ask anything about your team&apos;s memory
                  </h2>
                </div>
              ) : (
                turns.map((t) => <TurnView key={t.id} t={t} />)
              )}
              {busy && <p className="text-sm font-medium text-slate-600">DejaVu is looking…</p>}
              <div ref={end} />
            </div>

            <form onSubmit={(e) => { e.preventDefault(); ask(q); }} className="flex gap-2.5 pt-3">
              <label htmlFor="ask" className="sr-only">Ask DejaVu</label>
              <input
                id="ask"
                className="input min-h-[44px]"
                placeholder="Ask about your team's memory…"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
              <button className="btn-primary min-h-[44px] px-5" disabled={busy || !q.trim()}>
                <Send className="h-4 w-4" />
                <span>Ask</span>
              </button>
            </form>
          </div>
        </div>

        {showFilters && (
          <aside className="hidden min-h-0 overflow-y-auto border-l border-zinc-200 bg-white p-6 lg:block">
            <h2 className="text-sm font-semibold text-zinc-950">Filters</h2>
            <dl className="mt-3.5 space-y-3 text-[13px]">
              {[
                ["from:Kiran", "messages by one person"],
                ["tag:client", "Client, Dev or Other"],
                ["source:gmail", "one platform"],
                ["after:2026-12-01", "on or after a date"],
                ["before:2026-12-05", "before a date"],
                ['"exact phrase"', "match words together"],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt>
                    <code className="rounded bg-zinc-100 px-2 py-0.5 font-mono text-xs text-zinc-800">{k}</code>
                  </dt>
                  <dd className="mt-1 text-slate-600">{v}</dd>
                </div>
              ))}
            </dl>
            <h2 className="mt-7 text-sm font-semibold text-zinc-950">Modes</h2>
            <ul className="mt-2.5 space-y-2 text-[13px] text-slate-600">
              <li>
                Start with <b className="font-medium text-zinc-900">summary of</b> for a topic recap.
              </li>
              <li>
                Start with <b className="font-medium text-zinc-900">find</b> for keyword search.
              </li>
              <li>Anything else is answered from the most relevant messages.</li>
            </ul>
          </aside>
        )}
      </div>
    </div>
  );
}

function TurnView({ t }: { t: Turn }) {
  const [why, setWhy] = useState(false);
  if (t.role === "user") {
    return (
      <div className="ml-auto w-fit max-w-[80%] rounded-2xl rounded-br-sm bg-zinc-900 px-4 py-2.5 text-[15px] leading-relaxed text-white">
        {t.content}
      </div>
    );
  }
  const cites = t.meta?.citations ?? [];
  const mode = t.meta?.mode ?? "answer";
  const showSave = mode !== "insufficient" && mode !== "chat";
  return (
    <div className="card max-w-[92%] p-5">
      <div className="mb-2 flex items-center gap-2.5 text-[13px] text-slate-600">
        <span className="chip">{mode}</span>
        <span>{fmtTime(t.created_at)}</span>
        {showSave && (
          <button
            className="ml-auto font-medium hover:text-zinc-950"
            onClick={() =>
              downloadText(
                "dejavu-answer.md",
                `${t.content}\n\n---\n${cites.map((c) => `[${c.n}] ${c.sender}, ${fmtTime(c.sent_at)}: ${c.body}`).join("\n")}`
              )
            }
          >
            Save .md
          </button>
        )}
      </div>
      <RichMarkdown content={t.content} />
      {cites.length > 0 && (
        <div className="mt-4 border-t border-line/80 pt-3">
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Sources &amp; References
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {cites.map((c) => {
              const dateLabel = fmtCitationDate(c.sent_at);
              return (
                <div
                  key={`ref-strip-${c.id}-${c.n}`}
                  className="flex items-start justify-between gap-2.5 rounded-xl border border-line bg-bg/70 px-3 py-2 text-[12px]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono font-semibold text-accent">[{c.n}]</span>
                      {c.source_kind && <SourceBadge kind={c.source_kind} url={c.url} size="sm" />}
                      <span className="truncate font-medium text-zinc-900">
                        {c.source_name || c.subject || "Source"}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-slate-500">
                      {c.sender}
                      {dateLabel ? ` · ${dateLabel}` : ""}
                    </div>
                  </div>
                  {c.url && (
                    <a
                      href={c.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-line bg-white px-2 py-1 text-[11px] font-medium text-accent transition hover:border-accent/40 hover:bg-accent/5"
                    >
                      Open <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
      {cites.length > 0 && (
        <button
          className="mt-3 text-[13px] font-medium text-accent hover:underline"
          onClick={() => setWhy(!why)}
          aria-expanded={why}
        >
          {why ? "Hide" : "Explain why"} ({cites.length} source{cites.length === 1 ? "" : "s"})
        </button>
      )}
      {why && (
        <div className="mt-3 space-y-2.5">
          {t.meta?.why && <p className="rounded-lg bg-bg p-3 text-[13px] text-slate-600">{t.meta.why}</p>}
          {cites.map((c) => (
            <div key={c.id + c.n} className="rounded-xl border border-line bg-bg p-3.5 text-[13px]">
              <div className="mb-1.5 flex flex-wrap items-center gap-2">
                <span className="font-mono font-semibold text-accent">[{c.n}]</span>
                <b>{c.sender}</b>
                {c.source_kind && <SourceBadge kind={c.source_kind} url={c.url} size="sm" />}
                {c.sender_tag && <span className={`chip tag-${c.sender_tag}`}>{c.sender_tag}</span>}
                <span className="ml-auto text-slate-600">{fmtCitationDate(c.sent_at)}</span>
              </div>
              {c.subject && <div className="mb-1 font-medium text-slate-700">{c.subject}</div>}
              <div className="whitespace-pre-wrap leading-relaxed text-zinc-800">{c.body.slice(0, 400)}</div>
              <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-slate-600">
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
