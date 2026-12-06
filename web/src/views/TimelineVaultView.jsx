import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  Clock,
  FileText,
  FolderKanban,
  GitBranch,
  Layers,
  RefreshCw,
  Search,
  Sparkles,
  User,
} from "lucide-react";
import { fetchCards, fetchTimeline } from "../lib/api";
import RelationshipGraph from "../components/RelationshipGraph";
import SourceBadge, { SOURCE_FILTER_OPTIONS } from "../components/SourceBadge";

const CARD_TYPES = ["all", "decision", "incident", "lesson", "architecture", "policy"];
const CARD_STATUSES = ["all", "active", "superseded", "resolved"];
const DATE_WINDOWS = [
  { value: "all", label: "All Dates" },
  { value: "30", label: "Last 30 Days" },
  { value: "90", label: "Last 90 Days" },
  { value: "365", label: "Last 12 Months" },
];

const STATUS_BADGES = {
  active: "bg-emerald-50 text-emerald-800 border-emerald-200",
  superseded: "bg-amber-50 text-amber-900 border-amber-200",
  resolved: "bg-zinc-100 text-zinc-700 border-zinc-200",
};

const EVENT_BADGES = {
  created: {
    cls: "bg-emerald-50 text-emerald-800 border-emerald-200",
    dot: "bg-emerald-500",
    label: "Knowledge Added",
  },
  superseded: {
    cls: "bg-amber-50 text-amber-900 border-amber-200",
    dot: "bg-amber-500",
    label: "Decision Superseded",
  },
  conflict_detected: {
    cls: "bg-rose-50 text-rose-800 border-rose-200",
    dot: "bg-rose-500",
    label: "Contradiction Detected",
  },
};

function formatTimestamp(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 16);
  return d.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatCardDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function withinDateWindow(dateStr, windowDays) {
  if (windowDays === "all" || !dateStr) return true;
  const days = Number(windowDays);
  if (!Number.isFinite(days)) return true;
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return true;
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  return parsed.getTime() >= cutoff;
}

export default function TimelineVaultView({
  projects,
  workspaceVersion,
  onSelectCard,
}) {
  const [subView, setSubView] = useState("cards");
  const [searchQuery, setSearchQuery] = useState("");
  const [projectFilter, setProjectFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [dateWindow, setDateWindow] = useState("all");
  const [dateSort, setDateSort] = useState("desc");

  const [timeline, setTimeline] = useState({ events: [], links: [], counts: {} });
  const [cards, setCards] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [tlRes, cardsRes] = await Promise.all([
        fetchTimeline(projectFilter, sourceFilter !== "all" ? sourceFilter : null),
        fetchCards({
          project: projectFilter,
          card_type: typeFilter,
          status: statusFilter,
          source_provider: sourceFilter !== "all" ? sourceFilter : null,
        }),
      ]);
      setTimeline(tlRes);
      setCards(cardsRes);
    } catch {
      setError("Click refresh to sync timeline and memory cards.");
    } finally {
      setLoading(false);
    }
  }, [projectFilter, typeFilter, statusFilter, sourceFilter]);

  useEffect(() => {
    loadData();
  }, [loadData, workspaceVersion]);

  const queryLower = searchQuery.trim().toLowerCase();

  const filteredCards = useMemo(() => {
    const filtered = cards.filter((c) => {
      if (!withinDateWindow(c.card_date || c.created_at, dateWindow)) return false;
      if (!queryLower) return true;
      const hay = [
        c.title,
        c.summary,
        c.reasoning,
        c.solution,
        c.project,
        c.source_document_title,
        ...(c.people || []),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(queryLower);
    });

    filtered.sort((a, b) => {
      const da = String(a.card_date || a.created_at || "");
      const db = String(b.card_date || b.created_at || "");
      return dateSort === "asc" ? da.localeCompare(db) : db.localeCompare(da);
    });
    return filtered;
  }, [cards, queryLower, dateWindow, dateSort]);

  const combinedTimeline = useMemo(() => {
    const items = [];
    for (const lk of timeline.links || []) {
      const text = `${lk.source_title} ${lk.target_title} ${lk.explanation}`.toLowerCase();
      if (queryLower && !text.includes(queryLower)) continue;
      if (!withinDateWindow(lk.created_at, dateWindow)) continue;
      items.push({
        kind: "link",
        id: `link-${lk.id}`,
        timestamp: lk.created_at || "",
        relation_type: lk.relation_type,
        source_title: lk.source_title,
        target_title: lk.target_title,
        explanation: lk.explanation,
      });
    }
    for (const ev of timeline.events || []) {
      const text = `${ev.card_title} ${ev.event_type} ${ev.new_value || ""} ${ev.document_title || ""}`.toLowerCase();
      if (queryLower && !text.includes(queryLower)) continue;
      if (typeFilter !== "all" && String(ev.card_type || "").toLowerCase() !== typeFilter) {
        continue;
      }
      if (!withinDateWindow(ev.card_date || ev.event_time, dateWindow)) continue;
      items.push({
        kind: "event",
        id: `ev-${ev.id}`,
        timestamp: ev.event_time || "",
        event_type: ev.event_type,
        card_id: ev.card_id,
        card_title: ev.card_title,
        card_type: ev.card_type,
        card_date: ev.card_date,
        project: ev.project,
        old_value: ev.old_value,
        new_value: ev.new_value,
        document_title: ev.document_title,
      });
    }
    items.sort((a, b) =>
      dateSort === "asc"
        ? String(a.timestamp).localeCompare(String(b.timestamp))
        : String(b.timestamp).localeCompare(String(a.timestamp))
    );
    return items;
  }, [timeline, queryLower, typeFilter, dateWindow, dateSort]);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* Header + Segmented Toggle */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-950">
            Timeline & Vault
          </h1>
          <p className="mt-1 text-sm text-zinc-600">
            Explore structured Memory Cards and track how organizational knowledge evolved over time.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div
            role="tablist"
            aria-label="Memory explorer view"
            className="inline-flex rounded-lg bg-zinc-100 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={subView === "cards"}
              onClick={() => setSubView("cards")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-sm tabular-nums transition ${
                subView === "cards"
                  ? "bg-white font-semibold text-zinc-950 shadow-xs"
                  : "font-medium text-zinc-600 hover:text-zinc-900"
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              Memory Cards ({filteredCards.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subView === "timeline"}
              onClick={() => setSubView("timeline")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-sm transition ${
                subView === "timeline"
                  ? "bg-white font-semibold text-zinc-950 shadow-xs"
                  : "font-medium text-zinc-600 hover:text-zinc-900"
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              Evolution Timeline
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subView === "graph"}
              onClick={() => setSubView("graph")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-sm transition ${
                subView === "graph"
                  ? "bg-white font-semibold text-zinc-950 shadow-xs"
                  : "font-medium text-zinc-600 hover:text-zinc-900"
              }`}
            >
              <GitBranch className="h-3.5 w-3.5" />
              Relationship Graph ({timeline.links?.length || 0})
            </button>
          </div>

          <button
            type="button"
            onClick={loadData}
            aria-label="Refresh timeline and cards"
            className="rounded-lg border border-zinc-300 bg-white p-2.5 text-zinc-700 transition hover:bg-zinc-50 hover:text-zinc-950"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Unified Filter Bar */}
      <div className="grid gap-3 rounded-xl border border-zinc-200 bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)] sm:grid-cols-2 lg:grid-cols-6">
        <div className="relative lg:col-span-2">
          <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-zinc-400" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search cards, people, sources..."
            aria-label="Search memories"
            className="w-full rounded-lg border border-zinc-300 bg-white py-2.5 pl-10 pr-3.5 text-[15px] text-zinc-900 placeholder:text-zinc-400 focus:border-[#E2A93B] focus:outline-none focus:ring-2 focus:ring-[#E2A93B]/30"
          />
        </div>

        <select
          aria-label="Filter by project"
          value={projectFilter}
          onChange={(e) => setProjectFilter(e.target.value)}
          className="rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-[15px] text-zinc-900 focus:border-[#E2A93B] focus:outline-none focus:ring-2 focus:ring-[#E2A93B]/30"
        >
          <option value="">All Projects</option>
          {projects.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by card category"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-[15px] text-zinc-900 focus:border-[#E2A93B] focus:outline-none focus:ring-2 focus:ring-[#E2A93B]/30"
        >
          {CARD_TYPES.map((t) => (
            <option key={t} value={t}>
              {t === "all" ? "All Categories" : t.charAt(0).toUpperCase() + t.slice(1)}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by card status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-[15px] text-zinc-900 focus:border-[#E2A93B] focus:outline-none focus:ring-2 focus:ring-[#E2A93B]/30"
        >
          {CARD_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s === "all" ? "All Statuses" : s.charAt(0).toUpperCase() + s.slice(1)}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by date range"
          value={dateWindow}
          onChange={(e) => setDateWindow(e.target.value)}
          className="rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-[15px] text-zinc-900 focus:border-[#E2A93B] focus:outline-none focus:ring-2 focus:ring-[#E2A93B]/30"
        >
          {DATE_WINDOWS.map((dw) => (
            <option key={dw.value} value={dw.value}>
              {dw.label}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-600">
        <div className="flex items-center gap-2">
          <span>Source Platform:</span>
          <select
            aria-label="Filter by source platform"
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="rounded-md border border-zinc-300 bg-white px-2.5 py-1 text-xs font-medium text-zinc-800 focus:border-[#E2A93B] focus:outline-none"
          >
            {SOURCE_FILTER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-2">
          <span>Sort order:</span>
        <select
          aria-label="Sort by date"
          value={dateSort}
          onChange={(e) => setDateSort(e.target.value)}
          className="rounded-md border border-zinc-300 bg-white px-2.5 py-1 text-xs font-medium text-zinc-800 focus:border-[#E2A93B] focus:outline-none"
        >
          <option value="desc">Newest First</option>
          <option value="asc">Oldest First</option>
        </select>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-zinc-200 bg-white px-4 py-4 text-sm text-zinc-600">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="h-36 animate-pulse rounded-xl border border-zinc-200 bg-white" />
          <div className="h-36 animate-pulse rounded-xl border border-zinc-200 bg-white" />
        </div>
      ) : subView === "cards" ? (
        <div>
          {filteredCards.length === 0 ? (
            <div className="rounded-xl border border-zinc-200 bg-white p-8 text-center text-sm text-zinc-600 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
              No memory cards match the selected filters.
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {filteredCards.map((card) => {
                const isSuperseded = card.status === "superseded";
                const statusCls =
                  STATUS_BADGES[card.status] ||
                  "bg-zinc-100 text-zinc-700 border-zinc-200";

                return (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => onSelectCard && onSelectCard(card, timeline.links)}
                    className={`group flex flex-col justify-between rounded-xl border p-5 text-left shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition hover:border-zinc-300 hover:shadow-sm ${
                      isSuperseded
                        ? "border-amber-200/80 bg-zinc-50/90 opacity-90 hover:bg-white hover:opacity-100"
                        : "border-zinc-200 bg-white"
                    }`}
                  >
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-full border border-zinc-200 bg-zinc-100 px-2.5 py-0.5 text-xs font-medium capitalize text-zinc-700">
                            {card.type}
                          </span>
                          <SourceBadge provider={card.source_provider || "manual"} />
                          {card.project && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-zinc-100 px-2.5 py-0.5 text-xs text-zinc-700">
                              <FolderKanban className="h-3 w-3 text-[#B8821D]" />
                              {card.project}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          {card.has_conflict && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-xs font-semibold text-rose-800">
                              <AlertTriangle className="h-3 w-3" />
                              Conflict
                            </span>
                          )}
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold capitalize ${statusCls}`}
                          >
                            {card.status}
                          </span>
                        </div>
                      </div>

                      <h3
                        className={`mt-3 text-base font-semibold leading-snug group-hover:text-zinc-950 ${
                          isSuperseded ? "text-zinc-700" : "text-zinc-900"
                        }`}
                      >
                        {card.title}
                      </h3>

                      <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-zinc-600">
                        {card.summary}
                      </p>

                      {card.source_document_title && (
                        <div className="mt-2 inline-flex items-center gap-1 text-xs text-zinc-500">
                          <FileText className="h-3 w-3 text-zinc-400" />
                          <span className="truncate max-w-[300px]">{card.source_document_title}</span>
                        </div>
                      )}
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200/80 pt-3">
                      <div className="flex flex-wrap gap-1.5">
                        {card.people.slice(0, 2).map((person) => (
                          <span
                            key={person}
                            className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-zinc-100 px-2.5 py-0.5 text-xs font-medium text-zinc-700"
                          >
                            <User className="h-2.5 w-2.5 text-[#B8821D]" />
                            {person}
                          </span>
                        ))}
                        {card.people.length > 2 && (
                          <span className="text-xs tabular-nums text-zinc-500">
                            +{card.people.length - 2}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-3">
                        {card.card_date && (
                          <span className="inline-flex items-center gap-1 text-xs tabular-nums text-zinc-500">
                            <Calendar className="h-3 w-3" />
                            Decision Date: {formatCardDate(card.card_date)}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#B8821D]">
                          <Sparkles className="h-3 w-3" />
                          Inspect
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ) : subView === "graph" ? (
        <RelationshipGraph nodes={filteredCards} edges={timeline.links || []} onSelectCard={onSelectCard} />
      ) : (
        <div className="space-y-4">
          {combinedTimeline.length === 0 ? (
            <div className="rounded-xl border border-zinc-200 bg-white p-8 text-center text-sm text-zinc-600 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
              No evolution events or memory links match the current filters.
            </div>
          ) : (
            <div className="relative space-y-4 pl-6 before:absolute before:bottom-2 before:left-[9px] before:top-2 before:w-px before:bg-zinc-200">
              {combinedTimeline.map((item) => {
                if (item.kind === "link") {
                  const rel = String(item.relation_type || "").toLowerCase();
                  const isConflict = rel === "contradicts";
                  const isSupersede = rel === "supersedes";
                  const dotCls = isConflict
                    ? "bg-rose-500"
                    : isSupersede
                    ? "bg-amber-500"
                    : "bg-zinc-400";
                  const pillCls = isConflict
                    ? "bg-rose-50 text-rose-800 border-rose-200"
                    : isSupersede
                    ? "bg-amber-50 text-amber-900 border-amber-200"
                    : "bg-zinc-100 text-zinc-700 border-zinc-200";

                  return (
                    <div key={item.id} className="relative">
                      <span
                        className={`absolute -left-[20px] top-4 h-2.5 w-2.5 rounded-full ring-4 ring-zinc-50 ${dotCls}`}
                      />
                      <div className="rounded-xl border border-zinc-200 bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition hover:border-zinc-300">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold capitalize ${pillCls}`}
                          >
                            {isConflict ? (
                              <AlertTriangle className="h-3 w-3" />
                            ) : (
                              <GitBranch className="h-3 w-3" />
                            )}
                            {rel}
                          </span>
                          <span className="text-xs tabular-nums text-zinc-500">
                            Recorded: {formatTimestamp(item.timestamp)}
                          </span>
                        </div>
                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[15px] font-semibold text-zinc-900">
                          <span>{item.source_title}</span>
                          <ArrowRight className="h-3.5 w-3.5 text-zinc-400" />
                          <span className="text-zinc-700">{item.target_title}</span>
                        </div>
                        {item.explanation && (
                          <p className="mt-1.5 text-sm leading-relaxed text-zinc-600">
                            {item.explanation}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                }

                const evKey = String(item.event_type || "created").toLowerCase();
                const style = EVENT_BADGES[evKey] || {
                  cls: "bg-zinc-100 text-zinc-700 border-zinc-200",
                  dot: "bg-zinc-400",
                  label: evKey,
                };

                return (
                  <div key={item.id} className="relative">
                    <span
                      className={`absolute -left-[20px] top-4 h-2.5 w-2.5 rounded-full ring-4 ring-zinc-50 ${style.dot}`}
                    />
                    <div className="rounded-xl border border-zinc-200 bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition hover:border-zinc-300">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${style.cls}`}
                          >
                            {style.label}
                          </span>
                          <SourceBadge provider={item.source_provider || "manual"} sourceUrl={item.source_url} showExternal />
                          {item.project && (
                            <span className="rounded-full border border-zinc-200 bg-zinc-100 px-2.5 py-0.5 text-xs text-zinc-700">
                              {item.project}
                            </span>
                          )}
                          {item.card_date && (
                            <span className="text-xs tabular-nums text-zinc-500">
                              Decision Date: {formatCardDate(item.card_date)}
                            </span>
                          )}
                        </div>
                        <span className="text-xs tabular-nums text-zinc-500">
                          Recorded: {formatTimestamp(item.timestamp)}
                        </span>
                      </div>

                      <div className="mt-2 text-[15px] font-semibold text-zinc-900">
                        {item.card_title}
                      </div>

                      {(item.old_value || item.new_value) && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-zinc-600">
                          {item.old_value && <span>{item.old_value}</span>}
                          {item.old_value && item.new_value && (
                            <ArrowRight className="h-3 w-3 text-zinc-400" />
                          )}
                          {item.new_value && (
                            <span className="font-medium text-zinc-800">{item.new_value}</span>
                          )}
                        </div>
                      )}

                      {item.document_title && (
                        <div className="mt-1.5 text-xs text-zinc-500">
                          Source document: {item.document_title}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
