import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  FileText,
  FileUp,
  Layers,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  UploadCloud,
  X,
} from "lucide-react";
import { fetchDocumentChunks, ingestFile, ingestText } from "../lib/api";

const DEFAULT_PROJECTS = ["Payments", "Auth", "Infra"];
const SOURCE_TYPES = [
  { value: "postmortem", label: "Postmortem" },
  { value: "rfc", label: "RFC / Design Doc" },
  { value: "meeting_notes", label: "Meeting Notes" },
  { value: "slack_thread", label: "Slack Thread" },
  { value: "policy", label: "Policy / Runbook" },
];

function formatBytes(bytes) {
  if (!bytes && bytes !== 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export default function IngestView({
  projects,
  documents,
  docsLoading,
  docsError,
  onRefreshWorkspace,
  onSelectCard,
}) {
  const [mode, setMode] = useState("file");
  const [title, setTitle] = useState("");
  const [project, setProject] = useState("");
  const [sourceType, setSourceType] = useState("postmortem");
  const [selectedFile, setSelectedFile] = useState(null);
  const [dragActive, setDragActive] = useState(false);
  const [rawText, setRawText] = useState("");
  const [docSearch, setDocSearch] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [wakingUp, setWakingUp] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [extractionResult, setExtractionResult] = useState(null);

  // Documents & Extracted Chunks Explorer state
  const [selectedDocId, setSelectedDocId] = useState("");
  const [chunks, setChunks] = useState([]);
  const [chunksLoading, setChunksLoading] = useState(false);
  const [chunksError, setChunksError] = useState("");
  const [chunkSearch, setChunkSearch] = useState("");

  const fileInputRef = useRef(null);
  const datalistId = useId();

  const projectSuggestions = useMemo(() => {
    const merged = new Set([...projects, ...DEFAULT_PROJECTS]);
    return Array.from(merged).sort((a, b) => a.localeCompare(b));
  }, [projects]);

  const filteredDocuments = useMemo(() => {
    const q = docSearch.trim().toLowerCase();
    if (!q) return documents;
    return documents.filter((doc) =>
      `${doc.title} ${doc.project} ${doc.source_type}`.toLowerCase().includes(q)
    );
  }, [documents, docSearch]);

  const selectedDocument = useMemo(
    () => documents.find((d) => String(d.id) === String(selectedDocId)) || null,
    [documents, selectedDocId]
  );

  const filteredChunks = useMemo(() => {
    const q = chunkSearch.trim().toLowerCase();
    if (!q) return chunks;
    return chunks.filter((ch) => ch.text.toLowerCase().includes(q));
  }, [chunks, chunkSearch]);

  const loadChunksForDocument = useCallback(async (docId) => {
    if (!docId) {
      setChunks([]);
      setChunksError("");
      return;
    }
    setChunksLoading(true);
    setChunksError("");
    try {
      const data = await fetchDocumentChunks({ document_id: docId, limit: 200 });
      setChunks(data);
    } catch (err) {
      setChunksError(err.message || "Unable to load extracted chunks.");
      setChunks([]);
    } finally {
      setChunksLoading(false);
    }
  }, []);

  function handleSelectDocument(doc) {
    const docId = String(doc?.id || "");
    if (!docId) return;
    setSelectedDocId(docId);
    setChunkSearch("");
    loadChunksForDocument(docId);
  }

  // Keep chunks synced if documents load and none selected yet, or if selected document was removed
  useEffect(() => {
    if (selectedDocId && documents.length > 0 && !documents.some((d) => String(d.id) === String(selectedDocId))) {
      setSelectedDocId("");
      setChunks([]);
    }
  }, [documents, selectedDocId]);

  function handleFilePicked(file) {
    if (!file) return;
    setSelectedFile(file);
    if (!title.trim()) {
      setTitle(file.name.replace(/\.[^/.]+$/, ""));
    }
  }

  function handleDrop(e) {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) handleFilePicked(file);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (submitting) return;

    setSubmitError("");
    setSubmitting(true);
    setWakingUp(false);

    try {
      let res;
      if (mode === "file") {
        if (!selectedFile) {
          throw new Error("Please select a PDF, TXT, or Markdown file to upload.");
        }
        res = await ingestFile(
          {
            file: selectedFile,
            title: title.trim() || selectedFile.name,
            project: project.trim() || null,
            source_type: sourceType,
          },
          { onSlow: () => setWakingUp(true) }
        );
      } else {
        if (!title.trim() || !rawText.trim()) {
          throw new Error("Please provide both a document title and text content.");
        }
        res = await ingestText(
          {
            title: title.trim(),
            project: project.trim() || null,
            source_type: sourceType,
            text: rawText.trim(),
          },
          { onSlow: () => setWakingUp(true) }
        );
      }

      setExtractionResult(res);
      setSelectedFile(null);
      setRawText("");
      setTitle("");

      if (onRefreshWorkspace) {
        await onRefreshWorkspace();
      }
      if (res?.document_id) {
        setSelectedDocId(res.document_id);
        setChunkSearch("");
        await loadChunksForDocument(res.document_id);
      }
    } catch (err) {
      setSubmitError(err.message || "Unable to ingest document.");
    } finally {
      setSubmitting(false);
      setWakingUp(false);
    }
  }

  const collisions = extractionResult?.collisions || [];
  const extractedCards = extractionResult?.cards || [];

  return (
    <div className="mx-auto max-w-5xl space-y-7">
      {/* Header + Segmented Switch */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-950">
            Ingest Knowledge
          </h1>
          <p className="mt-1 text-sm text-zinc-600">
            Upload documents, inspect extracted chunks, and detect memory collisions automatically.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Ingestion input mode"
          className="inline-flex rounded-lg bg-zinc-100 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === "file"}
            onClick={() => setMode("file")}
            className={`rounded-md px-3.5 py-1.5 text-sm transition ${
              mode === "file"
                ? "bg-white font-semibold text-zinc-950 shadow-xs"
                : "font-medium text-zinc-600 hover:text-zinc-900"
            }`}
          >
            Upload File (PDF / TXT / MD)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "text"}
            onClick={() => setMode("text")}
            className={`rounded-md px-3.5 py-1.5 text-sm transition ${
              mode === "text"
                ? "bg-white font-semibold text-zinc-950 shadow-xs"
                : "font-medium text-zinc-600 hover:text-zinc-900"
            }`}
          >
            Paste Notes / Thread
          </button>
        </div>
      </div>

      {/* Ingestion Form */}
      <form
        onSubmit={handleSubmit}
        className="space-y-5 rounded-xl border border-zinc-200 bg-white p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
      >
        <div className="grid gap-4 md:grid-cols-3">
          <div>
            <label
              htmlFor="doc-title"
              className="mb-1.5 block text-sm font-semibold text-zinc-800"
            >
              Document Title
            </label>
            <input
              id="doc-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Q2 Auth Migration RFC"
              className="w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-[15px] text-zinc-900 placeholder:text-zinc-400 focus:border-[#E2A93B] focus:outline-none focus:ring-2 focus:ring-[#E2A93B]/30"
            />
          </div>

          <div>
            <label
              htmlFor="doc-project"
              className="mb-1.5 block text-sm font-semibold text-zinc-800"
            >
              Project
            </label>
            <input
              id="doc-project"
              list={datalistId}
              type="text"
              value={project}
              onChange={(e) => setProject(e.target.value)}
              placeholder="e.g., Payments, Auth, Infra"
              className="w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-[15px] text-zinc-900 placeholder:text-zinc-400 focus:border-[#E2A93B] focus:outline-none focus:ring-2 focus:ring-[#E2A93B]/30"
            />
            <datalist id={datalistId}>
              {projectSuggestions.map((sug) => (
                <option key={sug} value={sug} />
              ))}
            </datalist>
          </div>

          <div>
            <label
              htmlFor="doc-source-type"
              className="mb-1.5 block text-sm font-semibold text-zinc-800"
            >
              Source Type
            </label>
            <select
              id="doc-source-type"
              value={sourceType}
              onChange={(e) => setSourceType(e.target.value)}
              className="w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-[15px] text-zinc-900 focus:border-[#E2A93B] focus:outline-none focus:ring-2 focus:ring-[#E2A93B]/30"
            >
              {SOURCE_TYPES.map((st) => (
                <option key={st.value} value={st.value}>
                  {st.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {mode === "file" ? (
          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.txt,.md,.markdown"
              className="sr-only"
              aria-label="Choose document file"
              onChange={(e) => handleFilePicked(e.target.files?.[0])}
            />

            {!selectedFile ? (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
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
                className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition ${
                  dragActive
                    ? "border-[#E2A93B] bg-[#E2A93B]/10"
                    : "border-zinc-300 bg-zinc-50 hover:border-[#E2A93B] hover:bg-[#E2A93B]/5"
                }`}
              >
                <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-[#E2A93B]/30 bg-[#E2A93B]/15 text-[#B8821D]">
                  <UploadCloud className="h-5 w-5" />
                </div>
                <p className="text-[15px] font-medium text-zinc-800">
                  Drag and drop your file here, or{" "}
                  <span className="font-semibold text-[#B8821D]">browse</span>
                </p>
                <p className="mt-1 text-xs text-zinc-500">
                  Supports PDF, TXT, and Markdown (.md)
                </p>
              </div>
            ) : (
              <div className="flex items-center justify-between rounded-xl border border-[#E2A93B]/40 bg-[#E2A93B]/10 px-4 py-3">
                <div className="flex items-center gap-3">
                  <FileText className="h-5 w-5 text-[#B8821D]" />
                  <div>
                    <div className="text-sm font-semibold text-zinc-900">
                      {selectedFile.name}
                    </div>
                    <div className="text-xs tabular-nums text-zinc-600">
                      {formatBytes(selectedFile.size)}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedFile(null)}
                  aria-label="Remove selected file"
                  className="rounded-lg p-1.5 text-zinc-600 transition hover:bg-white hover:text-zinc-950"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
        ) : (
          <div>
            <label
              htmlFor="raw-notes-area"
              className="mb-1.5 block text-sm font-semibold text-zinc-800"
            >
              Notes or Thread Content
            </label>
            <textarea
              id="raw-notes-area"
              rows={7}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="Paste Slack discussion, postmortem notes, or architectural decisions..."
              className="w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-[15px] text-zinc-900 placeholder:text-zinc-400 focus:border-[#E2A93B] focus:outline-none focus:ring-2 focus:ring-[#E2A93B]/30"
            />
          </div>
        )}

        {submitError && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            {submitError}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="text-sm">
            {submitting && (
              <span className="inline-flex items-center gap-2 font-medium text-zinc-700">
                <span className="h-2 w-2 animate-pulse rounded-full bg-[#E2A93B]" />
                {wakingUp
                  ? "Waking up workspace... Extracting text, indexing memory cards, and scanning for collisions..."
                  : "Extracting text, indexing memory cards, and scanning for collisions..."}
              </span>
            )}
          </div>

          <button
            type="submit"
            disabled={
              submitting ||
              (mode === "file" ? !selectedFile : !title.trim() || !rawText.trim())
            }
            className="inline-flex items-center gap-2 rounded-lg bg-[#E2A93B] px-5 py-2.5 text-[15px] font-semibold text-zinc-950 shadow-xs transition-colors hover:bg-[#D1982A] active:bg-[#C28A20] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <FileUp className="h-4 w-4" />
            {submitting ? "Ingesting..." : "Ingest & Extract"}
          </button>
        </div>
      </form>

      {/* Live Extraction Summary */}
      {extractionResult && (
        <section className="space-y-5 rounded-xl border border-zinc-200 bg-white p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5 text-emerald-600" />
            <h2 className="text-base font-semibold text-zinc-950">
              Extraction Summary — {extractionResult.title}
            </h2>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4">
              <div className="text-xs font-medium text-zinc-600">Chunks Indexed</div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-zinc-950">
                {extractionResult.chunks_created}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4">
              <div className="text-xs font-medium text-zinc-600">Cards Extracted</div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-[#B8821D]">
                {extractionResult.cards_created}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4">
              <div className="text-xs font-medium text-zinc-600">Collisions Found</div>
              <div
                className={`mt-1 text-2xl font-bold tabular-nums ${
                  collisions.length > 0 ? "text-rose-700" : "text-emerald-700"
                }`}
              >
                {collisions.length}
              </div>
            </div>
          </div>

          {collisions.length > 0 && (
            <div className="space-y-2.5 rounded-xl border border-rose-200 bg-rose-50/70 p-5">
              <div className="flex items-center gap-2 text-xs font-semibold text-rose-800">
                <ShieldAlert className="h-4 w-4 text-rose-600" />
                Memory Collision Detected
              </div>
              <div className="space-y-2.5">
                {collisions.map((col, idx) => {
                  const isContradict = col.relation_type === "contradicts";
                  return (
                    <div
                      key={idx}
                      className={`rounded-xl border p-3.5 ${
                        isContradict
                          ? "border-rose-200 bg-white"
                          : "border-amber-200 bg-amber-50"
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-semibold capitalize ${
                            isContradict
                              ? "border-rose-200 bg-rose-50 text-rose-800"
                              : "border-amber-200 bg-white text-amber-900"
                          }`}
                        >
                          <AlertTriangle className="h-3 w-3" />
                          {col.relation_type}
                        </span>
                        <span className="font-semibold text-zinc-900">
                          {col.source_card_title}
                        </span>
                        <span className="text-zinc-500">→</span>
                        <span className="font-semibold text-zinc-900">
                          {col.target_card_title}
                        </span>
                        <span className="ml-auto font-medium tabular-nums text-zinc-600">
                          {col.similarityPct}% match
                        </span>
                      </div>
                      {col.explanation && (
                        <p className="mt-1.5 text-sm leading-relaxed text-zinc-700">
                          {col.explanation}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {extractedCards.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700">
                <Sparkles className="h-3.5 w-3.5 text-[#B8821D]" />
                Newly Extracted Memory Cards
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                {extractedCards.map((card, idx) => (
                  <button
                    key={card.id || idx}
                    type="button"
                    onClick={() => onSelectCard && onSelectCard(card)}
                    className="rounded-xl border border-zinc-200 bg-zinc-50 p-4 text-left transition hover:border-zinc-300 hover:bg-white hover:shadow-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded-full border border-zinc-200 bg-white px-2.5 py-0.5 text-xs font-medium capitalize text-zinc-700">
                        {card.type}
                      </span>
                      <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold capitalize text-emerald-800">
                        {card.status}
                      </span>
                    </div>
                    <h3 className="mt-2.5 text-[15px] font-semibold text-zinc-900">
                      {card.title}
                    </h3>
                    <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-zinc-600">
                      {card.summary}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Documents & Extracted Chunks Explorer */}
      <section className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="flex items-center gap-2 text-base font-semibold tabular-nums text-zinc-900">
            <Layers className="h-4 w-4 text-[#B8821D]" />
            Ingested Documents ({filteredDocuments.length})
          </h2>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-zinc-400" />
              <input
                type="search"
                value={docSearch}
                onChange={(e) => setDocSearch(e.target.value)}
                placeholder="Search documents..."
                aria-label="Search ingested documents"
                className="rounded-lg border border-zinc-300 bg-white py-2 pl-9 pr-3 text-[15px] text-zinc-900 placeholder:text-zinc-400 focus:border-[#E2A93B] focus:outline-none focus:ring-2 focus:ring-[#E2A93B]/30"
              />
            </div>

            <button
              type="button"
              onClick={onRefreshWorkspace}
              aria-label="Refresh ingested documents"
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-sm font-medium text-zinc-800 transition hover:bg-zinc-50"
            >
              <RefreshCw className={`h-4 w-4 ${docsLoading ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </div>
        </div>

        {docsLoading ? (
          <div className="space-y-2.5">
            <div className="h-20 animate-pulse rounded-xl border border-zinc-200 bg-white" />
            <div className="h-20 animate-pulse rounded-xl border border-zinc-200 bg-white" />
          </div>
        ) : docsError ? (
          <div className="rounded-xl border border-zinc-200 bg-white px-4 py-4 text-sm text-zinc-600">
            Click refresh to sync ingested documents.
          </div>
        ) : filteredDocuments.length === 0 ? (
          <div className="rounded-xl border border-zinc-200 bg-white px-4 py-8 text-center text-sm text-zinc-600 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
            {documents.length === 0
              ? "No documents indexed yet. Upload a file or paste notes above."
              : "No documents match your search."}
          </div>
        ) : (
          <div
            className={`grid gap-5 ${
              selectedDocId ? "lg:grid-cols-12" : "grid-cols-1"
            }`}
          >
            {/* Documents Card List */}
            <div
              className={`space-y-2.5 ${
                selectedDocId ? "lg:col-span-5" : "grid gap-3 md:grid-cols-2 space-y-0"
              }`}
            >
              {filteredDocuments.map((doc) => {
                const isSelected = String(doc.id) === String(selectedDocId);
                return (
                  <div
                    key={doc.id}
                    onClick={() => handleSelectDocument(doc)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        handleSelectDocument(doc);
                      }
                    }}
                    className={`cursor-pointer rounded-xl border p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition ${
                      isSelected
                        ? "border-[#E2A93B] bg-[#E2A93B]/10"
                        : "border-zinc-200 bg-white hover:border-zinc-300 hover:bg-zinc-50/60"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex min-w-0 items-start gap-2.5">
                        <FileText className="mt-0.5 h-4 w-4 shrink-0 text-[#B8821D]" />
                        <div className="min-w-0">
                          <h3 className="truncate text-[15px] font-semibold text-zinc-900">
                            {doc.title}
                          </h3>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
                            <span className="rounded-full border border-zinc-200 bg-zinc-100 px-2.5 py-0.5 font-medium text-zinc-700">
                              {doc.project || "General"}
                            </span>
                            <span className="rounded-full border border-zinc-200 bg-zinc-100 px-2.5 py-0.5 text-zinc-700">
                              {doc.source_type}
                            </span>
                            <span className="tabular-nums text-zinc-500">
                              {formatDate(doc.uploaded_at)}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 flex items-center justify-between border-t border-zinc-200/80 pt-2.5 text-xs tabular-nums">
                      <div className="flex items-center gap-2">
                        <span className="rounded border border-zinc-200 bg-white px-2 py-0.5 font-medium text-zinc-700">
                          {doc.chunk_count} chunks
                        </span>
                        <span className="rounded border border-[#E2A93B]/40 bg-[#E2A93B]/15 px-2 py-0.5 font-semibold text-zinc-950">
                          {doc.card_count} cards
                        </span>
                      </div>

                      <span className="inline-flex items-center gap-1 font-semibold text-[#B8821D]">
                        {isSelected ? "Viewing Chunks" : "View Chunks"}
                        <ChevronRight className="h-3.5 w-3.5" />
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Extracted Chunks Panel */}
            {selectedDocId && (
              <div className="lg:col-span-7">
                <div className="sticky top-6 rounded-xl border border-zinc-200 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
                  <div className="flex items-start justify-between gap-3 border-b border-zinc-200 pb-3.5">
                    <div>
                      <h3 className="text-base font-semibold text-zinc-950">
                        Extracted Chunks
                      </h3>
                      <p className="mt-0.5 text-xs text-zinc-600">
                        {selectedDocument?.title || "Selected document"}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDocId("");
                        setChunks([]);
                        setChunkSearch("");
                      }}
                      aria-label="Close document chunks panel"
                      className="rounded-lg border border-zinc-300 bg-white p-1.5 text-zinc-600 transition hover:bg-zinc-50 hover:text-zinc-950"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  {/* Chunks Search Filter */}
                  <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
                      <input
                        type="search"
                        value={chunkSearch}
                        onChange={(e) => setChunkSearch(e.target.value)}
                        placeholder="Filter chunks in this document..."
                        aria-label="Filter extracted chunks"
                        className="w-full rounded-lg border border-zinc-300 bg-white py-2 pl-9 pr-3 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-[#E2A93B] focus:outline-none focus:ring-2 focus:ring-[#E2A93B]/30"
                      />
                    </div>
                    <span className="rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs font-semibold tabular-nums text-zinc-700">
                      {filteredChunks.length} chunk{filteredChunks.length === 1 ? "" : "s"}
                    </span>
                  </div>

                  {/* Chunks List */}
                  <div className="mt-4 max-h-[540px] space-y-3 overflow-y-auto pr-1">
                    {chunksLoading ? (
                      <div className="space-y-2.5">
                        <div className="h-24 animate-pulse rounded-lg bg-zinc-100" />
                        <div className="h-24 animate-pulse rounded-lg bg-zinc-100" />
                      </div>
                    ) : chunksError ? (
                      <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-800">
                        {chunksError}
                      </div>
                    ) : filteredChunks.length === 0 ? (
                      <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-4 py-6 text-center text-sm text-zinc-600">
                        {chunks.length === 0
                          ? "No extracted chunks found for this document."
                          : "No chunks match your filter."}
                      </div>
                    ) : (
                      filteredChunks.map((ch, idx) => (
                        <div
                          key={ch.id || idx}
                          className="rounded-lg border border-zinc-200 bg-zinc-50 p-3.5"
                        >
                          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded-md border border-[#E2A93B]/40 bg-[#E2A93B]/15 px-2 py-0.5 text-xs font-semibold tabular-nums text-zinc-950">
                                Chunk #{idx + 1}
                              </span>
                              <span className="rounded-md border border-zinc-200 bg-white px-2 py-0.5 text-xs font-medium tabular-nums text-zinc-700">
                                Page {ch.page}
                              </span>
                            </div>
                            <span className="text-xs font-medium tabular-nums text-zinc-500">
                              {ch.char_count} chars
                            </span>
                          </div>
                          <p className="whitespace-pre-wrap text-sm leading-relaxed text-zinc-700">
                            {ch.text}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
