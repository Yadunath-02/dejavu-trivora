"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, RefreshCw, Repeat } from "lucide-react";
import type { TeamData } from "./TeamApp";
import PageHeader from "./PageHeader";
import SourceBadge from "./SourceBadge";
import { fmtTime } from "@/lib/client";
import {
  fetchBackendAlerts,
  resolveBackendAlert,
  type BackendConflictAlert,
  type BackendRepeatAlert,
} from "@/lib/backend";

export default function Alerts({
  data,
  teamId,
  onAlertResolved,
}: {
  data: TeamData;
  teamId?: string;
  onAlertResolved?: () => void;
}) {
  const [tab, setTab] = useState<"conflicts" | "repeats">("conflicts");
  const [conflicts, setConflicts] = useState<BackendConflictAlert[]>([]);
  const [repeats, setRepeats] = useState<BackendRepeatAlert[]>([]);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadAlerts = useCallback(async () => {
    setLoading(true);
    try {
      const payload = await fetchBackendAlerts(teamId);
      setConflicts(payload.conflicts ?? []);
      setRepeats(payload.repeats ?? []);
    } catch {
      // Backend may be offline; local alerts still render cleanly
    } finally {
      setLoading(false);
    }
  }, [teamId]);

  useEffect(() => {
    loadAlerts();
  }, [loadAlerts]);

  async function handleResolve(id: string) {
    setResolvingId(id);
    try {
      await resolveBackendAlert(id);
      setConflicts((prev) => prev.map((c) => (c.id === id ? { ...c, status: "resolved" } : c)));
      onAlertResolved?.();
    } catch {
      // Ignore transient errors cleanly
    } finally {
      setResolvingId(null);
    }
  }

  const byId = new Map(data.messages.map((m) => [m.id, m]));
  const src = (id?: string) => data.sources.find((s) => s.id === id)?.name ?? "";
  const localRepeats = [...data.alerts].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const totalRepeats = repeats.length + localRepeats.length;
  const openConflicts = conflicts.filter((c) => c.status === "open").length;

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="DejaVu Alerts"
        actions={
          <div className="flex items-center gap-2.5">
            <div className="flex rounded-lg border border-zinc-200 bg-zinc-100 p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setTab("conflicts")}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 transition ${
                  tab === "conflicts" ? "bg-white text-zinc-950 shadow-xs" : "text-slate-600 hover:text-zinc-950"
                }`}
              >
                <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                <span>Conflicts ({openConflicts})</span>
              </button>
              <button
                type="button"
                onClick={() => setTab("repeats")}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 transition ${
                  tab === "repeats" ? "bg-white text-zinc-950 shadow-xs" : "text-slate-600 hover:text-zinc-950"
                }`}
              >
                <Repeat className="h-3.5 w-3.5 text-indigo-600" />
                <span>Repeated Discussions ({totalRepeats})</span>
              </button>
            </div>
            <button onClick={loadAlerts} className="btn-ghost btn-sm" disabled={loading}>
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        }
      />

      <div className="min-h-0 flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-6xl">
          {tab === "conflicts" ? (
            conflicts.length === 0 ? (
              <div className="card p-10 text-center text-[15px] text-slate-600">
                No cross-source conflicts detected yet. Upload a document or sync apps to check for contradicting or superseded decisions.
              </div>
            ) : (
              <div className="space-y-4">
                {conflicts.map((c) => {
                  const isResolved = c.status === "resolved";
                  return (
                    <article
                      key={c.id}
                      className={`card p-5 ${isResolved ? "border-zinc-200 bg-zinc-50/60" : "border-amber-200 bg-white"}`}
                    >
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className={`chip capitalize ${
                              isResolved
                                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                                : "border-rose-200 bg-rose-50 text-rose-800"
                            }`}
                          >
                            {isResolved ? "Resolved" : c.relation_type}
                          </span>
                          {c.similarity ? (
                            <span className="text-xs font-medium text-slate-600">
                              {Math.round(c.similarity * 100)}% topic overlap
                            </span>
                          ) : null}
                        </div>
                        {!isResolved && (
                          <button
                            type="button"
                            onClick={() => handleResolve(c.id)}
                            disabled={resolvingId === c.id}
                            className="btn-ghost btn-sm"
                          >
                            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                            <span>{resolvingId === c.id ? "Resolving..." : "Resolve (keep newer)"}</span>
                          </button>
                        )}
                      </div>

                      <div className="grid gap-4 md:grid-cols-2">
                        <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4">
                          <div className="mb-2 flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">Earlier Decision</span>
                            <SourceBadge kind={c.older_source || "manual"} size="sm" />
                          </div>
                          {c.older_title && <div className="mb-1 text-sm font-semibold text-zinc-950">{c.older_title}</div>}
                          <p className="text-[14.5px] leading-relaxed text-slate-700">{c.older_claim}</p>
                          {c.older_date && <div className="mt-2 text-xs text-slate-600">{c.older_date}</div>}
                        </div>

                        <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4">
                          <div className="mb-2 flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold uppercase tracking-wider text-amber-900">Newer Decision</span>
                            <SourceBadge kind={c.newer_source || "manual"} size="sm" />
                          </div>
                          {c.newer_title && <div className="mb-1 text-sm font-semibold text-zinc-950">{c.newer_title}</div>}
                          <p className="text-[14.5px] leading-relaxed text-zinc-900">{c.newer_claim}</p>
                          {c.newer_date && <div className="mt-2 text-xs text-slate-600">{c.newer_date}</div>}
                        </div>
                      </div>

                      {c.explanation && (
                        <p className="mt-3 text-sm leading-relaxed text-slate-700">
                          <span className="font-semibold text-zinc-900">Analysis:</span> {c.explanation}
                        </p>
                      )}
                    </article>
                  );
                })}
              </div>
            )
          ) : (
            <ul className="grid gap-5 xl:grid-cols-2">
              {repeats.map((r) => (
                <li key={r.id} className="card p-5 text-[15px]">
                  <div className="mb-2.5 flex items-center justify-between gap-2 text-xs text-slate-600">
                    <span className="chip border-indigo-200 bg-indigo-50 text-indigo-800">
                      {Math.round((r.similarity || 0.85) * 100)}% semantic match
                    </span>
                    <SourceBadge kind={r.new_source || "manual"} size="sm" />
                  </div>
                  <p className="font-semibold text-zinc-950">{r.new_title}</p>
                  <p className="mt-1 mb-3 text-sm leading-relaxed text-slate-700">&ldquo;{r.new_excerpt}&rdquo;</p>
                  <div className="rounded-xl border-l-2 border-indigo-400 bg-bg p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-indigo-800">
                        Already recorded in {r.original_title} {r.original_date ? `(${r.original_date})` : ""}
                      </p>
                      <SourceBadge kind={r.original_source || "manual"} size="sm" />
                    </div>
                    <p className="mt-1.5 text-sm leading-relaxed text-slate-700">&ldquo;{r.original_excerpt}&rdquo;</p>
                  </div>
                </li>
              ))}

              {localRepeats.map((a) => {
                const n = byId.get(a.message_id);
                const o = byId.get(a.matched_message_id);
                if (!n || !o) return null;
                return (
                  <li key={a.id} className="card p-5 text-[15px]">
                    <div className="mb-2.5 flex items-center gap-2 text-xs text-slate-600">
                      <span className="chip border-amber-200 bg-amber-50 px-2.5 py-1 text-amber-900">
                        {Math.round(a.score * 100)}% overlap
                      </span>
                      <span>shared words: {a.shared_terms.join(", ")}</span>
                    </div>
                    <p>
                      <b>{n.sender}</b>{" "}
                      <span className="text-[13px] text-slate-600">
                        {fmtTime(n.sent_at)} · {src(n.source_id)}
                      </span>
                    </p>
                    <p className="mb-3 leading-relaxed">&ldquo;{n.body}&rdquo;</p>
                    <div className="rounded-lg border-l-2 border-amber-400 bg-bg p-3.5">
                      <p className="text-[13px] font-medium text-amber-800">
                        Already discussed on {fmtTime(o.sent_at)} by {o.sender}
                      </p>
                      <p className="mt-1 leading-relaxed">&ldquo;{o.body}&rdquo;</p>
                      <p className="mt-1.5 text-xs text-slate-600">from {src(o.source_id)}</p>
                    </div>
                  </li>
                );
              })}

              {totalRepeats === 0 && (
                <p className="text-[15px] text-slate-600">
                  No repeated discussions detected yet. Alerts appear when new imports or chats repeat earlier decisions.
                </p>
              )}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
