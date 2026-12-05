"use client";

import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Search,
  Radar,
  ArrowRight,
  FileText,
  FolderGit2,
  X,
  LayoutDashboard,
  Archive,
  Network,
  BarChart3,
  Plug,
  Plus,
} from "lucide-react";
import type { Citation, MemoryCard } from "@/lib/api";
import { getCardTypeBadgeClass } from "./CitationDrawer";

export type CommandTabId = "workspace" | "vault" | "graph" | "insights" | "connections";

interface CommandPaletteProps {
  open: boolean;
  cards: MemoryCard[];
  onClose: () => void;
  onSelectTab: (tab: CommandTabId) => void;
  onInspectCitation: (citation: Citation) => void;
  onRunRadarQuery: (query: string) => void;
  onOpenAddKnowledge: () => void;
}

const VIEW_SHORTCUTS: Array<{
  id: CommandTabId;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: "workspace",
    label: "Workspace",
    hint: "Cited Q&A & Live Echo Radar",
    icon: LayoutDashboard,
  },
  {
    id: "vault",
    label: "Memory Vault",
    hint: "Searchable memory library & evolution",
    icon: Archive,
  },
  {
    id: "graph",
    label: "Knowledge Graph",
    hint: "Interactive node & conflict topology",
    icon: Network,
  },
  {
    id: "insights",
    label: "Insights & Gaps",
    hint: "Coverage, stability & missing docs",
    icon: BarChart3,
  },
  {
    id: "connections",
    label: "Connections",
    hint: "Google Workspace, GitHub, Slack & Teams",
    icon: Plug,
  },
];

export default function CommandPalette({
  open,
  cards,
  onClose,
  onSelectTab,
  onInspectCitation,
  onRunRadarQuery,
  onOpenAddKnowledge,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const focusTimer = setTimeout(() => {
      inputRef.current?.focus();
    }, 40);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      clearTimeout(focusTimer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  const trimmed = query.trim();
  const q = trimmed.toLowerCase();

  const matchedViews = VIEW_SHORTCUTS.filter(
    (v) =>
      !q ||
      v.label.toLowerCase().includes(q) ||
      v.hint.toLowerCase().includes(q)
  );

  const matchedCards = cards
    .filter(
      (c) =>
        !q ||
        c.title.toLowerCase().includes(q) ||
        c.summary.toLowerCase().includes(q) ||
        c.project.toLowerCase().includes(q) ||
        c.source_document.toLowerCase().includes(q) ||
        c.tags.some((t) => t.toLowerCase().includes(q))
    )
    .slice(0, 6);

  const handleClose = () => {
    setQuery("");
    onClose();
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="cmd-palette-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 px-4 pt-20"
          onClick={handleClose}
          role="dialog"
          aria-modal="true"
          aria-label="Global Search"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -8 }}
            transition={{ duration: 0.16 }}
            className="w-full max-w-2xl overflow-hidden rounded-2xl border border-[var(--dv-border)] bg-[var(--dv-surface)] dv-card"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 border-b border-[var(--dv-border-subtle)] px-4 py-3.5">
              <Search className="h-4 w-4 shrink-0 text-[var(--dv-accent)]" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search documents, memories, projects, decisions, or run Echo Radar..."
                className="flex-1 bg-transparent text-sm text-[var(--dv-text)] placeholder-[var(--dv-text-muted)] outline-none"
              />
              <button
                type="button"
                onClick={handleClose}
                className="rounded-md border border-[var(--dv-border)] bg-[var(--dv-bg)] p-1 text-[var(--dv-text-secondary)] hover:text-[var(--dv-text)]"
                aria-label="Close global search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="max-h-[420px] space-y-4 overflow-y-auto p-3">
              {trimmed && (
                <div>
                  <p className="mb-1.5 px-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--dv-text-muted)]">
                    Echo Radar Action
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      onRunRadarQuery(trimmed);
                      handleClose();
                    }}
                    className="flex w-full items-center justify-between rounded-xl border border-[var(--dv-sand)]/45 bg-[var(--dv-elevated)] px-3.5 py-2.5 text-left transition hover:bg-[var(--dv-hover)]"
                  >
                    <span className="flex items-center gap-2.5 text-xs font-medium text-[var(--dv-text)]">
                      <Radar className="h-4 w-4 text-[var(--dv-accent)]" />
                      Run Echo Radar in Workspace for &ldquo;{trimmed}&rdquo;
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 text-[var(--dv-accent)]" />
                  </button>
                </div>
              )}

              <div>
                <p className="mb-1.5 px-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--dv-text-muted)]">
                  Navigation &amp; Actions
                </p>
                <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                  {matchedViews.map(({ id, label, hint, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        onSelectTab(id);
                        handleClose();
                      }}
                      className="flex items-center justify-between rounded-lg border border-transparent px-3 py-2 text-left transition hover:border-[var(--dv-border)] hover:bg-[var(--dv-elevated)]"
                    >
                      <div className="flex items-center gap-2.5">
                        <Icon className="h-4 w-4 text-[var(--dv-accent)]" />
                        <div>
                          <p className="text-xs font-medium text-[var(--dv-text)]">
                            {label}
                          </p>
                          <p className="text-[11px] text-[var(--dv-text-muted)]">
                            {hint}
                          </p>
                        </div>
                      </div>
                      <ArrowRight className="h-3.5 w-3.5 text-[var(--dv-text-muted)]" />
                    </button>
                  ))}

                  <button
                    type="button"
                    onClick={() => {
                      handleClose();
                      onOpenAddKnowledge();
                    }}
                    className="flex items-center justify-between rounded-lg border border-transparent px-3 py-2 text-left transition hover:border-[var(--dv-border)] hover:bg-[var(--dv-elevated)]"
                  >
                    <div className="flex items-center gap-2.5">
                      <Plus className="h-4 w-4 text-[var(--dv-accent)]" />
                      <div>
                        <p className="text-xs font-medium text-[var(--dv-text)]">
                          Add Knowledge
                        </p>
                        <p className="text-[11px] text-[var(--dv-text-muted)]">
                          Upload doc or run demo preset
                        </p>
                      </div>
                    </div>
                    <ArrowRight className="h-3.5 w-3.5 text-[var(--dv-text-muted)]" />
                  </button>
                </div>
              </div>

              <div>
                <p className="mb-1.5 px-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--dv-text-muted)]">
                  Memory Records ({matchedCards.length})
                </p>
                {matchedCards.length === 0 ? (
                  <p className="px-3 py-4 text-xs text-[var(--dv-text-muted)]">
                    No memory records match &ldquo;{trimmed}&rdquo;.
                  </p>
                ) : (
                  <div className="space-y-1">
                    {matchedCards.map((card) => (
                      <button
                        key={card.id}
                        type="button"
                        onClick={() => {
                          onInspectCitation({
                            card_id: card.id,
                            source_document: card.source_document,
                            project: card.project,
                            date: card.date,
                            type: card.type,
                            quote: card.quote,
                            summary: card.summary,
                            people: card.people,
                            tags: card.tags,
                            confidence: card.confidence,
                          });
                          handleClose();
                        }}
                        className="flex w-full items-start justify-between gap-3 rounded-lg border border-transparent px-3 py-2.5 text-left transition hover:border-[var(--dv-border)] hover:bg-[var(--dv-elevated)]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="mb-1 flex items-center gap-2">
                            <span
                              className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold ${getCardTypeBadgeClass(
                                card.type
                              )}`}
                            >
                              {card.type}
                            </span>
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--dv-accent-secondary)]">
                              <FolderGit2 className="h-3 w-3" />
                              {card.project}
                            </span>
                            <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[var(--dv-text-muted)]">
                              <FileText className="h-3 w-3" />
                              {card.source_document}
                            </span>
                          </div>
                          <p className="truncate text-xs font-medium text-[var(--dv-text)]">
                            {card.title}
                          </p>
                        </div>
                        <span className="shrink-0 font-mono text-[10px] text-[var(--dv-text-muted)]">
                          {card.date}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-[var(--dv-border-subtle)] bg-[var(--dv-bg)] px-4 py-2 text-[11px] text-[var(--dv-text-muted)]">
              <span>Select any item to inspect exact source quote</span>
              <span className="font-mono text-[var(--dv-text-secondary)]">
                ESC to close
              </span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
