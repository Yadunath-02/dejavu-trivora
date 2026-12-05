import { Fragment, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  FileUp,
  FolderKanban,
  ShieldAlert,
  Sparkles,
  Trash2,
} from "lucide-react";
import { askDejaVu } from "../lib/api";

const EVIDENCE_BADGES = {
  sufficient: {
    label: "Verified Evidence",
    cls: "bg-emerald-50 text-emerald-800 border-emerald-200",
    Icon: CheckCircle2,
  },
  partial: {
    label: "Partial Evidence",
    cls: "bg-amber-50 text-amber-900 border-amber-200",
    Icon: AlertTriangle,
  },
  insufficient: {
    label: "Insufficient Evidence",
    cls: "bg-rose-50 text-rose-800 border-rose-200",
    Icon: ShieldAlert,
  },
};

function buildDatasetAwareSuggestions(cards, documents) {
  if (!Array.isArray(cards) || cards.length === 0) {
    if (Array.isArray(documents) && documents.length > 0) {
      const firstDoc = documents[0];
      return [
        {
          label: "Document overview",
          prompt: `What key rules or guidelines are described in "${firstDoc.title}"?`,
        },
      ];
    }
    return [];
  }

  const suggestions = [];
  const usedTitles = new Set();

  // 1. Prioritize superseded or conflicting cards
  const superseded = cards.find((c) => c.status === "superseded" || c.has_conflict);
  if (superseded) {
    usedTitles.add(superseded.id);
    suggestions.push({
      label: superseded.has_conflict ? "Conflicting decision" : "Superseded decision",
      prompt: `Why was "${superseded.title}" replaced or flagged as conflicting?`,
    });
  }

  // 2. Incident card
  const incident = cards.find((c) => c.type === "incident" && !usedTitles.has(c.id));
  if (incident) {
    usedTitles.add(incident.id);
    suggestions.push({
      label: "Incident root cause",
      prompt: `What caused "${incident.title}", and how was it resolved?`,
    });
  }

  // 3. Decision / architecture / policy / lesson cards
  for (const card of cards) {
    if (suggestions.length >= 3) break;
    if (usedTitles.has(card.id)) continue;
    usedTitles.add(card.id);

    if (card.type === "policy") {
      suggestions.push({
        label: "Active policy",
        prompt: `What is our current policy on "${card.title}"?`,
      });
    } else if (card.type === "lesson") {
      suggestions.push({
        label: "Lesson learned",
        prompt: `What lessons were documented in "${card.title}"?`,
      });
    } else if (card.type === "architecture") {
      suggestions.push({
        label: "Architecture choice",
        prompt: `Why did the team choose the approach in "${card.title}"?`,
      });
    } else {
      suggestions.push({
        label: "Past decision",
        prompt: `What was decided in "${card.title}", and who owns it?`,
      });
    }
  }

  return suggestions.slice(0, 3);
}

function getInitials(name) {
  const parts = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function renderFormattedAnswer(text) {
  const tokens = String(text || "").split(/(\[\d+\])/g);
  return tokens.map((token, idx) => {
    if (/^\[\d+\]$/.test(token)) {
      return (
        <span
          key={idx}
          className="mx-0.5 inline-flex items-center rounded border border-zinc-200 bg-zinc-100 px-1.5 py-0.5 text-xs font-semibold tabular-nums text-zinc-800"
        >
          {token}
        </span>
      );
    }
    return <Fragment key={idx}>{token}</Fragment>;
  });
}

function CitationCard({ citation }) {
  const [expanded, setExpanded] = useState(true);
  const [showFullText, setShowFullText] = useState(false);

  return (
    <div className="rounded-xl border border-zinc-200/80 bg-zinc-50 transition hover:border-zinc-300">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="inline-flex h-5 min-w-5 items-center justify-center rounded border border-zinc-200 bg-white px-1.5 text-xs font-semibold tabular-nums text-zinc-800">
            [{citation.ref}]
          </span>
          <FileText className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
          <span className="truncate text-sm font-medium text-zinc-900">
            {citation.doc_title}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <span className="rounded-md border border-zinc-200 bg-white px-2 py-0.5 text-xs tabular-nums text-zinc-600">
            Page {citation.page}
          </span>
          {citation.source_type && (
            <span className="hidden rounded-md border border-zinc-200 bg-zinc-100 px-2 py-0.5 text-xs text-zinc-700 sm:inline-block">
              {citation.source_type}
            </span>
          )}
          <span className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-medium tabular-nums text-emerald-800">
            {citation.similarityPct}% match
          </span>
          {expanded ? (
            <ChevronUp className="h-3.5 w-3.5 text-zinc-500" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 text-zinc-500" />
          )}
        </div>
      </button>

      {expanded && (
        <div className="space-y-2 border-t border-zinc-200/80 px-3.5 py-2.5">
          {citation.quote && (
            <blockquote className="border-l-2 border-[#E2A93B] pl-3 text-xs leading-relaxed text-zinc-700">
              "{citation.quote}"
            </blockquote>
          )}

          {citation.full_text && citation.full_text !== citation.quote && (
            <div>
              <button
                type="button"
                onClick={() => setShowFullText((v) => !v)}
                className="text-xs font-semibold text-[#B8821D] hover:underline"
              >
                {showFullText ? "Hide full source passage" : "Inspect full source passage"}
              </button>
              {showFullText && (
                <div className="mt-1.5 max-h-44 overflow-y-auto whitespace-pre-wrap rounded-lg border border-zinc-200 bg-white p-2.5 text-xs leading-relaxed text-zinc-600">
                  {citation.full_text}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function AskView({
  projects,
  cards,
  documents,
  sessionId,
  history,
  setHistory,
  onClearChat,
  onGoToHub,
}) {
  const [question, setQuestion] = useState("");
  const [selectedProject, setSelectedProject] = useState("");
  const [loading, setLoading] = useState(false);
  const [wakingUp, setWakingUp] = useState(false);
  const [error, setError] = useState("");

  const suggestedQuestions = useMemo(() => {
    const scopedCards = selectedProject
      ? cards.filter((c) => c.project.toLowerCase() === selectedProject.toLowerCase())
      : cards;
    return buildDatasetAwareSuggestions(scopedCards, documents);
  }, [cards, documents, selectedProject]);

  const workspaceEmpty = cards.length === 0 && documents.length === 0;

  async function submitQuestion(textToAsk) {
    const cleaned = String(textToAsk || "").trim();
    if (!cleaned || loading) return;

    setError("");
    setLoading(true);
    setWakingUp(false);

    try {
      const result = await askDejaVu(
        {
          question: cleaned,
          session_id: sessionId,
          project: selectedProject || null,
        },
        { onSlow: () => setWakingUp(true) }
      );
      setHistory((prev) => [...prev, result]);
      setQuestion("");
    } catch (err) {
      setError(err.message || "Unable to query organizational memory right now.");
    } finally {
      setLoading(false);
      setWakingUp(false);
    }
  }

  function handleFormSubmit(e) {
    e.preventDefault();
    submitQuestion(question);
  }

  function handleKeyDown(e) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submitQuestion(question);
    }
  }

  return (
    <div className="mx-auto flex min-h-[calc(100vh-4.5rem)] max-w-5xl flex-col justify-between gap-6">
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-zinc-950">
              Ask DejaVu
            </h1>
            <p className="mt-0.5 text-sm text-zinc-600">
              Verified answers grounded in your organization's decisions, postmortems, and notes. Supports contextual follow-ups within this session.
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            {history.length > 0 && (
              <button
                type="button"
                onClick={onClearChat}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 hover:text-zinc-950"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear chat
              </button>
            )}

            <div className="flex items-center gap-2 rounded-lg border border-zinc-300 bg-white px-3 py-2">
              <FolderKanban className="h-4 w-4 text-zinc-500" />
              <select
                aria-label="Filter by project"
                value={selectedProject}
                onChange={(e) => setSelectedProject(e.target.value)}
                className="bg-transparent text-sm font-medium text-zinc-800 outline-none"
              >
                <option value="">All Projects</option>
                {projects.map((proj) => (
                  <option key={proj} value={proj}>
                    {proj}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Empty State */}
        {history.length === 0 && !loading && (
          <div className="rounded-xl border border-zinc-200 bg-white px-6 py-10 text-center shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
            <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-xl border border-[#E2A93B]/35 bg-[#E2A93B]/15 text-[#B8821D]">
              <Sparkles className="h-5 w-5" />
            </div>

            {workspaceEmpty ? (
              <>
                <h2 className="text-lg font-semibold tracking-tight text-zinc-950">
                  Your Knowledge Base is Empty
                </h2>
                <p className="mx-auto mt-1.5 max-w-lg text-sm text-zinc-600">
                  Upload RFCs, postmortems, meeting notes, or spreadsheets in the Knowledge Hub first so DejaVu can answer questions with verified citations.
                </p>
                {onGoToHub && (
                  <button
                    type="button"
                    onClick={onGoToHub}
                    className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#E2A93B] px-4 py-2.5 text-sm font-semibold text-zinc-950 shadow-xs transition-colors hover:bg-[#D1982A]"
                  >
                    <FileUp className="h-4 w-4" />
                    Go to Knowledge Hub
                  </button>
                )}
              </>
            ) : (
              <>
                <h2 className="text-lg font-semibold tracking-tight text-zinc-950">
                  What does your organization already know?
                </h2>
                <p className="mx-auto mt-1.5 max-w-lg text-sm text-zinc-600">
                  Ask about stored decisions, incidents, policies, or owners. Every response surfaces evidence sufficiency and verifiable source passages.
                </p>

                {suggestedQuestions.length > 0 && (
                  <div className="mt-7 grid gap-3 text-left sm:grid-cols-3">
                    {suggestedQuestions.map((demo) => (
                      <button
                        key={demo.prompt}
                        type="button"
                        onClick={() => submitQuestion(demo.prompt)}
                        className="group rounded-xl border border-zinc-200 bg-white p-4 transition hover:border-[#E2A93B] hover:bg-zinc-50"
                      >
                        <div className="text-xs font-semibold text-[#B8821D]">
                          {demo.label}
                        </div>
                        <div className="mt-1.5 text-sm leading-relaxed text-zinc-800 group-hover:text-zinc-950">
                          {demo.prompt}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* Answer Thread */}
        <div className="space-y-5">
          {history.map((item, idx) => {
            const statusKey = String(item.evidence_status || "insufficient").toLowerCase();
            const badge = EVIDENCE_BADGES[statusKey] || EVIDENCE_BADGES.insufficient;
            const BadgeIcon = badge.Icon;

            return (
              <article
                key={`${item.question}-${idx}`}
                className="space-y-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
              >
                <div className="flex flex-col gap-3 border-b border-zinc-200 pb-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-2">
                    <div className="inline-block rounded-xl border border-[#E2A93B]/35 bg-[#E2A93B]/15 px-3.5 py-2 text-[15px] font-medium text-zinc-950">
                      {item.question}
                    </div>
                    {item.confidence_note && (
                      <p className="text-xs text-zinc-500">
                        {item.confidence_note}
                      </p>
                    )}
                  </div>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${badge.cls}`}
                  >
                    <BadgeIcon className="h-3.5 w-3.5" />
                    {badge.label}
                  </span>
                </div>

                <div className="whitespace-pre-line text-[15px] leading-relaxed text-zinc-800">
                  {renderFormattedAnswer(item.answer)}
                </div>

                {item.conflicts_found.length > 0 && (
                  <div className="rounded-xl border border-rose-200 border-l-4 border-l-rose-500 bg-rose-50 p-4">
                    <div className="mb-1.5 flex items-center gap-2 text-xs font-semibold text-rose-800">
                      <AlertTriangle className="h-4 w-4 text-rose-600" />
                      Conflicting or Superseded Decisions
                    </div>
                    <ul className="space-y-1 text-sm leading-relaxed text-rose-900">
                      {item.conflicts_found.map((conflict, cIdx) => (
                        <li key={cIdx}>• {conflict}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {item.related_people.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <span className="text-xs font-semibold text-zinc-600">
                      People with context
                    </span>
                    {item.related_people.map((person) => (
                      <span
                        key={person}
                        className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-100 py-1 pl-1 pr-2.5 text-xs font-medium text-zinc-800"
                      >
                        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#E2A93B]/25 text-[10px] font-bold text-zinc-950">
                          {getInitials(person)}
                        </span>
                        {person}
                      </span>
                    ))}
                  </div>
                )}

                {item.citations.length > 0 && (
                  <div className="space-y-2.5 border-t border-zinc-200 pt-4">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700">
                      <BookOpen className="h-3.5 w-3.5 text-[#B8821D]" />
                      <span className="tabular-nums">
                        Verified Sources ({item.citations.length})
                      </span>
                    </div>
                    <div className="grid gap-2.5">
                      {item.citations.map((cit, citIdx) => (
                        <CitationCard key={`${cit.ref}-${citIdx}`} citation={cit} />
                      ))}
                    </div>
                  </div>
                )}
              </article>
            );
          })}

          {loading && (
            <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-[#E2A93B]" />
                  <span className="text-sm font-medium text-zinc-700">
                    {wakingUp
                      ? "Waking up workspace..."
                      : "Searching organizational memory and verifying citations..."}
                  </span>
                </div>
                <div className="h-5 w-28 animate-pulse rounded-full bg-zinc-200" />
              </div>
              <div className="space-y-2.5">
                <div className="h-3.5 w-full animate-pulse rounded bg-zinc-100" />
                <div className="h-3.5 w-11/12 animate-pulse rounded bg-zinc-100" />
                <div className="h-3.5 w-3/4 animate-pulse rounded bg-zinc-100" />
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
              {error}
            </div>
          )}
        </div>
      </div>

      {/* Sticky Bottom Prompt Bar */}
      <div className="sticky bottom-4 z-10 pt-2">
        <form
          onSubmit={handleFormSubmit}
          className="rounded-xl border border-zinc-300 bg-white p-2 shadow-lg transition focus-within:border-[#E2A93B] focus-within:ring-2 focus-within:ring-[#E2A93B]/30"
        >
          <div className="flex items-end gap-2">
            <textarea
              rows={1}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={loading}
              placeholder="Ask a question across your organization's knowledge... (Enter to send)"
              aria-label="Ask organizational memory"
              className="max-h-36 min-h-[42px] w-full resize-none bg-transparent px-3 py-2 text-[15px] text-zinc-900 placeholder:text-zinc-400 focus:outline-none disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={loading || !question.trim()}
              aria-label="Submit question"
              className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[#E2A93B] px-4 text-[15px] font-semibold text-zinc-950 shadow-xs transition-colors hover:bg-[#D1982A] active:bg-[#C28A20] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <span>Ask</span>
              <ArrowUp className="h-4 w-4" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
