"use client";

import React, { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  Paperclip,
  Plus,
  Mic,
  ArrowUp,
  CheckCircle2,
  AlertTriangle,
  HelpCircle,
  FileText,
  Loader2,
  AlertCircle,
  X,
} from "lucide-react";
import {
  askMemory,
  runEchoRadar,
  type AnswerStatus,
  type Citation,
  type EchoRadarResponse,
} from "@/lib/api";
import { cardToCitation, MOCK_MEMORY_CARDS } from "@/lib/mockData";
import FeedbackControls from "@/components/shared/FeedbackControls";
import ColdStartNotice from "@/components/shared/ColdStartNotice";

export interface WorkspaceMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  metricPill?: string;
  status?: AnswerStatus;
  citations?: Citation[];
  followUps?: string[];
  timestamp: string;
}

export interface WorkspaceThread {
  id: string;
  title: string;
  pinned?: boolean;
  messages: WorkspaceMessage[];
  radarContext: string;
}

export const INITIAL_WORKSPACE_THREADS: WorkspaceThread[] = [
  {
    id: "pin-checkout",
    title: "Checkout Speed Strategy",
    pinned: true,
    radarContext:
      "Project Alpha checkout performance optimization and lookup storage strategy.",
    messages: [
      {
        id: "msg-pin-1-u",
        role: "user",
        content:
          "What proved fastest for speeding up catalog and checkout summaries?",
        timestamp: "Mar 14",
      },
      {
        id: "msg-pin-1-a",
        role: "assistant",
        content:
          "Storing repeated /catalog/summary lookups with a 90-second Redis read-through cache brought peak p99 latency down from 1,420ms to 48ms while lowering primary DB CPU by 68%.",
        metricPill: "48ms p99",
        status: "Supported",
        citations: [cardToCitation(MOCK_MEMORY_CARDS[1])],
        followUps: ["Billing precautions"],
        timestamp: "Mar 14",
      },
    ],
  },
  {
    id: "pin-billing",
    title: "Billing Policy Safeguards",
    pinned: true,
    radarContext:
      "Project Gamma billing accuracy safeguards and June ADR-042 policy update.",
    messages: [
      {
        id: "msg-pin-2-u",
        role: "user",
        content:
          "Why does finance require live reads for customer billing pages?",
        timestamp: "Jun 10",
      },
      {
        id: "msg-pin-2-a",
        role: "assistant",
        content:
          "Project Gamma rejected Redis caching on /ledger/summary after noticing stale order totals during partial refunds. June ADR-042 mandates Postgres read-replica covering indexes for order and billing endpoints.",
        metricPill: "Updated policy · June",
        status: "Supported",
        citations: [
          cardToCitation(MOCK_MEMORY_CARDS[4]),
          cardToCitation(MOCK_MEMORY_CARDS[6]),
        ],
        timestamp: "Jun 10",
      },
    ],
  },
  {
    id: "rec-slowdown",
    title: "Checkout slowdown fix",
    messages: [
      {
        id: "msg-rec-1-u",
        role: "user",
        content: "How did our team fix the checkout slowdown last quarter?",
        timestamp: "09:41",
      },
      {
        id: "msg-rec-1-a",
        role: "assistant",
        content:
          "Project Alpha resolved the /catalog/summary p99 spike (1,420ms down to 48ms) using a 90s Redis read-through cache, while Project Beta verified a Postgres read-replica covering index (54ms p99) to avoid stale refunds.",
        metricPill: "48ms / 54ms p99",
        status: "Supported",
        citations: [
          cardToCitation(MOCK_MEMORY_CARDS[1]),
          cardToCitation(MOCK_MEMORY_CARDS[8]),
        ],
        followUps: ["Past checkout fixes", "Billing precautions"],
        timestamp: "09:41",
      },
    ],
    radarContext:
      "Project Beta: Slow /orders/summary API under peak traffic (2,340ms p99). Considering adding a 90s Redis read-through cache like Project Alpha.",
  },
  {
    id: "rec-gamma",
    title: "Project Gamma billing review",
    radarContext:
      "Project Gamma architecture review on /ledger/summary consistency.",
    messages: [
      {
        id: "msg-rec-2-u",
        role: "user",
        content: "What precautions did Project Gamma take for customer billing?",
        timestamp: "Yesterday",
      },
      {
        id: "msg-rec-2-a",
        role: "assistant",
        content:
          "Project Gamma rejected Redis caching for /ledger/summary due to stale balance/refund reads and moved summary aggregations to a Postgres read replica with a composite covering index (65ms p99).",
        metricPill: "65ms p99 verified",
        status: "Supported",
        citations: [cardToCitation(MOCK_MEMORY_CARDS[5])],
        timestamp: "Yesterday",
      },
    ],
  },
  {
    id: "rec-q4",
    title: "Q4 vendor support timeline",
    radarContext: "Q4 vendor contract support timeline and SLA thresholds.",
    messages: [
      {
        id: "msg-rec-3-u",
        role: "user",
        content: "What is our approved Q4 vendor support timeline?",
        timestamp: "2d ago",
      },
      {
        id: "msg-rec-3-a",
        role: "assistant",
        content:
          "Not found in organizational memory. No indexed document specifies an approved Q4 vendor SLA addendum or downtime penalty schedule.",
        status: "Insufficient evidence",
        citations: [],
        followUps: ["Uptime policy"],
        timestamp: "2d ago",
      },
    ],
  },
  {
    id: "rec-june",
    title: "June policy updates",
    radarContext: "June ADR-042 policy update superseding March caching rule.",
    messages: [
      {
        id: "msg-rec-4-u",
        role: "user",
        content: "What changed in the March decision by June?",
        timestamp: "Jun 10",
      },
      {
        id: "msg-rec-4-a",
        role: "assistant",
        content:
          "June ADR-042 reversed the broad March Redis caching recommendation, prohibiting TTL caching on order, checkout, and ledger summary endpoints in favor of read-replica covering indexes.",
        metricPill: "ADR-042 · June",
        status: "Supported",
        citations: [
          cardToCitation(MOCK_MEMORY_CARDS[6]),
          cardToCitation(MOCK_MEMORY_CARDS[8]),
        ],
        timestamp: "Jun 10",
      },
    ],
  },
];

const COMPOSER_CHIPS: Array<{ label: string; question: string }> = [
  {
    label: "Past checkout fixes",
    question: "How did Project Alpha address API latency?",
  },
  {
    label: "Billing precautions",
    question: "What risks did Project Gamma identify with caching?",
  },
  {
    label: "June policy changes",
    question: "What changed in the March decision by June?",
  },
  {
    label: "Q4 vendor timeline",
    question: "What is our approved Q4 vendor support timeline?",
  },
];

const PROJECT_CHOICES = [
  "All Projects",
  "Project Alpha",
  "Project Beta",
  "Project Gamma",
  "Platform Core",
];

let msgCounter = 0;
function nextMsgId(prefix: string): string {
  msgCounter += 1;
  return `${prefix}-${msgCounter}`;
}

function getStatusPill(status: AnswerStatus) {
  switch (status) {
    case "Supported":
      return {
        label: "Supported",
        icon: CheckCircle2,
        className:
          "bg-[var(--state-verified-bg)] text-[var(--state-verified-fg)]",
      };
    case "Partially supported":
      return {
        label: "Partially supported",
        icon: AlertTriangle,
        className:
          "bg-[var(--state-caution-bg)] text-[var(--state-caution-fg)]",
      };
    case "Insufficient evidence":
      return {
        label: "Insufficient evidence",
        icon: HelpCircle,
        className:
          "bg-[var(--state-conflict-bg)] text-[var(--state-conflict-fg)]",
      };
  }
}

interface WorkspaceViewProps {
  mockMode: boolean;
  threads: WorkspaceThread[];
  activeThreadId: string;
  radarSeedQuery?: string;
  onUpdateThreadMessages: (
    threadId: string,
    messages: WorkspaceMessage[],
    newTitleIfNew?: string
  ) => void;
  onInspectCitation: (citation: Citation) => void;
  onOpenVaultEvolution: () => void;
  onOpenAddKnowledge: () => void;
  onToast: (message: string) => void;
  onInsufficientEvidence: (question: string) => void;
  onSwitchToMockMode: () => void;
}

export default function WorkspaceView({
  mockMode,
  threads,
  activeThreadId,
  radarSeedQuery,
  onUpdateThreadMessages,
  onInspectCitation,
  onOpenVaultEvolution,
  onOpenAddKnowledge,
  onToast,
  onInsufficientEvidence,
  onSwitchToMockMode,
}: WorkspaceViewProps) {
  const activeThread = threads.find((t) => t.id === activeThreadId);
  const messages = activeThread?.messages || [];

  const [qaInput, setQaInput] = useState("");
  const [selectedProject, setSelectedProject] = useState("All Projects");
  const [attachedFile, setAttachedFile] = useState<{
    name: string;
    snippet: string;
  } | null>(null);
  const [qaLoading, setQaLoading] = useState(false);
  const [qaError, setQaError] = useState<string | null>(null);
  const [expandedQuotes, setExpandedQuotes] = useState<Record<string, boolean>>(
    {}
  );

  const [radarResult, setRadarResult] = useState<EchoRadarResponse | null>(null);
  const [radarLoading, setRadarLoading] = useState(false);
  const [radarError, setRadarError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const bottomAnchorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomAnchorRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, qaLoading]);

  const effectiveRadarContext =
    radarSeedQuery ||
    activeThread?.radarContext ||
    "Project Beta: Slow /orders/summary API under peak traffic (2,340ms p99). Considering adding a 90s Redis read-through cache like Project Alpha.";

  useEffect(() => {
    let cancelled = false;
    runEchoRadar({ context: effectiveRadarContext }, mockMode)
      .then((res) => {
        if (!cancelled) {
          setRadarResult(res);
          setRadarError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setRadarResult(null);
          setRadarError(
            err instanceof Error
              ? err.message
              : "Live Echo Radar is unreachable."
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [effectiveRadarContext, mockMode]);

  const handleAttachFile = async (file: File) => {
    try {
      const ext = file.name.split(".").pop()?.toLowerCase();
      let snippet = `Attached file: ${file.name}`;
      if (ext === "txt" || ext === "md") {
        const text = await file.text();
        snippet = text.slice(0, 500);
      }
      setAttachedFile({ name: file.name, snippet });
      onToast(`Attached ${file.name}`);
    } catch {
      onToast("Could not read file in browser.");
    }
  };

  const cycleProject = () => {
    const idx = PROJECT_CHOICES.indexOf(selectedProject);
    const next = PROJECT_CHOICES[(idx + 1) % PROJECT_CHOICES.length];
    setSelectedProject(next);
  };

  const handleVoicePrompt = () => {
    setQaInput("What risks did Project Gamma identify with caching?");
    onToast("Prepared voice sample question in composer");
  };

  const submitQuestion = async (rawQuestion: string) => {
    const trimmed = rawQuestion.trim();
    if (!trimmed || qaLoading) return;

    const scopedQuestion =
      selectedProject !== "All Projects" &&
      !trimmed.toLowerCase().includes(selectedProject.toLowerCase())
        ? `[${selectedProject}] ${trimmed}`
        : trimmed;

    const nowLabel = new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });

    const userMessage: WorkspaceMessage = {
      id: nextMsgId("u"),
      role: "user",
      content: attachedFile ? `${trimmed} (${attachedFile.name})` : trimmed,
      timestamp: nowLabel,
    };

    const nextThreadMessages = [...messages, userMessage];
    const targetId = activeThreadId;
    onUpdateThreadMessages(targetId, nextThreadMessages, trimmed);

    const radarQuery = attachedFile
      ? `${scopedQuestion}\n${attachedFile.snippet}`
      : scopedQuestion;

    setQaInput("");
    setAttachedFile(null);
    setQaError(null);
    setQaLoading(true);
    setRadarLoading(true);

    try {
      const [askRes, radarRes] = await Promise.all([
        askMemory({ question: scopedQuestion }, mockMode),
        runEchoRadar({ context: radarQuery }, mockMode).catch(() => null),
      ]);

      if (askRes.status === "Insufficient evidence") {
        onInsufficientEvidence(trimmed);
      }
      if (radarRes) {
        setRadarResult(radarRes);
        setRadarError(null);
      }

      const metricMatch = askRes.answer.match(
        /\b(\d+x faster|\d+ms|\d+(?:\.\d+)?%)/i
      );

      const assistantMessage: WorkspaceMessage = {
        id: nextMsgId("a"),
        role: "assistant",
        content: askRes.answer,
        metricPill: metricMatch
          ? metricMatch[0]
          : askRes.status === "Supported"
          ? "Verified source"
          : undefined,
        status: askRes.status,
        citations: askRes.citations || [],
        followUps: askRes.follow_ups || [],
        timestamp: nowLabel,
      };

      onUpdateThreadMessages(targetId, [
        ...nextThreadMessages,
        assistantMessage,
      ]);
    } catch (err) {
      setQaError(
        err instanceof Error
          ? err.message
          : "Live API endpoint failed to respond."
      );
    } finally {
      setQaLoading(false);
      setRadarLoading(false);
    }
  };

  const topSolutionMatch = radarResult?.matches?.[0];
  const topCollision = radarResult?.collisions?.[0];

  const renderEchoRadarCards = (compactMobile = false) => (
    <div className="flex flex-col gap-3">
      {radarLoading && (
        <div className="flex flex-col gap-2 rounded-xl border border-[var(--dv-border)] bg-[var(--dv-surface)] p-4">
          <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-[var(--dv-surface-container)]">
            <div className="animate-radar-shimmer h-full w-2/5 rounded-full bg-[var(--dv-accent)]" />
          </div>
          <ColdStartNotice active={radarLoading} mockMode={mockMode} />
        </div>
      )}

      {radarError && !mockMode && (
        <div className="flex flex-col gap-2 rounded-xl border border-[var(--dv-border)] bg-[var(--state-conflict-bg)] p-4 text-[12px]">
          <div className="flex items-center gap-2 text-[var(--state-conflict-fg)]">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>Live Echo Radar unreachable: {radarError}</span>
          </div>
          <button
            type="button"
            onClick={onSwitchToMockMode}
            className="self-start rounded-full bg-[var(--dv-surface)] px-3 py-1 text-[11px] font-semibold text-[var(--dv-text)] transition hover:opacity-90"
          >
            Switch to Mock Mode
          </button>
        </div>
      )}

      {/* Gentle Heads-Up Card */}
      <article className="dv-card flex flex-col gap-2 rounded-xl border border-[var(--dv-border)] bg-[var(--dv-surface)] p-4">
        <div className="flex items-center justify-between gap-2">
          {compactMobile && (
            <span className="text-[12px] font-medium text-[var(--dv-text)]">
              Echo Radar
            </span>
          )}
          <span className="rounded-full bg-[var(--state-caution-bg)] px-2.5 py-0.5 text-[11px] font-semibold tracking-[0.2px] text-[var(--state-caution-fg)]">
            Gentle Heads-Up
          </span>
        </div>
        {!compactMobile && (
          <h3 className="text-[15px] font-semibold leading-5 text-[var(--dv-text)]">
            {topCollision
              ? topCollision.title.replace(/^MEMORY COLLISION WARNING:\s*/i, "")
              : "Different approach in Project Gamma"}
          </h3>
        )}
        <p className="text-[13px] leading-[18px] text-[var(--dv-text-secondary)]">
          {topCollision?.summary ||
            "Project Gamma paused this change earlier to keep customer billing accurate."}
        </p>
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onOpenVaultEvolution}
            className="text-[12px] font-medium text-[var(--dv-accent)] hover:underline"
          >
            See why →
          </button>
        </div>
      </article>

      {/* Past Solution Card */}
      {!compactMobile && (
        <article className="dv-card flex flex-col gap-2 rounded-xl border border-[var(--dv-border)] bg-[var(--dv-surface)] p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="rounded-full bg-[var(--state-verified-bg)] px-2.5 py-0.5 text-[11px] font-semibold tracking-[0.2px] text-[var(--state-verified-fg)]">
              Past Solution
            </span>
          </div>
          <h3 className="text-[15px] font-semibold leading-5 text-[var(--dv-text)]">
            {topSolutionMatch?.title || "Similar issue solved earlier"}
          </h3>
          <p className="text-[13px] leading-[18px] text-[var(--dv-text-secondary)]">
            {topSolutionMatch?.relevance_reason ||
              "Your team solved a similar checkout slowdown in Project Alpha last quarter."}
          </p>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                if (topSolutionMatch) {
                  onInspectCitation({
                    card_id: topSolutionMatch.card_id || topSolutionMatch.id,
                    source_document: topSolutionMatch.source_document,
                    project: topSolutionMatch.project,
                    date: topSolutionMatch.date,
                    type: topSolutionMatch.type,
                    quote: topSolutionMatch.quote,
                    summary: topSolutionMatch.title,
                    people: topSolutionMatch.people,
                    tags: topSolutionMatch.tags,
                    confidence: topSolutionMatch.similarity_score,
                  });
                } else {
                  onInspectCitation(cardToCitation(MOCK_MEMORY_CARDS[1]));
                }
              }}
              className="text-[12px] font-medium text-[var(--dv-accent)] hover:underline"
            >
              View note →
            </button>
          </div>
        </article>
      )}
    </div>
  );

  return (
    <main className="grid flex-1 grid-cols-1 xl:grid-cols-[minmax(0,1.85fr)_minmax(320px,1fr)]">
      {/* Left Column: Cited Organizational Q&A + ChatGPT-Style Floating Composer */}
      <section className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-between gap-5 p-4 md:px-8 md:py-6">
        <div className="xl:hidden">{renderEchoRadarCards(true)}</div>

        <div className="flex flex-1 flex-col justify-start gap-5 pt-1 md:pt-4">
          {messages.length === 0 ? (
            <div className="my-auto flex flex-col items-center py-10 text-center">
              <h2 className="font-headline text-[28px] font-semibold leading-[34px] tracking-[-0.25px] text-[var(--dv-text)]">
                Ask your team&apos;s memory
              </h2>
              <p className="mt-2 max-w-md text-[14px] leading-[21px] text-[var(--dv-text-secondary)]">
                Get answers grounded in saved project reviews, architecture records, and billing decisions.
              </p>
            </div>
          ) : (
            messages.map((msg) => {
              if (msg.role === "user") {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-xl rounded-xl border border-[var(--dv-border)] bg-[var(--dv-surface-high)] px-4 py-2.5">
                      <p className="text-[15px] leading-[22px] text-[var(--dv-text)]">
                        {msg.content}
                      </p>
                    </div>
                  </div>
                );
              }

              const statusPill = msg.status ? getStatusPill(msg.status) : null;
              const StatusIcon = statusPill?.icon;
              const isExpanded = Boolean(expandedQuotes[msg.id]);

              return (
                <motion.article
                  key={msg.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.16 }}
                  className="dv-card flex flex-col gap-4 rounded-2xl border border-[var(--dv-border)] bg-[var(--dv-surface)] p-5 md:p-6"
                >
                  <p className="text-[15px] leading-[23px] text-[var(--dv-text)]">
                    {msg.content}
                  </p>

                  {(msg.metricPill || statusPill) && (
                    <div className="flex flex-wrap items-center gap-2">
                      {msg.metricPill && (
                        <span className="inline-flex items-center rounded-full border border-[var(--dv-border)] bg-[var(--dv-surface-low)] px-3.5 py-1 text-[12px] font-medium text-[var(--dv-text)]">
                          {msg.metricPill}
                        </span>
                      )}
                      {statusPill && StatusIcon && (
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold tracking-[0.2px] ${statusPill.className}`}
                        >
                          <StatusIcon className="h-3.5 w-3.5" />
                          <span>{statusPill.label}</span>
                        </span>
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--dv-border)] pt-3">
                    <div className="flex flex-wrap items-center gap-2">
                      {msg.citations && msg.citations.length > 0 ? (
                        msg.citations.map((cit, idx) => (
                          <button
                            key={`${msg.id}-cit-${cit.card_id}-${idx}`}
                            type="button"
                            onClick={() =>
                              setExpandedQuotes((prev) => ({
                                ...prev,
                                [msg.id]: !isExpanded,
                              }))
                            }
                            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--dv-border)] bg-[var(--dv-surface-low)] px-2.5 py-1 text-[12px] transition hover:border-[var(--dv-accent)]"
                          >
                            <FileText className="h-3.5 w-3.5 text-[var(--dv-accent)]" />
                            <span className="font-mono text-[12px] font-medium text-[var(--dv-text)]">
                              {cit.source_document}
                            </span>
                            <span className="text-[11px] font-semibold text-[var(--dv-accent)]">
                              · {isExpanded && idx === 0 ? "Hide quote" : "View quote ↗"}
                            </span>
                          </button>
                        ))
                      ) : (
                        <span className="text-[12px] text-[var(--dv-text-secondary)]">
                          No matching source document indexed yet.
                        </span>
                      )}
                    </div>

                    <FeedbackControls
                      targetId={msg.id}
                      targetType="answer"
                      mockMode={mockMode}
                      onAdapted={onToast}
                    />
                  </div>

                  {isExpanded && msg.citations && msg.citations.length > 0 && (
                    <div className="space-y-2.5">
                      {msg.citations.map((cit, idx) => (
                        <div
                          key={`${msg.id}-q-${cit.card_id}-${idx}`}
                          className="flex flex-col gap-1.5 border-l-2 border-[var(--dv-secondary)] pl-4"
                        >
                          <blockquote className="text-[13px] leading-[19px] text-[var(--dv-text-secondary)]">
                            &ldquo;{cit.quote}&rdquo;
                          </blockquote>
                          <div>
                            <button
                              type="button"
                              onClick={() => onInspectCitation(cit)}
                              className="text-[11px] font-semibold text-[var(--dv-accent)] hover:underline"
                            >
                              Inspect full record ({cit.project} · {cit.date}) →
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </motion.article>
              );
            })
          )}

          {qaLoading && (
            <div className="flex flex-col gap-2">
              <div className="inline-flex items-center gap-2 text-[13px] text-[var(--dv-text-secondary)]">
                <Loader2 className="h-4 w-4 animate-spin text-[var(--dv-accent)]" />
                <span>Checking saved records and citations...</span>
              </div>
              <ColdStartNotice active={qaLoading} mockMode={mockMode} />
            </div>
          )}

          {qaError && !mockMode && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--dv-border)] bg-[var(--state-conflict-bg)] p-4 text-[13px]">
              <div className="flex items-center gap-2 text-[var(--state-conflict-fg)]">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>Live API error: {qaError}</span>
              </div>
              <button
                type="button"
                onClick={onSwitchToMockMode}
                className="rounded-full bg-[var(--dv-surface)] px-3 py-1 text-[12px] font-semibold text-[var(--dv-text)] transition hover:opacity-90"
              >
                Switch to Mock Mode
              </button>
            </div>
          )}

          <div ref={bottomAnchorRef} />
        </div>

        {/* ChatGPT-Style Floating Composer + 4 Suggestion Chips */}
        <div className="flex flex-col gap-2 pt-2">
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            {COMPOSER_CHIPS.map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={() => void submitQuestion(chip.question)}
                className="rounded-full border border-[var(--dv-border)] bg-[var(--dv-surface-low)] px-3 py-1 text-[11px] font-semibold text-[var(--dv-text-secondary)] transition hover:border-[var(--dv-accent)] hover:text-[var(--dv-text)]"
              >
                {chip.label}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitQuestion(qaInput);
            }}
            className="dv-overlay flex flex-col gap-2 rounded-2xl border border-[var(--dv-border)] bg-[var(--dv-surface)] p-3 md:p-4 transition focus-within:border-[var(--dv-accent)]"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.txt,.md,.doc,.docx"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleAttachFile(file);
              }}
            />

            {attachedFile && (
              <div className="inline-flex items-center gap-1.5 self-start rounded-full bg-[var(--state-verified-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--state-verified-fg)]">
                <FileText className="h-3.5 w-3.5" />
                <span>{attachedFile.name}</span>
                <button
                  type="button"
                  aria-label="Remove attached file"
                  onClick={() => {
                    setAttachedFile(null);
                    if (fileInputRef.current) fileInputRef.current.value = "";
                  }}
                  className="ml-1 hover:opacity-75"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            )}

            <textarea
              rows={2}
              value={qaInput}
              onChange={(e) => setQaInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void submitQuestion(qaInput);
                }
              }}
              placeholder="Ask DejaVu anything, or drop a file to remember..."
              className="w-full resize-none border-0 bg-transparent p-1 text-[14px] leading-[21px] text-[var(--dv-text)] placeholder:text-[var(--dv-text-secondary)] outline-none focus:ring-0"
            />

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  aria-label="Attach file"
                  title="Attach file"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--dv-text-secondary)] transition hover:bg-[var(--dv-surface-container)] hover:text-[var(--dv-text)]"
                >
                  <Paperclip className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  onClick={cycleProject}
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--dv-border)] bg-[var(--dv-surface-low)] px-2.5 py-1 text-[11px] font-semibold text-[var(--dv-text-secondary)] transition hover:border-[var(--dv-accent)]/50 hover:text-[var(--dv-text)]"
                >
                  <span>{selectedProject}</span>
                  <span aria-hidden="true">▾</span>
                </button>

                <button
                  type="button"
                  onClick={onOpenAddKnowledge}
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--dv-border)] bg-[var(--dv-surface-low)] px-2.5 py-1 text-[11px] font-semibold text-[var(--dv-text)] transition hover:border-[var(--dv-accent)]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Knowledge</span>
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleVoicePrompt}
                  aria-label="Voice input"
                  title="Voice input"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--dv-text-secondary)] transition hover:bg-[var(--dv-surface-container)] hover:text-[var(--dv-text)]"
                >
                  <Mic className="h-4 w-4" />
                </button>

                <button
                  type="submit"
                  disabled={qaLoading || !qaInput.trim()}
                  aria-label="Send"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[var(--dv-accent)] text-[var(--dv-accent-fg)] transition hover:bg-[var(--dv-accent-secondary)] disabled:opacity-45"
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
              </div>
            </div>
          </form>
        </div>
      </section>

      {/* Right Column (Desktop): Polite Echo Radar Panel */}
      <aside
        aria-label="Echo Radar"
        className="hidden flex-col gap-4 border-t border-[var(--dv-border)] bg-[var(--dv-surface-low)] p-6 xl:flex xl:border-t-0 xl:border-l"
      >
        <div className="flex flex-col gap-1">
          <h2 className="text-[15px] font-semibold leading-5 text-[var(--dv-text)]">
            Echo Radar
          </h2>
          <p className="text-[13px] text-[var(--dv-text-secondary)]">
            Helpful notes from your past projects
          </p>
        </div>

        {renderEchoRadarCards(false)}
      </aside>
    </main>
  );
}
