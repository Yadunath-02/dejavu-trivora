"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, BookOpen, CalendarDays, ExternalLink, FileText, Layers, RefreshCw, User } from "lucide-react";
import PageHeader from "./PageHeader";
import SourceBadge from "./SourceBadge";
import {
  fetchBackendStats,
  fetchKnowledgeCards,
  type BackendKnowledgeCard,
  type BackendStats,
} from "@/lib/backend";

const TYPE_PILLS = [
  { id: "all", label: "All" },
  { id: "Decision", label: "Decisions" },
  { id: "Problem", label: "Problems" },
  { id: "Solution", label: "Solutions" },
  { id: "Action Item", label: "Action Items" },
] as const;

const TYPE_STYLE: Record<string, string> = {
  Decision: "bg-indigo-50 text-indigo-700 border-indigo-200",
  Problem: "bg-rose-50 text-rose-700 border-rose-200",
  Solution: "bg-emerald-50 text-emerald-700 border-emerald-200",
  "Action Item": "bg-amber-50 text-amber-800 border-amber-200",
};

const SOURCE_OPTIONS = ["All Sources", "Gmail", "GitHub", "Drive", "Calendar", "Slack", "Teams", "WhatsApp", "Transcript", "PDF", "PDF/Transcript"];

export default function KnowledgeHub({ teamId }: { teamId?: string }) {
  const [stats, setStats] = useState<BackendStats | null>(null);
  const [cards, setCards] = useState<BackendKnowledgeCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [personFilter, setPersonFilter] = useState<string>("all");
  const [projectFilter, setProjectFilter] = useState<string>("all");
  const [sourceFilter, setSourceFilter] = useState<string>("All Sources");
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [s, c] = await Promise.all([fetchBackendStats(), fetchKnowledgeCards(teamId)]);
      setStats(s);
      setCards(Array.isArray(c) ? c : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not reach DejaVu AI backend");
    } finally {
      setLoading(false);
    }
  }, [teamId]);

  useEffect(() => {
    load();
  }, [load]);

  const peopleOptions = useMemo(() => {
    const set = new Set<string>();
    for (const c of cards) {
      for (const p of c.people || []) {
        if (p) set.add(p);
      }
    }
    return ["all", ...Array.from(set).sort()];
  }, [cards]);

  const projectOptions = useMemo(() => {
    const set = new Set<string>();
    for (const c of cards) {
      if (c.project) set.add(c.project);
    }
    return ["all", ...Array.from(set).sort()];
  }, [cards]);

  const sourceOptions = useMemo(() => {
    const set = new Set<string>();
    for (const c of cards) {
      if (c.source_type) set.add(c.source_type);
    }
    if (set.size === 0) return SOURCE_OPTIONS;
    return ["All Sources", ...Array.from(set).sort()];
  }, [cards]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return cards.filter((c) => {
      if (typeFilter !== "all" && c.record_type !== typeFilter) return false;
      if (personFilter !== "all" && !(c.people || []).includes(personFilter)) return false;
      if (projectFilter !== "all" && (c.project || "General") !== projectFilter) return false;
      if (sourceFilter !== "All Sources") {
        const st = (c.source_type || "").toLowerCase();
        if (sourceFilter === "PDF/Transcript") {
          if (!st.includes("pdf") && !st.includes("transcript")) return false;
        } else if (st !== sourceFilter.toLowerCase()) {
          return false;
        }
      }
      if (!q) return true;
      const hay = `${c.title} ${c.content || c.summary} ${c.project || ""} ${(c.people || []).join(" ")} ${c.source_type || ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [cards, typeFilter, personFilter, projectFilter, sourceFilter, query]);

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Knowledge Hub"
        actions={
          <button onClick={load} className="btn-ghost btn-sm" disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        }
      />

      <div className="min-h-0 w-full flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-6xl space-y-6">
          {error && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              DejaVu AI backend is offline or unreachable ({error}). Start the FastAPI backend on port 8000 to view live Workspace Overview metrics and Memory Cards.
            </div>
          )}

          {/* Workspace Overview Metrics */}
          <section>
            <div className="mb-3 text-[13px] font-semibold uppercase tracking-wider text-[#52525B]">
              Workspace Overview
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="card p-5">
                <div className="flex items-center justify-between text-[14px] font-medium text-[#52525B]">
                  <span>Documents</span>
                  <FileText className="h-4 w-4 text-[#52525B]" />
                </div>
                <div className="mt-2 text-[28px] font-semibold tabular-nums text-[#111111]">
                  {stats ? stats.documents : "—"}
                </div>
              </div>
              <div className="card p-5">
                <div className="flex items-center justify-between text-[14px] font-medium text-[#52525B]">
                  <span>Memory Cards</span>
                  <Layers className="h-4 w-4 text-indigo-500" />
                </div>
                <div className="mt-2 text-[28px] font-semibold tabular-nums text-[#111111]">
                  {stats ? stats.memory_cards : "—"}
                </div>
              </div>
              <div className="card p-5">
                <div className="flex items-center justify-between text-[14px] font-medium text-[#52525B]">
                  <span>Active Conflicts</span>
                  <AlertTriangle className="h-4 w-4 text-amber-600" />
                </div>
                <div className="mt-2 text-[28px] font-semibold tabular-nums text-[#111111]">
                  {stats ? stats.conflicts : "—"}
                </div>
              </div>
            </div>
          </section>

          {/* Structured Entity Filters */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {TYPE_PILLS.map((pill) => (
                  <button
                    key={pill.id}
                    onClick={() => setTypeFilter(pill.id)}
                    className={`rounded-full px-4 py-1.5 text-[13.5px] font-semibold transition ${
                      typeFilter === pill.id
                        ? "bg-[#111111] text-white"
                        : "border border-[#E5E5EA] bg-white text-[#52525B] hover:bg-zinc-100 hover:text-[#111111]"
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search title, summary, or person..."
                className="input w-full sm:w-72"
              />
            </div>

            {(peopleOptions.length > 1 || projectOptions.length > 1 || sourceOptions.length > 1) && cards.length > 0 && (
              <div className="flex flex-wrap items-center gap-2.5">
                {peopleOptions.length > 1 && (
                  <select
                    aria-label="Filter by person"
                    value={personFilter}
                    onChange={(e) => setPersonFilter(e.target.value)}
                    className="input min-h-[36px] w-auto text-sm"
                  >
                    <option value="all">All People</option>
                    {peopleOptions.filter((p) => p !== "all").map((p) => (
                      <option key={p} value={p}>{p}</option>
                    ))}
                  </select>
                )}

                {projectOptions.length > 1 && (
                  <select
                    aria-label="Filter by project"
                    value={projectFilter}
                    onChange={(e) => setProjectFilter(e.target.value)}
                    className="input min-h-[36px] w-auto text-sm"
                  >
                    <option value="all">All Projects</option>
                    {projectOptions.filter((p) => p !== "all").map((p) => (
                      <option key={p} value={p}>{p}</option>
                    ))}
                  </select>
                )}

                {sourceOptions.length > 1 && (
                  <select
                    aria-label="Filter by source"
                    value={sourceFilter}
                    onChange={(e) => setSourceFilter(e.target.value)}
                    className="input min-h-[36px] w-auto text-sm"
                  >
                    {sourceOptions.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                )}
              </div>
            )}
          </section>

          {/* Memory Cards Grid */}
          {loading && cards.length === 0 ? (
            <div className="card p-10 text-center text-[15px] text-[#52525B]">Loading Memory Cards…</div>
          ) : filtered.length === 0 ? (
            <div className="card p-10 text-center">
              <BookOpen className="mx-auto h-8 w-8 text-[#52525B]/60" />
              <div className="mt-2.5 text-[16px] font-semibold text-[#111111]">No matching memory cards</div>
              <div className="mt-1 text-[14px] leading-[1.45] text-[#52525B]">
                Upload a PDF, DOCX, or meeting transcript in Ingest—or connect a workspace app—to extract structured Knowledge Cards.
              </div>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {filtered.map((card) => {
                const badgeClass =
                  TYPE_STYLE[card.record_type] || "bg-zinc-100 text-zinc-700 border-zinc-200";
                const provKey = (card.source_provider || "document").toLowerCase();
                return (
                  <article key={card.id} className="card flex flex-col justify-between p-5">
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className={`rounded-lg border px-2.5 py-0.5 text-[12.5px] font-semibold ${badgeClass}`}>
                          {card.record_type}
                        </span>
                        <div className="flex items-center gap-2 text-[13px] text-[#52525B]">
                          <SourceBadge kind={provKey} url={card.source_url} size="sm" />
                          {card.has_conflict && (
                            <span className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2 py-0.5 text-[12.5px] font-semibold text-amber-800">
                              <AlertTriangle className="h-3.5 w-3.5" /> Conflict
                            </span>
                          )}
                        </div>
                      </div>
                      <h3 className="mt-3 text-[16px] font-semibold leading-snug text-[#111111]">{card.title}</h3>
                      <p className="mt-2 text-[15px] leading-[1.6] text-[#1C1C1E]">{card.summary || card.content}</p>
                      {card.solution && card.solution !== card.summary && (
                        <p className="mt-2 text-[14px] leading-[1.55] text-[#52525B]">
                          <span className="font-semibold text-[#111111]">Solution:</span> {card.solution}
                        </p>
                      )}
                      {card.reasoning && (
                        <p className="mt-1.5 text-[14px] leading-[1.55] text-[#52525B]">
                          <span className="font-semibold text-[#111111]">Reasoning:</span> {card.reasoning}
                        </p>
                      )}
                    </div>
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E5EA] pt-3 text-[13px] text-[#52525B]">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {card.project && <span className="chip">{card.project}</span>}
                        {(card.people || []).slice(0, 3).map((person) => (
                          <span key={person} className="chip gap-1">
                            <User className="h-3 w-3 text-slate-500" />
                            {person}
                          </span>
                        ))}
                      </div>
                      <div className="flex items-center gap-2.5">
                        {card.date && (
                          <span className="inline-flex items-center gap-1 text-slate-600">
                            <CalendarDays className="h-3.5 w-3.5 text-slate-500" />
                            {card.date}
                          </span>
                        )}
                        {card.source_url ? (
                          <a
                            href={card.source_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline"
                          >
                            {card.source_type || "Source"} <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : card.source_ref ? (
                          <span className="max-w-[140px] truncate text-slate-600" title={card.source_ref}>
                            {card.source_ref}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
