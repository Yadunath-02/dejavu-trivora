"use client";

import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  X,
  Upload,
  Sparkles,
  Loader2,
  CheckCircle2,
  AlertCircle,
  FileText,
  FolderGit2,
  Calendar,
  Radar,
  ArrowRight,
  ShieldAlert,
  Play,
} from "lucide-react";
import {
  ingestDocument,
  runEchoRadar,
  type Citation,
  type EchoRadarResponse,
  type MemoryCard,
  type SourceType,
} from "@/lib/api";
import { DEMO_INGEST_PRESETS, type DemoIngestPreset } from "@/lib/mockData";
import { getCardTypeBadgeClass } from "./CitationDrawer";
import ColdStartNotice from "./ColdStartNotice";

interface AddKnowledgeDrawerProps {
  open: boolean;
  mockMode: boolean;
  autoScanOnIngest?: boolean;
  onClose: () => void;
  onToast: (message: string) => void;
  onCardsExtracted: (cards: MemoryCard[]) => void;
  onInspectCitation: (citation: Citation) => void;
  onViewInWorkspace: (query: string) => void;
  onIngestionComplete?: (docTitle: string, count: number) => void;
}

const SOURCE_TYPES: Array<{ value: SourceType; label: string }> = [
  { value: "meeting", label: "Meeting Transcript" },
  { value: "report", label: "Incident / Perf Report" },
  { value: "email", label: "Engineering Email" },
  { value: "doc", label: "Architecture / PDF Doc" },
];

const PROJECT_CHOICES = [
  "Project Alpha",
  "Project Beta",
  "Project Gamma",
  "Platform Core",
  "Operations",
];

type ProcessPhase =
  | "idle"
  | "uploading"
  | "extracting"
  | "scanning"
  | "complete";

export default function AddKnowledgeDrawer({
  open,
  mockMode,
  autoScanOnIngest = true,
  onClose,
  onToast,
  onCardsExtracted,
  onInspectCitation,
  onViewInWorkspace,
  onIngestionComplete,
}: AddKnowledgeDrawerProps) {
  const [title, setTitle] = useState("");
  const [project, setProject] = useState("Project Beta");
  const [sourceType, setSourceType] = useState<SourceType>("meeting");
  const [content, setContent] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [loadedFileName, setLoadedFileName] = useState<string | null>(null);
  const [phase, setPhase] = useState<ProcessPhase>("idle");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [cards, setCards] = useState<MemoryCard[]>([]);
  const [radarResult, setRadarResult] = useState<EchoRadarResponse | null>(null);
  const [lastQueryContext, setLastQueryContext] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const handleFileRead = async (file: File) => {
    const ext = file.name.split(".").pop()?.toLowerCase();
    if (ext !== "txt" && ext !== "md" && ext !== "pdf") {
      setError("Supported formats: .pdf, .txt, and .md files.");
      return;
    }

    try {
      let text = "";
      if (ext === "pdf") {
        const buffer = await file.arrayBuffer();
        const raw = new TextDecoder("latin1").decode(buffer);
        const extractedRuns = Array.from(raw.matchAll(/\(([^()]{4,})\)/g))
          .map((m) => m[1].replace(/\\[nrt]/g, " ").trim())
          .filter((s) => /[a-zA-Z]{3,}/.test(s));
        text =
          extractedRuns.length > 0
            ? extractedRuns.join("\n")
            : `PDF Document: ${file.name}\nSize: ${Math.round(
                file.size / 1024
              )} KB\nContent prepared for ingestion.`;
        setSourceType("doc");
      } else {
        text = await file.text();
      }

      setContent(text);
      if (!title.trim()) {
        setTitle(file.name);
      }
      setLoadedFileName(file.name);
      setError(null);
    } catch {
      setError("Failed to read file contents in browser.");
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleFileRead(file);
  };

  const runSubmission = async (payload: {
    docTitle: string;
    docProject: string;
    docSourceType: SourceType;
    docContent: string;
  }) => {
    setError(null);
    setCards([]);
    setRadarResult(null);
    setPhase("uploading");
    setProgress(28);

    try {
      await new Promise((r) => setTimeout(r, 140));
      setPhase("extracting");
      setProgress(62);

      const ingestRes = await ingestDocument(
        {
          title: payload.docTitle,
          project: payload.docProject,
          source_type: payload.docSourceType,
          content: payload.docContent,
        },
        mockMode
      );

      const extracted = ingestRes.cards || [];
      setCards(extracted);
      if (extracted.length > 0) {
        onCardsExtracted(extracted);
      }
      onIngestionComplete?.(payload.docTitle, extracted.length);
      onToast(
        ingestRes.message ||
          `Extracted ${extracted.length} structured memory card(s)`
      );

      const queryCtx = `${payload.docTitle}\n\n${payload.docContent}`;
      setLastQueryContext(queryCtx);

      if (autoScanOnIngest) {
        setPhase("scanning");
        setProgress(86);

        try {
          const radarRes = await runEchoRadar(
            { context: queryCtx, project: payload.docProject },
            mockMode
          );
          setRadarResult(radarRes);
        } catch (radarErr) {
          onToast(
            radarErr instanceof Error
              ? `Echo Radar error: ${radarErr.message}`
              : "Echo Radar scan failed"
          );
        }
      }

      setProgress(100);
      setPhase("complete");
    } catch (err) {
      setPhase("idle");
      setProgress(0);
      setError(
        err instanceof Error ? err.message : "Failed to ingest document."
      );
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) {
      setError("Provide both a document title and content.");
      return;
    }
    void runSubmission({
      docTitle: title.trim(),
      docProject: project,
      docSourceType: sourceType,
      docContent: content.trim(),
    });
  };

  const handleRunPreset = (preset: DemoIngestPreset) => {
    setTitle(preset.title);
    setProject(preset.project);
    setSourceType(preset.source_type);
    setContent(preset.content);
    setLoadedFileName(null);
    void runSubmission({
      docTitle: preset.title,
      docProject: preset.project,
      docSourceType: preset.source_type,
      docContent: preset.content,
    });
  };

  const busy =
    phase === "uploading" || phase === "extracting" || phase === "scanning";

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="add-knowledge-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex justify-end bg-black/30"
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-label="Add Knowledge Drawer"
        >
          <motion.aside
            initial={{ x: 560, opacity: 0.7 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 560, opacity: 0 }}
            transition={{ type: "spring", stiffness: 360, damping: 35 }}
            className="flex h-full w-full max-w-2xl flex-col border-l border-[var(--dv-border)] bg-[var(--dv-surface)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--dv-border-subtle)] px-6 py-4">
              <div>
                <h2 className="text-base font-semibold text-[var(--dv-text)]">
                  Add Organizational Knowledge
                </h2>
                <p className="text-xs text-[var(--dv-text-secondary)]">
                  Ingest PDF, TXT, or meeting transcripts to extract memory
                  cards and trigger Echo Radar.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <kbd className="hidden rounded border border-[var(--dv-border)] bg-[var(--dv-bg)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--dv-text-muted)] sm:inline-block">
                  ESC
                </kbd>
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-[var(--dv-border)] bg-[var(--dv-bg)] p-1.5 text-[var(--dv-text-secondary)] transition hover:bg-[var(--dv-elevated)] hover:text-[var(--dv-text)]"
                  aria-label="Close Add Knowledge drawer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 space-y-6 overflow-y-auto p-6">
              {/* 5 Demo Presets */}
              <div className="rounded-xl border border-[var(--dv-border-subtle)] bg-[var(--dv-bg)] p-4">
                <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--dv-text-muted)]">
                  Demo Presets (Interactive Ingestion Flow)
                </p>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {DEMO_INGEST_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={busy}
                      onClick={() => handleRunPreset(preset)}
                      className="flex items-center justify-between gap-2 rounded-xl border border-[var(--dv-border-subtle)] bg-[var(--dv-surface)] px-3 py-2 text-left text-xs font-medium text-[var(--dv-text-secondary)] transition hover:border-[var(--dv-sand)] hover:bg-[var(--dv-elevated)] hover:text-[var(--dv-text)] disabled:opacity-50"
                    >
                      <span className="truncate">{preset.label}</span>
                      <Play className="h-3 w-3 shrink-0 text-[var(--dv-accent)]" />
                    </button>
                  ))}
                </div>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label
                      htmlFor="drawer-project"
                      className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-[var(--dv-text-muted)]"
                    >
                      Project
                    </label>
                    <select
                      id="drawer-project"
                      value={project}
                      onChange={(e) => setProject(e.target.value)}
                      className="w-full rounded-xl border border-[var(--dv-border)] bg-[var(--dv-bg)] px-3 py-2 text-xs text-[var(--dv-text)] outline-none focus:border-[var(--dv-accent)]"
                    >
                      {PROJECT_CHOICES.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="drawer-source-type"
                      className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-[var(--dv-text-muted)]"
                    >
                      Source Type
                    </label>
                    <select
                      id="drawer-source-type"
                      value={sourceType}
                      onChange={(e) =>
                        setSourceType(e.target.value as SourceType)
                      }
                      className="w-full rounded-xl border border-[var(--dv-border)] bg-[var(--dv-bg)] px-3 py-2 text-xs text-[var(--dv-text)] outline-none focus:border-[var(--dv-accent)]"
                    >
                      {SOURCE_TYPES.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="drawer-doc-title"
                      className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-[var(--dv-text-muted)]"
                    >
                      Document Title
                    </label>
                    <input
                      id="drawer-doc-title"
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="e.g., beta_postmortem.md"
                      className="w-full rounded-xl border border-[var(--dv-border)] bg-[var(--dv-bg)] px-3 py-2 text-xs text-[var(--dv-text)] placeholder-[var(--dv-text-muted)] outline-none focus:border-[var(--dv-accent)]"
                    />
                  </div>
                </div>

                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed px-4 py-5 text-center transition ${
                    isDragging
                      ? "border-[var(--dv-accent)] bg-[var(--dv-elevated)]"
                      : "border-[var(--dv-border)] bg-[var(--dv-bg)] hover:border-[var(--dv-sand)] hover:bg-[var(--dv-elevated)]/50"
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.txt,.md"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void handleFileRead(file);
                    }}
                  />
                  <Upload className="mb-1.5 h-5 w-5 text-[var(--dv-accent)]" />
                  <p className="text-xs font-medium text-[var(--dv-text)]">
                    Drag &amp; drop{" "}
                    <span className="font-mono text-[var(--dv-accent-secondary)]">.pdf</span>,{" "}
                    <span className="font-mono text-[var(--dv-accent-secondary)]">.txt</span>, or{" "}
                    <span className="font-mono text-[var(--dv-accent-secondary)]">.md</span>, or browse
                  </p>
                  {loadedFileName && (
                    <span className="mt-2 inline-flex items-center gap-1 rounded-full border border-[var(--state-verified)]/35 bg-[var(--state-verified)]/12 px-2.5 py-0.5 font-mono text-[11px] text-[var(--state-verified)]">
                      <CheckCircle2 className="h-3 w-3" />
                      {loadedFileName}
                    </span>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="drawer-raw-content"
                    className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-[var(--dv-text-muted)]"
                  >
                    Meeting Transcript / Manual Text Entry
                  </label>
                  <textarea
                    id="drawer-raw-content"
                    rows={6}
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    placeholder="Paste meeting transcript, incident report, or architecture spec..."
                    className="w-full rounded-xl border border-[var(--dv-border)] bg-[var(--dv-bg)] p-3 font-mono text-xs leading-relaxed text-[var(--dv-text)] placeholder-[var(--dv-text-muted)] outline-none focus:border-[var(--dv-accent)]"
                  />
                </div>

                {phase !== "idle" && (
                  <div className="space-y-2 rounded-xl border border-[var(--dv-border-subtle)] bg-[var(--dv-bg)] p-3.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-2 font-medium text-[var(--dv-text)]">
                        {phase === "complete" ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-[var(--state-verified)]" />
                        ) : (
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--dv-accent)]" />
                        )}
                        {phase === "uploading" &&
                          "Uploading document payload..."}
                        {phase === "extracting" &&
                          "Extracting structured memory cards..."}
                        {phase === "scanning" &&
                          "Running Echo Radar cross-project scan..."}
                        {phase === "complete" &&
                          "Processing complete & indexed"}
                      </span>
                      <span className="font-mono text-[11px] text-[var(--dv-accent)]">
                        {progress}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--dv-elevated)]">
                      <div
                        className="h-full rounded-full bg-[var(--dv-accent)] transition-all duration-300"
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                    <ColdStartNotice active={busy} mockMode={mockMode} />
                  </div>
                )}

                {error && (
                  <div className="flex items-center gap-2 rounded-xl border border-[var(--state-conflict)]/40 bg-[var(--state-conflict)]/10 px-3.5 py-2.5 text-xs text-[var(--dv-text)]">
                    <AlertCircle className="h-4 w-4 shrink-0 text-[var(--state-conflict)]" />
                    {error}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setTitle("");
                      setContent("");
                      setLoadedFileName(null);
                      setPhase("idle");
                      setProgress(0);
                      setError(null);
                      setCards([]);
                      setRadarResult(null);
                    }}
                    className="rounded-full border border-[var(--dv-border)] bg-[var(--dv-bg)] px-4 py-2 text-xs font-medium text-[var(--dv-text-secondary)] transition hover:bg-[var(--dv-elevated)] hover:text-[var(--dv-text)]"
                  >
                    Reset
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex items-center gap-2 rounded-full bg-[var(--dv-accent)] px-5 py-2 text-xs font-semibold text-[var(--dv-accent-fg)] transition hover:opacity-90 disabled:opacity-50"
                  >
                    {busy ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Processing...
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-3.5 w-3.5" />
                        Ingest &amp; Extract
                      </>
                    )}
                  </button>
                </div>
              </form>

              {cards.length > 0 && (
                <div className="space-y-3 border-t border-[var(--dv-border-subtle)] pt-5">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--dv-text)]">
                    <FileText className="h-3.5 w-3.5 text-[var(--dv-accent)]" />
                    Extracted Memory Preview ({cards.length})
                  </span>

                  <div className="space-y-2.5">
                    {cards.map((card) => (
                      <button
                        key={card.id}
                        type="button"
                        onClick={() =>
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
                          })
                        }
                        className="w-full rounded-xl border border-[var(--dv-border-subtle)] bg-[var(--dv-bg)] p-3.5 text-left transition hover:border-[var(--dv-sand)]"
                      >
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <span
                            className={`inline-flex items-center rounded border px-2 py-0.5 text-[10px] font-semibold ${getCardTypeBadgeClass(
                              card.type
                            )}`}
                          >
                            {card.type}
                          </span>
                          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] text-[var(--dv-text-muted)]">
                            <FolderGit2 className="h-3 w-3 text-[var(--dv-accent-secondary)]" />
                            {card.project}
                            <Calendar className="ml-1 h-3 w-3" />
                            {card.date}
                          </span>
                        </div>
                        <p className="text-xs font-semibold text-[var(--dv-text)]">
                          {card.title}
                        </p>
                        <p className="mt-1 line-clamp-2 text-[11px] text-[var(--dv-text-secondary)]">
                          {card.summary}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {radarResult && (
                <div className="space-y-3 border-t border-[var(--dv-border-subtle)] pt-5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--dv-text)]">
                      <Radar className="h-3.5 w-3.5 text-[var(--dv-accent)]" />
                      Echo Radar Discoveries ({radarResult.matches.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        onViewInWorkspace(lastQueryContext);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1 rounded-full bg-[var(--dv-accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--dv-accent-fg)] transition hover:opacity-90"
                    >
                      View in Workspace
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>

                  {radarResult.collisions.map((col) => (
                    <div
                      key={col.id}
                      className="rounded-xl border border-[var(--state-conflict)]/45 bg-[var(--state-conflict)]/10 p-3.5"
                    >
                      <div className="mb-1 flex items-center gap-2 text-xs font-bold text-[var(--state-conflict)]">
                        <ShieldAlert className="h-4 w-4" />
                        MEMORY COLLISION DETECTED
                      </div>
                      <p className="text-xs font-semibold text-[var(--dv-text)]">
                        {col.title.replace(
                          /^MEMORY COLLISION WARNING:\s*/i,
                          ""
                        )}
                      </p>
                      <p className="mt-1 text-[11px] text-[var(--dv-text-secondary)]">
                        {col.summary}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
