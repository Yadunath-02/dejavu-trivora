"use client";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import PageHeader from "./PageHeader";
import type { ImportResult, TeamData } from "./TeamApp";
import { api, fmtTime } from "@/lib/client";
import { scanTextForBackendAlerts } from "@/lib/backend";
import SourceBadge, { sourceLabel } from "./SourceBadge";

// Unified Team Chat: every message from every platform in one group-chat timeline,
// plus a box to post straight into team memory.

const hue = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);

export default function TeamChat({ data, teamId, userName, onImported }: {
  data: TeamData; teamId: string; userName: string; onImported: (r: ImportResult) => void;
}) {
  const [filter, setFilter] = useState<string>("all");
  const [q, setQ] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const end = useRef<HTMLDivElement>(null);

  const kindOf = useMemo(() => new Map(data.sources.map((s) => [s.id, s.kind])), [data.sources]);
  const kinds = useMemo(() => [...new Set(data.sources.map((s) => s.kind))], [data.sources]);
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return data.messages.filter((m) =>
      (filter === "all" || kindOf.get(m.source_id) === filter) &&
      (!needle || m.body.toLowerCase().includes(needle) || m.sender.toLowerCase().includes(needle) || (m.subject ?? "").toLowerCase().includes(needle)));
  }, [data.messages, filter, q, kindOf]);

  useEffect(() => { end.current?.scrollIntoView(); }, [list.length]);
  const rows = useMemo(() => list.map((m, i) => {
    const day = (x: typeof m) => (x.sent_at ? new Date(x.sent_at).toLocaleDateString("en-IN", { weekday: "short", day: "2-digit", month: "short", year: "numeric" }) : "Unknown date");
    return { m, day: day(m), sep: i === 0 || day(list[i - 1]) !== day(m) };
  }), [list]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true); setErr("");
    try {
      const r = await api<ImportResult>("/api/ingest/note", { teamId, text });
      scanTextForBackendAlerts({
        team_id: teamId,
        title: `Team Chat note (${userName || "member"})`,
        text,
        source_type: "team_chat",
        source_provider: "whatsapp",
      }).catch(() => {});
      setText("");
      onImported(r);
    } catch (e2) { setErr((e2 as Error).message); }
    setBusy(false);
  }

  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Team Chat" />
      <div className="flex min-h-0 flex-1 flex-col p-6">
      <div className="mb-4 flex flex-wrap items-center gap-2.5">
        <div className="flex flex-wrap gap-1.5 text-[13.5px] font-medium">
          {["all", ...kinds].map((k) => (
            <button key={k} onClick={() => setFilter(k)}
              className={`min-h-[36px] rounded-xl border px-3.5 transition ${filter === k ? "border-[#111111] bg-[#111111] text-white" : "border-[#E5E5EA] bg-white text-[#52525B] hover:text-[#111111]"}`}>
              {k === "all" ? `All (${data.messages.length})` : sourceLabel(k)}
            </button>
          ))}
        </div>
        <label htmlFor="tc-q" className="sr-only">Filter messages</label>
        <input id="tc-q" className="input ml-auto max-w-64" placeholder="Filter…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      <div className="card flex-1 overflow-y-auto p-5">
        {!list.length && <p className="p-8 text-center text-[15px] text-[#52525B]">No messages yet. Import a chat or say something below.</p>}
        {rows.map(({ m, day, sep }) => {
          const kind = kindOf.get(m.source_id) ?? "manual";
          const mine = m.sender === userName && kind === "echo";
          return (
            <Fragment key={m.id}>
              {sep && <div className="my-5 text-center"><span className="chip bg-[#FAFAFA]">{day}</span></div>}
              <div className={`mb-3.5 flex gap-3 ${mine ? "flex-row-reverse" : ""}`}>
                <span className="mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[13px] font-bold uppercase text-[#111111]"
                  style={{ background: `hsl(${hue(m.sender)} 70% 88%)` }} aria-hidden>{m.sender.replace(/[^a-z0-9]/gi, "").slice(0, 2)}</span>
                <div className={`max-w-[78%] rounded-2xl px-4 py-3 ${mine ? "rounded-tr-sm bg-indigo-50 ring-1 ring-indigo-100" : "rounded-tl-sm bg-zinc-100"}`}>
                  <div className="mb-1 flex flex-wrap items-center gap-2 text-[13.5px]">
                    <b style={{ color: `hsl(${hue(m.sender)} 55% 38%)` }}>{m.sender.replace(/<.*>/, "").trim()}</b>
                    <SourceBadge kind={kind} url={m.url} size="sm" />
                    <span className={`chip tag-${m.sender_tag}`}>{m.sender_tag}</span>
                    {m.is_decision && <span className="chip border-emerald-200 bg-emerald-50 text-emerald-800">Decision</span>}
                  </div>
                  {m.subject && <div className="mb-1 text-[14px] font-semibold text-[#111111]">{m.subject}</div>}
                  <p className="whitespace-pre-wrap text-[15px] leading-[1.65] text-[#1C1C1E]">{m.body}</p>
                  <time className="mt-1.5 block text-right text-[12.5px] font-medium tabular-nums text-[#52525B]">{fmtTime(m.sent_at)}</time>
                </div>
              </div>
            </Fragment>
          );
        })}
        <div ref={end} />
      </div>

      <form onSubmit={send} className="mt-3 flex gap-2">
        <label htmlFor="tc-msg" className="sr-only">Message the team</label>
        <input id="tc-msg" className="input" placeholder="Post to team memory (decisions like “we decided…” get logged)" value={text} onChange={(e) => setText(e.target.value)} />
        <button className="btn-primary" disabled={busy || !text.trim()}>{busy ? "Posting…" : "Post"}</button>
      </form>
      {err && <p className="mt-1 text-xs text-rose-700">{err}</p>}
      </div>
    </div>
  );
}
