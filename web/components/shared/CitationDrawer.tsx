"use client";

import React, { useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  X,
  FileText,
  Calendar,
  FolderGit2,
  Users,
  Tag,
  Quote,
  Sparkles,
} from "lucide-react";
import type { Citation, MemoryCardType } from "@/lib/api";
import FeedbackControls from "./FeedbackControls";

interface CitationDrawerProps {
  citation: Citation | null;
  mockMode: boolean;
  onClose: () => void;
  onToast?: (message: string) => void;
}

export function getCardTypeBadgeClass(type: MemoryCardType): string {
  switch (type) {
    case "DECISION":
      return "border-[var(--state-verified)]/35 bg-[var(--state-verified)]/12 text-[var(--state-verified)]";
    case "PROBLEM":
      return "border-[var(--state-conflict)]/35 bg-[var(--state-conflict)]/12 text-[var(--state-conflict)]";
    case "SOLUTION":
      return "border-[var(--dv-accent)]/35 bg-[var(--dv-elevated)] text-[var(--dv-accent)]";
    case "LESSON":
      return "border-[var(--state-caution)]/35 bg-[var(--state-caution)]/12 text-[var(--state-caution)]";
    case "WARNING":
      return "border-[var(--state-conflict)]/40 bg-[var(--state-conflict)]/15 text-[var(--state-conflict)]";
    case "PROJECT_UPDATE":
      return "border-[var(--dv-slate)]/35 bg-[var(--dv-slate)]/12 text-[var(--dv-slate)]";
    case "EVENT":
      return "border-[var(--dv-border)] bg-[var(--dv-elevated)] text-[var(--dv-text-secondary)]";
    default:
      return "border-[var(--dv-border)] bg-[var(--dv-elevated)] text-[var(--dv-text-secondary)]";
  }
}

export default function CitationDrawer({
  citation,
  mockMode,
  onClose,
  onToast,
}: CitationDrawerProps) {
  useEffect(() => {
    if (!citation) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [citation, onClose]);

  return (
    <AnimatePresence>
      {citation && (
        <motion.div
          key="citation-drawer-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex justify-end bg-black/30"
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-label="Citation Evidence Inspector"
        >
          <motion.aside
            key={citation.card_id}
            initial={{ x: 440, opacity: 0.7 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 440, opacity: 0 }}
            transition={{ type: "spring", stiffness: 380, damping: 36 }}
            className="flex h-full w-full max-w-lg flex-col border-l border-[var(--dv-border)] bg-[var(--dv-surface)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--dv-border-subtle)] px-6 py-4">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--dv-border)] bg-[var(--dv-bg)] text-[var(--dv-accent)]">
                  <FileText className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--dv-text-muted)]">
                    Source Inspector
                  </p>
                  <h2 className="truncate font-mono text-sm font-semibold text-[var(--dv-text)]">
                    {citation.source_document}
                  </h2>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <kbd className="hidden rounded border border-[var(--dv-border)] bg-[var(--dv-bg)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--dv-text-muted)] sm:inline-block">
                  ESC
                </kbd>
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-[var(--dv-border)] bg-[var(--dv-bg)] p-1.5 text-[var(--dv-text-secondary)] transition hover:bg-[var(--dv-elevated)] hover:text-[var(--dv-text)]"
                  aria-label="Close source inspector"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-6">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center rounded-md border px-2.5 py-0.5 text-[11px] font-semibold tracking-wide ${getCardTypeBadgeClass(
                    citation.type
                  )}`}
                >
                  {citation.type}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--dv-border)] bg-[var(--dv-bg)] px-2.5 py-0.5 text-xs font-medium text-[var(--dv-text)]">
                  <FolderGit2 className="h-3.5 w-3.5 text-[var(--dv-accent-secondary)]" />
                  {citation.project}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--dv-border-subtle)] bg-[var(--dv-bg)] px-2.5 py-0.5 font-mono text-xs text-[var(--dv-text-secondary)]">
                  <Calendar className="h-3 w-3" />
                  {citation.date}
                </span>
              </div>

              {citation.summary && (
                <div className="space-y-1.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--dv-text-muted)]">
                    Memory Summary
                  </h3>
                  <p className="rounded-lg border border-[var(--dv-border-subtle)] bg-[var(--dv-bg)] p-3.5 text-sm leading-relaxed text-[var(--dv-text)]">
                    {citation.summary}
                  </p>
                </div>
              )}

              <div className="rounded-xl border border-[var(--state-verified)]/30 bg-[var(--state-verified)]/8 p-4">
                <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--state-verified)]">
                  <Quote className="h-3.5 w-3.5" />
                  Exact Supporting Quote
                </div>
                <blockquote className="border-l-2 border-[var(--state-verified)]/60 pl-3.5 text-sm leading-relaxed text-[var(--dv-text)]">
                  &ldquo;{citation.quote}&rdquo;
                </blockquote>
              </div>

              <div className="grid grid-cols-1 gap-4 rounded-xl border border-[var(--dv-border-subtle)] bg-[var(--dv-bg)] p-4 sm:grid-cols-2">
                <div>
                  <div className="mb-1 flex items-center gap-1.5 text-xs font-medium text-[var(--dv-text-muted)]">
                    <Sparkles className="h-3.5 w-3.5 text-[var(--dv-accent)]" />
                    Memory ID
                  </div>
                  <p className="font-mono text-xs text-[var(--dv-text)]">
                    {citation.card_id}
                  </p>
                </div>
                {typeof citation.confidence === "number" && (
                  <div>
                    <div className="mb-1 text-xs font-medium text-[var(--dv-text-muted)]">
                      Verification Confidence
                    </div>
                    <p className="font-mono text-xs font-semibold text-[var(--state-verified)]">
                      {Math.round(citation.confidence * 100)}% verified
                    </p>
                  </div>
                )}
              </div>

              {citation.people && citation.people.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--dv-text-muted)]">
                    <Users className="h-3.5 w-3.5 text-[var(--dv-accent-secondary)]" />
                    Attributed Owners
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {citation.people.map((person) => (
                      <span
                        key={person}
                        className="rounded-full border border-[var(--dv-border-subtle)] bg-[var(--dv-bg)] px-2.5 py-1 text-xs text-[var(--dv-text)]"
                      >
                        {person}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {citation.tags && citation.tags.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--dv-text-muted)]">
                    <Tag className="h-3.5 w-3.5 text-[var(--dv-accent-secondary)]" />
                    Tags
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {citation.tags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-md border border-[var(--dv-border-subtle)] bg-[var(--dv-bg)] px-2 py-0.5 font-mono text-xs text-[var(--dv-text-secondary)]"
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="rounded-lg border border-[var(--dv-border-subtle)] bg-[var(--dv-bg)] p-4">
                <p className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-[var(--dv-text-muted)]">
                  Adaptive Memory Feedback
                </p>
                <FeedbackControls
                  key={citation.card_id}
                  targetId={citation.card_id}
                  targetType="card"
                  mockMode={mockMode}
                  onAdapted={onToast}
                />
              </div>
            </div>

            <div className="border-t border-[var(--dv-border-subtle)] px-6 py-3.5 text-right">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-[var(--dv-border)] bg-[var(--dv-elevated)] px-4 py-1.5 text-xs font-medium text-[var(--dv-text)] transition hover:bg-[var(--dv-hover)]"
              >
                Close
              </button>
            </div>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
