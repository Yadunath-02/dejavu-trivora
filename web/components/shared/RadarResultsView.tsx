"use client";

import React from "react";
import { motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Compass,
  FileText,
  FolderGit2,
  Radar,
  ShieldAlert,
  UserCheck,
} from "lucide-react";
import type { Citation, EchoRadarResponse, RadarMatch } from "@/lib/api";
import { getRoleRadarInsight, type UserRole } from "@/lib/rolePerspective";
import { getCardTypeBadgeClass } from "./CitationDrawer";
import FeedbackControls from "./FeedbackControls";

interface RadarResultsViewProps {
  result: EchoRadarResponse;
  mockMode: boolean;
  activeRole?: UserRole;
  showFeedback?: boolean;
  reviewedCollisionIds?: string[];
  onToggleReviewed?: (collisionId: string) => void;
  onInspectCitation?: (citation: Citation) => void;
  onToast?: (message: string) => void;
}

function matchToCitation(match: RadarMatch): Citation {
  return {
    card_id: match.card_id || match.id,
    source_document: match.source_document,
    project: match.project,
    date: match.date,
    type: match.type,
    quote: match.quote,
    summary: match.title,
    people: match.people,
    tags: match.tags,
    confidence: match.similarity_score,
  };
}

export default function RadarResultsView({
  result,
  mockMode,
  activeRole = "All Roles",
  showFeedback = false,
  reviewedCollisionIds = [],
  onToggleReviewed,
  onInspectCitation,
  onToast,
}: RadarResultsViewProps) {
  return (
    <div className="space-y-4">
      {/* Memory Collision Warnings */}
      {result.collisions && result.collisions.length > 0 && (
        <div className="space-y-3">
          {result.collisions.map((collision) => {
            const isReviewed = reviewedCollisionIds.includes(collision.id);
            return (
              <motion.div
                key={collision.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2 }}
                className={`rounded-2xl border p-4 transition ${
                  isReviewed
                    ? "border-[var(--state-verified)]/35 bg-[var(--dv-bg)]"
                    : "border-[var(--state-conflict)]/50 bg-[var(--state-conflict)]/8"
                }`}
              >
                <div className="mb-2.5 flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5">
                    <span
                      className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${
                        isReviewed
                          ? "border-[var(--state-verified)]/40 bg-[var(--state-verified)]/12 text-[var(--state-verified)]"
                          : "border-[var(--state-conflict)]/40 bg-[var(--state-conflict)]/12 text-[var(--state-conflict)]"
                      }`}
                    >
                      {isReviewed ? (
                        <CheckCircle2 className="h-4 w-4" />
                      ) : (
                        <ShieldAlert className="h-4 w-4" />
                      )}
                    </span>
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                            isReviewed
                              ? "bg-[var(--state-verified)]/15 text-[var(--state-verified)]"
                              : "bg-[var(--state-conflict)]/15 text-[var(--state-conflict)]"
                          }`}
                        >
                          <AlertTriangle className="h-3 w-3" />
                          {isReviewed
                            ? "Collision Reviewed"
                            : "Memory Collision"}
                        </span>
                        <span className="rounded-full bg-[var(--state-caution)]/15 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-[var(--state-caution)]">
                          {collision.severity}
                        </span>
                      </div>
                      <h3 className="mt-1 text-sm font-semibold text-[var(--dv-text)]">
                        {collision.title.replace(
                          /^MEMORY COLLISION WARNING:\s*/i,
                          ""
                        )}
                      </h3>
                    </div>
                  </div>

                  {onToggleReviewed && (
                    <button
                      type="button"
                      onClick={() => onToggleReviewed(collision.id)}
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                        isReviewed
                          ? "border-[var(--state-verified)]/40 bg-[var(--state-verified)]/12 text-[var(--state-verified)]"
                          : "border-[var(--dv-border)] bg-[var(--dv-surface)] text-[var(--dv-text)] hover:border-[var(--dv-accent)]"
                      }`}
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      {isReviewed ? "Reviewed" : "Mark Reviewed"}
                    </button>
                  )}
                </div>

                <p className="mb-3 text-xs leading-relaxed text-[var(--dv-text-secondary)]">
                  {collision.summary}
                </p>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div className="rounded-xl border border-[var(--state-verified)]/30 bg-[var(--dv-bg)] p-3">
                    <div className="mb-1 flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-[var(--state-verified)]">
                        {collision.side_a.project}
                      </span>
                      <span className="font-mono text-[10px] text-[var(--dv-text-muted)]">
                        {collision.side_a.date}
                      </span>
                    </div>
                    <p className="text-xs font-medium text-[var(--dv-text)]">
                      {collision.side_a.claim}
                    </p>
                    <p className="mt-1.5 border-l-2 border-[var(--state-verified)]/50 pl-2 text-[11px] italic text-[var(--dv-text-secondary)]">
                      &ldquo;{collision.side_a.quote}&rdquo;
                    </p>
                  </div>

                  <div className="rounded-xl border border-[var(--state-conflict)]/35 bg-[var(--dv-bg)] p-3">
                    <div className="mb-1 flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-[var(--state-conflict)]">
                        {collision.side_b.project}
                      </span>
                      <span className="font-mono text-[10px] text-[var(--dv-text-muted)]">
                        {collision.side_b.date}
                      </span>
                    </div>
                    <p className="text-xs font-medium text-[var(--dv-text)]">
                      {collision.side_b.claim}
                    </p>
                    <p className="mt-1.5 border-l-2 border-[var(--state-conflict)]/50 pl-2 text-[11px] italic text-[var(--dv-text-secondary)]">
                      &ldquo;{collision.side_b.quote}&rdquo;
                    </p>
                  </div>
                </div>

                <div className="mt-3 rounded-xl border border-[var(--state-caution)]/30 bg-[var(--state-caution)]/8 px-3 py-2 text-[11px] leading-relaxed text-[var(--dv-text)]">
                  <span className="font-semibold text-[var(--state-caution)]">
                    Why this matters:{" "}
                  </span>
                  {collision.recommendation}
                </div>
              </motion.div>
            );
          })}
        </div>
      )}

      {/* Surfaced Cross-Project Matches */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--dv-text-muted)]">
            <Radar className="h-3.5 w-3.5 text-[var(--dv-accent)]" />
            Historical Discoveries ({result.matches.length})
          </div>
          {activeRole !== "All Roles" && (
            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--dv-sand)]/40 bg-[var(--dv-elevated)] px-2.5 py-0.5 text-[10px] font-medium text-[var(--dv-accent)]">
              <UserCheck className="h-3 w-3" />
              {activeRole}
            </span>
          )}
        </div>

        {result.matches.length === 0 ? (
          <div className="rounded-xl border border-[var(--dv-border-subtle)] bg-[var(--dv-bg)] p-5 text-center text-xs text-[var(--dv-text-muted)]">
            No cross-project echoes surfaced for this context yet.
          </div>
        ) : (
          <div className="space-y-3">
            {result.matches.map((match, idx) => {
              const roleInsight = getRoleRadarInsight(match, activeRole);
              return (
                <motion.div
                  key={match.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.18, delay: idx * 0.04 }}
                  className="rounded-xl border border-[var(--dv-border-subtle)] bg-[var(--dv-bg)] p-4 transition hover:border-[var(--dv-border)]"
                >
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded border border-[var(--dv-border)] bg-[var(--dv-surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--dv-accent)]">
                        <FolderGit2 className="h-3 w-3" />
                        {match.project}
                      </span>
                      <span
                        className={`inline-flex items-center rounded border px-2 py-0.5 text-[10px] font-semibold ${getCardTypeBadgeClass(
                          match.type
                        )}`}
                      >
                        {match.type}
                      </span>
                      {onInspectCitation ? (
                        <button
                          type="button"
                          onClick={() =>
                            onInspectCitation(matchToCitation(match))
                          }
                          className="inline-flex items-center gap-1 rounded border border-[var(--dv-border)] bg-[var(--dv-surface)] px-2 py-0.5 font-mono text-[11px] text-[var(--dv-text-secondary)] transition hover:border-[var(--dv-accent)] hover:text-[var(--dv-accent)]"
                        >
                          <FileText className="h-3 w-3" />
                          {match.source_document}
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[var(--dv-text-muted)]">
                          {match.source_document}
                        </span>
                      )}
                    </div>

                    <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[var(--dv-text-muted)]">
                      <Calendar className="h-3 w-3" />
                      {match.date}
                    </span>
                  </div>

                  {match.title && (
                    <h4 className="mb-1.5 text-xs font-semibold text-[var(--dv-text)]">
                      {match.title}
                    </h4>
                  )}

                  {roleInsight && (
                    <div className="mb-2.5 flex items-start gap-2 rounded-xl border border-[var(--dv-sand)]/35 bg-[var(--dv-elevated)] px-2.5 py-1.5 text-[11px] text-[var(--dv-text)]">
                      <UserCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--dv-accent)]" />
                      <span>{roleInsight}</span>
                    </div>
                  )}

                  <blockquote className="mb-3 border-l-2 border-[var(--dv-border)] pl-2.5 text-[11px] italic leading-relaxed text-[var(--dv-text-secondary)]">
                    &ldquo;{match.quote}&rdquo;
                  </blockquote>

                  <div className="space-y-2 text-[11px]">
                    <div className="rounded-xl border border-[var(--dv-border-subtle)] bg-[var(--dv-surface)] p-2.5">
                      <span className="mb-0.5 flex items-center gap-1 font-semibold text-[var(--dv-accent)]">
                        <Compass className="h-3 w-3" />
                        Why it&apos;s relevant
                      </span>
                      <p className="leading-relaxed text-[var(--dv-text-secondary)]">
                        {match.relevance_reason}
                      </p>
                    </div>

                    <div className="rounded-xl border border-[var(--state-caution)]/25 bg-[var(--state-caution)]/8 p-2.5">
                      <span className="mb-0.5 flex items-center gap-1 font-semibold text-[var(--state-caution)]">
                        <ArrowRight className="h-3 w-3" />
                        What to check
                      </span>
                      <p className="leading-relaxed text-[var(--dv-text)]">
                        {match.actionable_takeaway}
                      </p>
                    </div>
                  </div>

                  {showFeedback && (
                    <div className="mt-3 border-t border-[var(--dv-border-subtle)] pt-2.5">
                      <FeedbackControls
                        targetId={match.id}
                        targetType="radar_match"
                        mockMode={mockMode}
                        onAdapted={onToast}
                      />
                    </div>
                  )}
                </motion.div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
