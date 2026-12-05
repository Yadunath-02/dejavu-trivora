"use client";

import React, { useEffect, useState } from "react";
import { Search, ArrowUpRight, Loader2, AlertCircle } from "lucide-react";
import {
  getTimeline,
  type Citation,
  type MemoryCard,
  type MemoryCardStatus,
  type TimelineEntry,
} from "@/lib/api";
import { cardToCitation } from "@/lib/mockData";
import ColdStartNotice from "@/components/shared/ColdStartNotice";

export type VaultSubView = "cards" | "evolution";

interface KnowledgeVaultViewProps {
  mockMode: boolean;
  cards: MemoryCard[];
  subView?: VaultSubView;
  onSubViewChange?: (view: VaultSubView) => void;
  onInspectCitation: (citation: Citation) => void;
  onTimelineSync?: (entries: TimelineEntry[]) => void;
  onSwitchToMockMode: () => void;
}

const PROJECT_FILTERS = ["All", "Alpha", "Beta", "Gamma", "Platform"] as const;

function getPlainStatusBadge(status?: MemoryCardStatus) {
  switch (status) {
    case "Superseded":
      return {
        label: "Updated",
        className:
          "bg-[var(--state-caution-bg)] text-[var(--state-caution-fg)]",
      };
    case "Disputed":
      return {
        label: "Needs Review",
        className:
          "bg-[var(--state-conflict-bg)] text-[var(--state-conflict-fg)]",
      };
    case "Active":
    default:
      return {
        label: "Supported",
        className:
          "bg-[var(--state-verified-bg)] text-[var(--state-verified-fg)]",
      };
  }
}

export default function KnowledgeVaultView({
  mockMode,
  cards,
  onInspectCitation,
  onTimelineSync,
  onSwitchToMockMode,
}: KnowledgeVaultViewProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [projectFilter, setProjectFilter] =
    useState<(typeof PROJECT_FILTERS)[number]>("All");
  const [selectedCardId, setSelectedCardId] = useState<string>(
    cards[0]?.id || ""
  );

  const [entries, setEntries] = useState<TimelineEntry[]>([]);
  const [fetchedKey, setFetchedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loading = fetchedKey !== `${mockMode}`;

  useEffect(() => {
    let cancelled = false;
    const key = `${mockMode}`;

    getTimeline(mockMode)
      .then((res) => {
        if (cancelled) return;
        const list = res.entries || [];
        setEntries(list);
        onTimelineSync?.(list);
        setError(null);
        setFetchedKey(key);
      })
      .catch((err) => {
        if (cancelled) return;
        setEntries([]);
        setError(
          err instanceof Error
            ? err.message
            : "Could not load decision history from Live API."
        );
        setFetchedKey(key);
      });

    return () => {
      cancelled = true;
    };
  }, [mockMode, onTimelineSync]);

  const q = searchQuery.trim().toLowerCase();

  const filteredCards = cards.filter((c) => {
    const matchesProj =
      projectFilter === "All" ||
      c.project.toLowerCase().includes(projectFilter.toLowerCase());
    if (!matchesProj) return false;
    if (!q) return true;
    return (
      c.title.toLowerCase().includes(q) ||
      c.summary.toLowerCase().includes(q) ||
      c.quote.toLowerCase().includes(q) ||
      c.project.toLowerCase().includes(q) ||
      c.source_document.toLowerCase().includes(q)
    );
  });

  const selectedCard =
    filteredCards.find((c) => c.id === selectedCardId) ||
    filteredCards[0] ||
    cards[0];

  const matchingHistory =
    (selectedCard &&
      entries.find(
        (e) =>
          e.project.toLowerCase() === selectedCard.project.toLowerCase() ||
          e.topic.toLowerCase().includes(selectedCard.project.toLowerCase()) ||
          e.new_claim.source_document === selectedCard.source_document ||
          e.old_claim.source_document === selectedCard.source_document
      )) ||
    entries[0];

  return (
    <main className="grid flex-1 grid-cols-1 xl:grid-cols-[minmax(0,1fr)_420px]">
      {/* Left: Search, Minimal Project Filter Pills & Saved Notes */}
      <section className="flex flex-col gap-4 p-4 md:p-6">
        <div className="relative">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--dv-text-secondary)]"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search saved notes…"
            className="w-full rounded-lg border border-[var(--dv-border)] bg-[var(--dv-surface)] py-2 pr-4 pl-10 text-[14px] text-[var(--dv-text)] placeholder:text-[var(--dv-text-secondary)] outline-none transition focus:border-[var(--dv-accent)] focus:ring-1 focus:ring-[var(--dv-accent)]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {PROJECT_FILTERS.map((proj) => {
            const active = projectFilter === proj;
            return (
              <button
                key={proj}
                type="button"
                onClick={() => setProjectFilter(proj)}
                className={`rounded-full px-4 py-1 text-[11px] font-semibold tracking-[0.2px] transition ${
                  active
                    ? "bg-[var(--dv-accent)] text-[var(--dv-accent-fg)]"
                    : "border border-[var(--dv-border)] bg-[var(--dv-surface)] text-[var(--dv-text-secondary)] hover:border-[var(--dv-accent)] hover:text-[var(--dv-text)]"
                }`}
              >
                {proj}
              </button>
            );
          })}
        </div>

        {filteredCards.length === 0 ? (
          <div className="rounded-xl border border-[var(--dv-border)] bg-[var(--dv-surface)] p-8 text-center">
            <p className="text-[15px] font-semibold text-[var(--dv-text)]">
              No matching notes
            </p>
            <p className="mt-1 text-[13px] text-[var(--dv-text-secondary)]">
              Try another keyword or clear the project filter.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            {filteredCards.map((card) => {
              const isSelected = selectedCard?.id === card.id;
              const badge = getPlainStatusBadge(card.status);
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => setSelectedCardId(card.id)}
                  className={`dv-card flex flex-col gap-1.5 rounded-xl border p-4 text-left transition ${
                    isSelected
                      ? "border-[var(--dv-accent)] bg-[var(--dv-surface)]"
                      : "border-[var(--dv-border)] bg-[var(--dv-surface)] hover:border-[var(--dv-accent)]/60"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[15px] font-semibold leading-5 text-[var(--dv-text)]">
                      {card.title}
                    </span>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tracking-[0.2px] ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                  </div>
                  <p className="line-clamp-2 text-[13px] leading-[18px] text-[var(--dv-text-secondary)]">
                    {card.summary}
                  </p>
                  <div className="mt-0.5 flex items-center justify-between text-[11px] text-[var(--dv-text-muted)]">
                    <span>
                      {card.project} · {card.date}
                    </span>
                    <span className="font-mono">{card.source_document}</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Right: Quiet Saved Note & Decision History Panel */}
      <aside className="flex flex-col gap-6 border-t border-[var(--dv-border)] bg-[var(--dv-surface-low)] p-6 xl:border-t-0 xl:border-l">
        {selectedCard && (
          <div className="flex flex-col gap-2">
            <span className="text-[11px] font-semibold tracking-[0.3px] text-[var(--dv-text-secondary)]">
              Saved Note
            </span>
            <h2 className="font-headline text-[22px] font-semibold leading-[28px] tracking-[-0.15px] text-[var(--dv-text)]">
              {selectedCard.title}
            </h2>
            <p className="text-[14px] leading-[21px] text-[var(--dv-text-secondary)]">
              {selectedCard.summary}
            </p>
            <div className="pt-1">
              <button
                type="button"
                onClick={() => onInspectCitation(cardToCitation(selectedCard))}
                className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--dv-accent)] hover:underline"
              >
                <span>Inspect source quote ({selectedCard.source_document})</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Decision History Card */}
        <div className="dv-card flex flex-col gap-4 rounded-xl border border-[var(--dv-border)] bg-[var(--dv-surface)] p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[15px] font-semibold text-[var(--dv-text)]">
              Decision History
            </h3>
            {matchingHistory && (
              <span className="font-mono text-[11px] text-[var(--dv-text-muted)]">
                {matchingHistory.version_from} → {matchingHistory.version_to}
              </span>
            )}
          </div>

          {error && !mockMode && (
            <div className="flex flex-col gap-2 rounded-lg bg-[var(--state-conflict-bg)] p-3 text-[12px] text-[var(--state-conflict-fg)]">
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>Live timeline unavailable: {error}</span>
              </div>
              <button
                type="button"
                onClick={onSwitchToMockMode}
                className="self-start rounded-full bg-[var(--dv-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--dv-text)]"
              >
                Switch to Mock Mode
              </button>
            </div>
          )}

          {loading ? (
            <div className="flex flex-col gap-2 py-4">
              <div className="flex items-center gap-2 text-[13px] text-[var(--dv-text-secondary)]">
                <Loader2 className="h-4 w-4 animate-spin text-[var(--dv-accent)]" />
                <span>Loading decision history...</span>
              </div>
              <ColdStartNotice active={loading} mockMode={mockMode} />
            </div>
          ) : matchingHistory ? (
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5 rounded-lg bg-[var(--dv-surface-low)] p-3">
                  <span className="text-[11px] font-semibold tracking-[0.2px] text-[var(--dv-text-secondary)]">
                    Earlier Decision
                  </span>
                  <p className="text-[13px] leading-[18px] text-[var(--dv-text)]">
                    {matchingHistory.old_claim.claim}
                  </p>
                  <span className="font-mono text-[11px] text-[var(--dv-text-muted)]">
                    {matchingHistory.old_claim.date}
                  </span>
                </div>

                <div className="flex flex-col gap-1.5 rounded-lg bg-[var(--state-caution-bg)] p-3">
                  <span className="text-[11px] font-semibold tracking-[0.2px] text-[var(--state-caution-fg)]">
                    Updated Decision
                  </span>
                  <p className="text-[13px] leading-[18px] text-[var(--state-caution-fg)]">
                    {matchingHistory.new_claim.claim}
                  </p>
                  <span className="font-mono text-[11px] text-[var(--state-caution-fg)]/80">
                    {matchingHistory.new_claim.date}
                  </span>
                </div>
              </div>

              {entries.length > 1 && (
                <div className="flex flex-col gap-1.5 border-t border-[var(--dv-border)] pt-3">
                  <span className="text-[11px] font-semibold text-[var(--dv-text-secondary)]">
                    Other tracked updates ({entries.length})
                  </span>
                  {entries.slice(0, 4).map((entry) => (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between gap-2 rounded-lg bg-[var(--dv-surface-low)] px-3 py-2 text-[12px]"
                    >
                      <span className="truncate font-medium text-[var(--dv-text)]">
                        {entry.topic}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-[var(--dv-text-muted)]">
                        {entry.project}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <p className="text-[13px] text-[var(--dv-text-secondary)]">
              No conflicting versions detected for this note.
            </p>
          )}
        </div>
      </aside>
    </main>
  );
}
