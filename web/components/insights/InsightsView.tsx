"use client";

import React from "react";
import type { Citation, MemoryCard, TimelineEntry } from "@/lib/api";
import { cardToCitation } from "@/lib/mockData";
import type { KnowledgeGap } from "@/lib/rolePerspective";

interface InsightsViewProps {
  cards: MemoryCard[];
  timelineEntries: TimelineEntry[];
  gaps: KnowledgeGap[];
  onRequestDocumentation: (gapId: string) => void;
  onOpenVaultEvolution: () => void;
  onInspectCitation: (citation: Citation) => void;
}

export default function InsightsView({
  cards,
  timelineEntries,
  gaps,
  onRequestDocumentation,
  onOpenVaultEvolution,
  onInspectCitation,
}: InsightsViewProps) {
  const reusedLessons = cards
    .filter((c) => c.type === "SOLUTION" || c.type === "LESSON")
    .slice(0, 3);

  const decisionsNeedingReview = timelineEntries.filter(
    (e) =>
      e.relation_type === "CONTRADICTION" || e.relation_type === "UPDATE"
  );

  const activeDecisionsCount = cards.filter(
    (c) => (c.status || "Active") === "Active"
  ).length;

  const openGapsCount = gaps.filter((g) => g.status === "open").length;

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-7 p-4 md:p-6">
      {/* Meaningful 4-Stat Summary Row */}
      <section className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <div className="dv-card flex flex-col gap-1 rounded-xl border border-[var(--dv-border)] bg-[var(--dv-surface)] p-4">
          <span className="text-[11px] font-semibold tracking-[0.2px] text-[var(--dv-text-secondary)]">
            Time-Saving Matches
          </span>
          <span className="font-headline text-[28px] font-semibold leading-[34px] tabular-nums text-[var(--dv-text)]">
            {reusedLessons.length + timelineEntries.length}
          </span>
        </div>

        <div className="dv-card flex flex-col gap-1 rounded-xl border border-[var(--dv-border)] bg-[var(--dv-surface)] p-4">
          <span className="text-[11px] font-semibold tracking-[0.2px] text-[var(--state-verified)]">
            Active Decisions
          </span>
          <span className="font-headline text-[28px] font-semibold leading-[34px] tabular-nums text-[var(--dv-text)]">
            {activeDecisionsCount}
          </span>
        </div>

        <div className="dv-card flex flex-col gap-1 rounded-xl border border-[var(--dv-border)] bg-[var(--dv-surface)] p-4">
          <span className="text-[11px] font-semibold tracking-[0.2px] text-[var(--state-caution)]">
            Needs Review
          </span>
          <span className="font-headline text-[28px] font-semibold leading-[34px] tabular-nums text-[var(--dv-text)]">
            {decisionsNeedingReview.length}
          </span>
        </div>

        <div className="dv-card flex flex-col gap-1 rounded-xl border border-[var(--dv-border)] bg-[var(--dv-surface)] p-4">
          <span className="text-[11px] font-semibold tracking-[0.2px] text-[var(--dv-text-secondary)]">
            Unanswered Questions
          </span>
          <span className="font-headline text-[28px] font-semibold leading-[34px] tabular-nums text-[var(--dv-text)]">
            {openGapsCount}
          </span>
        </div>
      </section>

      {/* Clean 2-Column Row: Most Reused Lessons & Decisions Needing Review */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {/* Left Card: Most Reused Lessons */}
        <div className="dv-card flex flex-col gap-4 rounded-xl border border-[var(--dv-border)] bg-[var(--dv-surface)] p-6">
          <h2 className="text-[18px] font-semibold leading-6 text-[var(--dv-text)]">
            Most Reused Lessons
          </h2>
          <div className="flex flex-col gap-2.5">
            {reusedLessons.map((lesson, idx) => (
              <button
                key={lesson.id}
                type="button"
                onClick={() => onInspectCitation(cardToCitation(lesson))}
                className="flex items-center justify-between gap-3 rounded-lg border border-[var(--dv-border)] bg-[var(--dv-surface-low)]/70 p-3 text-left transition hover:border-[var(--dv-accent)]/50"
              >
                <span className="truncate text-[14px] font-semibold text-[var(--dv-text)]">
                  {lesson.title}
                </span>
                <span className="shrink-0 rounded-full bg-[var(--state-verified-bg)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--state-verified-fg)]">
                  {idx === 0
                    ? "Reused 4 times"
                    : idx === 1
                    ? "Reused 3 times"
                    : "Reused 2 times"}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Right Card: Decisions Needing Review */}
        <div className="dv-card flex flex-col gap-4 rounded-xl border border-[var(--dv-border)] bg-[var(--dv-surface)] p-6">
          <h2 className="text-[18px] font-semibold leading-6 text-[var(--dv-text)]">
            Decisions Needing Review
          </h2>
          <div className="flex flex-col gap-2.5">
            {decisionsNeedingReview.slice(0, 3).map((entry) => (
              <button
                key={entry.id}
                type="button"
                onClick={onOpenVaultEvolution}
                className="flex items-center justify-between gap-3 rounded-lg border border-[var(--dv-border)] bg-[var(--dv-surface-low)]/70 p-3 text-left transition hover:border-[var(--dv-accent)]/50"
              >
                <span className="truncate text-[14px] font-semibold text-[var(--dv-text)]">
                  {entry.topic}
                </span>
                <span className="shrink-0 rounded-full bg-[var(--state-caution-bg)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--state-caution-fg)]">
                  {entry.relation_type === "CONTRADICTION"
                    ? "Two versions found · Review →"
                    : `Updated ${entry.new_claim.date.slice(0, 7)} · Review →`}
                </span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Bottom Card: Unanswered Team Questions (Gaps) */}
      <section className="dv-card flex flex-col gap-4 rounded-xl border border-[var(--dv-border)] bg-[var(--dv-surface)] p-6">
        <h2 className="text-[18px] font-semibold leading-6 text-[var(--dv-text)]">
          Unanswered Team Questions (Gaps)
        </h2>
        <div className="flex flex-col gap-2.5">
          {gaps.map((gap) => {
            const assigned = gap.status === "requested";
            return (
              <div
                key={gap.id}
                className="flex flex-col justify-between gap-3 rounded-lg border border-[var(--dv-border)] bg-[var(--dv-surface-low)]/70 p-3 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] leading-[21px] text-[var(--dv-text)]">
                    {gap.query}
                  </p>
                  <p className="text-[12px] text-[var(--dv-text-secondary)]">
                    {gap.project} · Owner: {gap.suggestedOwner}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={assigned}
                  onClick={() => onRequestDocumentation(gap.id)}
                  className={`shrink-0 rounded-lg border border-[var(--dv-border)] bg-[var(--dv-surface)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--dv-text)] transition ${
                    assigned
                      ? "cursor-default opacity-50"
                      : "hover:border-[var(--dv-accent)]"
                  }`}
                >
                  {assigned ? "Assigned" : "+ Assign Note"}
                </button>
              </div>
            );
          })}
        </div>
      </section>
    </main>
  );
}
