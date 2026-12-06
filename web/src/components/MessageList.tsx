"use client";
import { Fragment } from "react";
import type { Message } from "@/lib/types";
import { fmtTime } from "@/lib/client";
import { supabaseBrowser } from "@/lib/supabase";
import SourceBadge from "./SourceBadge";

function Highlight({ text, words }: { text: string; words: string[] }) {
  const w = words.filter((x) => x.trim().length > 1).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!w.length) return <>{text}</>;
  const re = new RegExp(`(${w.join("|")})`, "gi");
  return <>{text.split(re).map((p, i) => (i % 2 ? <mark key={i} className="rounded bg-indigo-100 px-0.5 text-indigo-950">{p}</mark> : <Fragment key={i}>{p}</Fragment>))}</>;
}

export default function MessageList({ msgs, sourceName, sourceKind, highlight = [], refresh, empty = "No messages." }: {
  msgs: Message[]; sourceName: (id: string) => string; sourceKind?: (id: string) => string; highlight?: string[]; refresh?: () => Promise<void>; empty?: string;
}) {
  async function togglePin(m: Message) {
    await supabaseBrowser().from("messages").update({ pinned: !m.pinned }).eq("id", m.id);
    await refresh?.();
  }
  if (!msgs.length) return <p className="text-[14.5px] text-[#52525B]">{empty}</p>;
  return (
    <ul className="space-y-3">
      {msgs.map((m) => (
        <li key={m.id} className="rounded-2xl border border-[#E5E5EA] bg-white p-4.5">
          <div className="mb-1.5 flex flex-wrap items-center gap-2 text-[13.5px]">
            {sourceKind && <SourceBadge kind={sourceKind(m.source_id)} url={m.url} size="sm" />}
            <span className="font-semibold text-[#111111]">{m.sender}</span>
            <span className={`chip tag-${m.sender_tag}`}>{m.sender_tag}</span>
            {m.is_decision && <span className="chip border-emerald-200 bg-emerald-50 text-emerald-800" title={`Rule: ${m.decision_rule}`}>Decision</span>}
            <time className="ml-auto tabular-nums text-[13px] font-medium text-[#52525B]" dateTime={m.sent_at ?? undefined}>{fmtTime(m.sent_at)}</time>
          </div>
          {m.subject && <div className="mb-1 text-[14.5px] font-semibold text-[#111111]">{m.subject}</div>}
          <p className="whitespace-pre-wrap text-[15px] leading-[1.65] text-[#1C1C1E]"><Highlight text={m.body} words={highlight} /></p>
          <div className="mt-2.5 flex items-center justify-between text-[13px] font-medium text-[#52525B]">
            <span>from {sourceName(m.source_id)}</span>
            {refresh && (
              <button className="font-semibold hover:text-[#111111]" onClick={() => togglePin(m)}>{m.pinned ? "Unpin" : "Pin"}</button>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
