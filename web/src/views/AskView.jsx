import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  FolderKanban,
  Lightbulb,
  Plus,
  ShieldAlert,
  Sparkles,
  Trash2,
} from "lucide-react";
import { askDejaVu, ingestFile } from "../lib/api";
import SourceBadge, { SOURCE_FILTER_OPTIONS } from "../components/SourceBadge";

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
          label: "Document Summary",
          prompt: `What key rules or guidelines are described in "${firstDoc.title}"?`,
        },
        {
          label: "Knowledge Overview",
          prompt: "Summarize all uploaded organizational documents and key takeaways.",
        },
        {
          label: "Risk Scan",
          prompt: "Are there any open incidents, risks, or constraints I should know about?",
        },
      ];
    }
    return [
      {
        label: "Explore Decisions",
        prompt: "What architectural decisions and policies are stored in our Knowledge Hub?",
      },
      {
        label: "Incident History",
        prompt: "Have we encountered any recurring incidents or postmortem root causes?",
      },
      {
        label: "Active Standards",
        prompt: "What engineering guidelines or compliance policies should we follow right now?",
      },
    ];
  }

  const suggestions = [];
  const usedIds = new Set();

  const superseded = cards.find((c) => c.status === "superseded" || c.has_conflict);
  if (superseded) {
    usedIds.add(superseded.id);
    suggestions.push({
      label: superseded.has_conflict ? "Conflict Alert" : "Superseded Decision",
      prompt: `Why was "${superseded.title}" replaced or flagged as conflicting?`,
    });
  }

  const incident = cards.find((c) => c.type === "incident" && !usedIds.has(c.id));
  if (incident) {
    usedIds.add(incident.id);
    suggestions.push({
      label: "Incident Root Cause",
      prompt: `What caused "${incident.title}", and how was it resolved?`,
    });
  }

  for (const card of cards) {
    if (suggestions.length >= 4) break;
    if (usedIds.has(card.id)) continue;
    usedIds.add(card.id);
    suggestions.push({
      label: card.type === "policy" ? "Active Policy" : card.type === "lesson" ? "Lesson Learned" : "Key Decision",
      prompt: `What was decided in "${card.title}", and who owns it?`,
    });
  }

  return suggestions.slice(0, 4);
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

function renderFormattedAnswer(text, onCitationClick) {
  const tokens = String(text || "").split(/(\[\d+\])/g);
  return tokens.map((token, idx) => {
    if (/^\[\d+\]$/.test(token)) {
      return (
        <button
          key={idx}
          type="button"
          onClick={onCitationClick}
          className="mx-0.5 inline-flex items-center rounded border border-zinc-200 bg-zinc-100 px-1.5 py-0.5 text-xs font-semibold tabular-nums text-zinc-800 hover:border-[#E2A93B] hover:bg-[#E2A93B]/20"
        >
          {token}
        </button>
      );
    }
    return <Fragment key={idx}>{token}</Fragment>;
  });
}

function CitationCard({ citation }) {
  const [expanded, setExpanded] = useState(false);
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
          <span className="truncate text-sm font-medium text-zinc-900">{citation.doc_title}</span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {citation.source_provider && (
            <SourceBadge provider={citation.source_provider} sourceUrl={citation.source_url} showExternal />
          )}
          <span className="rounded-md border border-zinc-200 bg-white px-2 py-0.5 text-xs tabular-nums text-zinc-600">
            Page {citation.page}
          </span>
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
  onConversationUpdated,
  onRefreshWorkspace,
}) {
  const [question, setQuestion] = useState("");
  const [selectedProject, setSelectedProject] = useState("");
  const [selectedSource, setSelectedSource] = useState("all");
  const [loading, setLoading] = useState(false);
  const [wakingUp, setWakingUp] = useState(false);
  const [error, setError] = useState("");

  // Inline File Upload from Chat Composer
  const fileInputRef = useRef(null);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [uploadNotice, setUploadNotice] = useState(null); // { tone: "success" | "error", text: string }

  // Track which response card's Verified Sources drawer is open
  const [openSourcesIdx, setOpenSourcesIdx] = useState(null);
  const threadEndRef = useRef(null);

  useEffect(() => {
    if (history.length > 0) {
      threadEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [history.length, loading]);

  const suggestedQuestions = useMemo(() => {
    const scopedCards = selectedProject
      ? cards.filter((c) => c.project.toLowerCase() === selectedProject.toLowerCase())
      : cards;
    return buildDatasetAwareSuggestions(scopedCards, documents);
  }, [cards, documents, selectedProject]);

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
          source_provider: selectedSource !== "all" ? selectedSource : null,
        },
        { onSlow: () => setWakingUp(true) }
      );
      setHistory((prev) => [...prev, result]);
      setQuestion("");
      onConversationUpdated?.();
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
    if (e.nativeEvent?.isComposing) return;
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submitQuestion(question);
    }
  }

  async function handleAttachFileChange(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || uploadingFile) return;

    setUploadingFile(true);
    setUploadNotice(null);
    try {
      const res = await ingestFile({
        file,
        title: file.name,
        project: selectedProject || null,
        source_type: "document",
      });
      setUploadNotice({
        tone: "success",
        text: `Indexed "${res.title}" — ${res.cards_created} memory cards extracted.`,
      });
      await onRefreshWorkspace?.();
    } catch (err) {
      setUploadNotice({
        tone: "error",
        text: err.message || "Could not index attached document.",
      });
    } finally {
      setUploadingFile(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-[calc(100vh-4.5rem)] max-w-4xl flex-col justify-between gap-6">
      <div className="space-y-6">
        {/* Clean Minimal Header */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-zinc-950">Ask DejaVu</h1>
            <p className="mt-0.5 text-sm text-zinc-600">
              Your organizational co-pilot grounded in decisions, postmortems, emails, and meetings.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {history.length > 0 && (
              <button
                type="button"
                onClick={onClearChat}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 hover:text-zinc-950"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear chat
              </button>
            )}
          </div>
        </div>

        {/* Gemini-Style Empty State */}
        {history.length === 0 && !loading && (
          <div className="rounded-2xl border border-zinc-200 bg-white px-6 py-12 text-center shadow-2xs">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-[#E2A93B]/35 bg-[#E2A93B]/15 text-[#B8821D]">
              <Sparkles className="h-5 w-5" />
            </div>
            <h2 className="text-[22px] font-semibold tracking-tight text-zinc-950">
              Hello, how can I help your team today?
            </h2>
            <p className="mx-auto mt-2 max-w-lg text-sm text-zinc-600">
              Ask about architecture decisions, past incidents, or owners—then follow up naturally. I track context across turns and cite every claim.
            </p>

            {suggestedQuestions.length > 0 && (
              <div className="mx-auto mt-8 grid max-w-3xl gap-3 text-left sm:grid-cols-2">
                {suggestedQuestions.map((demo) => (
                  <button
                    key={demo.prompt}
                    type="button"
                    onClick={() => submitQuestion(demo.prompt)}
                    className="group rounded-xl border border-zinc-200 bg-zinc-50/50 p-4 transition hover:border-[#E2A93B] hover:bg-white"
                  >
                    <div className="text-xs font-semibold text-[#B8821D]">{demo.label}</div>
                    <div className="mt-1 text-sm leading-relaxed text-zinc-800 group-hover:text-zinc-950">
                      {demo.prompt}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Multi-Turn Conversation Stream */}
        <div className="space-y-6">
          {history.map((item, idx) => {
            const statusKey = String(item.evidence_status || item.evidence_sufficiency || "insufficient").toLowerCase();
            const badge = EVIDENCE_BADGES[statusKey] || EVIDENCE_BADGES.insufficient;
            const BadgeIcon = badge.Icon;
            const isLatestTurn = idx === history.length - 1;
            const sourcesOpen = openSourcesIdx === idx;

            return (
              <div key={`${item.question}-${idx}`} className="space-y-3">
                {/* User Message Pill */}
                <div className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl border border-[#E2A93B]/40 bg-[#E2A93B]/15 px-4 py-2.5 text-[15px] font-medium text-zinc-950">
                    {item.question}
                  </div>
                </div>

                {/* AI Co-Pilot Card */}
                <article className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-6 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 pb-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${badge.cls}`}
                      >
                        <BadgeIcon className="h-3.5 w-3.5" />
                        {badge.label}
                      </span>
                      {item.confidence_note && (
                        <span className="text-xs text-zinc-500">{item.confidence_note}</span>
                      )}
                    </div>
                    {item.resolved_query && (
                      <span className="text-[11px] text-zinc-400">
                        Searched: "{item.resolved_query}"
                      </span>
                    )}
                  </div>

                  {/* Grounded Answer */}
                  <div className="whitespace-pre-line text-[15px] leading-relaxed text-zinc-800">
                    {renderFormattedAnswer(item.answer, () => setOpenSourcesIdx(sourcesOpen ? null : idx))}
                  </div>

                  {/* Proactive Intelligence Callout */}
                  {item.proactive_insight && (
                    <div className="rounded-xl border border-amber-200 border-l-4 border-l-[#E2A93B] bg-amber-50/70 px-4 py-3">
                      <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-amber-950">
                        <Lightbulb className="h-3.5 w-3.5 text-[#B8821D]" />
                        Proactive Insight
                      </div>
                      <p className="text-[13px] leading-relaxed text-amber-950">{item.proactive_insight}</p>
                    </div>
                  )}

                  {/* Conflict Alert */}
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

                  {/* People to Ask */}
                  {item.related_people.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <span className="text-xs font-semibold text-zinc-500">People to ask:</span>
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

                  {/* Expandable Verified Sources Drawer */}
                  {item.citations.length > 0 && (
                    <div className="border-t border-zinc-100 pt-3">
                      <button
                        type="button"
                        onClick={() => setOpenSourcesIdx(sourcesOpen ? null : idx)}
                        aria-expanded={sourcesOpen}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-700 hover:text-zinc-950"
                      >
                        <BookOpen className="h-3.5 w-3.5 text-[#B8821D]" />
                        <span className="tabular-nums">Verified Sources ({item.citations.length})</span>
                        {sourcesOpen ? (
                          <ChevronUp className="h-3.5 w-3.5 text-zinc-500" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5 text-zinc-500" />
                        )}
                      </button>
                      {sourcesOpen && (
                        <div className="mt-2.5 grid gap-2">
                          {item.citations.map((cit, citIdx) => (
                            <CitationCard key={`${cit.ref}-${citIdx}`} citation={cit} />
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Clickable Follow-up Suggestions (Latest Turn Only) */}
                  {isLatestTurn && !loading && item.suggested_followups?.length > 0 && (
                    <div className="border-t border-zinc-100 pt-3">
                      <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                        Suggested follow-ups
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {item.suggested_followups.map((followup) => (
                          <button
                            key={followup}
                            type="button"
                            onClick={() => submitQuestion(followup)}
                            className="rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-left text-xs font-medium text-zinc-800 transition hover:border-[#E2A93B] hover:bg-[#E2A93B]/10"
                          >
                            {followup}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </article>
              </div>
            );
          })}

          {loading && (
            <div className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-6 shadow-xs">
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
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
              {error}
            </div>
          )}

          <div ref={threadEndRef} />
        </div>
      </div>

      {/* Sticky Bottom Smart Chat Composer */}
      <div className="sticky bottom-4 z-10 space-y-2 pt-2">
        {uploadNotice && (
          <div
            role="status"
            className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1 text-xs font-medium shadow-xs ${
              uploadNotice.tone === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-rose-200 bg-rose-50 text-rose-800"
            }`}
          >
            {uploadNotice.tone === "success" && <CheckCircle2 className="h-3.5 w-3.5" />}
            <span>{uploadNotice.text}</span>
          </div>
        )}

        <form
          onSubmit={handleFormSubmit}
          className="rounded-2xl border border-zinc-300 bg-white p-2.5 shadow-sm transition focus-within:border-[#E2A93B] focus-within:ring-2 focus-within:ring-[#E2A93B]/25"
        >
          <input
            ref={fileInputRef}
            type="file"
            className="sr-only"
            aria-label="Upload document directly into organizational memory"
            onChange={handleAttachFileChange}
          />

          <div className="flex items-end gap-2">
            <button
              type="button"
              disabled={uploadingFile || loading}
              onClick={() => fileInputRef.current?.click()}
              title="Attach & index document directly into organizational memory"
              aria-label="Attach document"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-zinc-50 text-zinc-700 transition hover:border-[#E2A93B] hover:bg-zinc-100 hover:text-zinc-950 disabled:opacity-50"
            >
              <Plus className={`h-4 w-4 ${uploadingFile ? "animate-spin" : ""}`} />
            </button>

            <textarea
              rows={1}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={loading}
              placeholder={
                uploadingFile
                  ? "Indexing attached document into organizational memory..."
                  : "Ask a question or follow up... (Enter to send, Shift+Enter for newline)"
              }
              aria-label="Ask organizational memory"
              className="max-h-36 min-h-[42px] w-full resize-none bg-transparent px-2 py-2 text-[15px] text-zinc-900 placeholder:text-zinc-400 focus:outline-none disabled:opacity-60"
            />

            <div className="hidden items-center gap-1.5 sm:flex">
              <div className="flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-zinc-50 px-2.5 py-1.5">
                <FolderKanban className="h-3.5 w-3.5 text-zinc-500" />
                <select
                  aria-label="Filter by project"
                  value={selectedProject}
                  onChange={(e) => setSelectedProject(e.target.value)}
                  className="max-w-[115px] bg-transparent text-xs font-medium text-zinc-700 outline-none"
                >
                  <option value="">All Projects</option>
                  {projects.map((proj) => (
                    <option key={proj} value={proj}>
                      {proj}
                    </option>
                  ))}
                </select>
              </div>

              <select
                aria-label="Filter by source platform"
                value={selectedSource}
                onChange={(e) => setSelectedSource(e.target.value)}
                className="max-w-[115px] rounded-xl border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs font-medium text-zinc-700 outline-none"
              >
                {SOURCE_FILTER_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="submit"
              disabled={loading || !question.trim()}
              aria-label="Submit question"
              className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-[#E2A93B] px-4 text-[14px] font-semibold text-zinc-950 shadow-2xs transition-colors hover:bg-[#D1982A] active:bg-[#C28A20] disabled:cursor-not-allowed disabled:opacity-45"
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
