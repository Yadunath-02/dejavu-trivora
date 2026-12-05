import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronRight,
  FileText,
  FileUp,
  FolderKanban,
  Info,
  Layers,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  UploadCloud,
  User,
  X,
} from "lucide-react";
import { fetchDocumentChunks, ingestFile, ingestText } from "../lib/api";
import SourceBadge, { SOURCE_FILTER_OPTIONS } from "../components/SourceBadge";

const MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024;
const SUPPORTED_ACCEPT =
  ".pdf,.docx,.xlsx,.xlsm,.xls,.csv,.json,.md,.markdown,.txt,.log,.yaml,.yml,.sql,.py,.ts,.tsx,.js,.jsx,.html,.xml,.toml,.ini,.cfg,.sh,.bat";
const BINARY_EXTENSIONS = new Set([
  ".exe", ".dll", ".so", ".dylib", ".bin", ".zip", ".tar", ".gz", ".7z", ".rar",
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".ico",
  ".mp3", ".wav", ".mp4", ".mov", ".avi", ".mkv", ".woff", ".woff2", ".ttf",
]);

const PROJECT_CHIPS = ["Payments", "Auth", "Infra", "Core API"];
const SOURCE_TYPES = [
  { value: "postmortem", label: "Postmortem" },
  { value: "rfc", label: "RFC / Design Doc" },
  { value: "meeting_notes", label: "Meeting Notes" },
  { value: "slack_thread", label: "Slack Thread" },
  { value: "policy", label: "Policy / Runbook" },
];

const CATEGORIES = [
  "all",
  "decision",
  "incident",
  "lesson",
  "architecture",
  "policy",
];

const CATEGORY_BADGES = {
  decision: "border-[#E2A93B]/45 bg-[#E2A93B]/15 text-zinc-950",
  incident: "border-rose-200 bg-rose-50 text-rose-800",
  lesson: "border-amber-200 bg-amber-50 text-amber-900",
  architecture: "border-zinc-300 bg-zinc-100 text-zinc-800",
  policy: "border-emerald-200 bg-emerald-50 text-emerald-800",
};

const STATUS_BADGES = {
  active: "border-emerald-200 bg-emerald-50 text-emerald-800",
  superseded: "border-amber-200 bg-amber-50 text-amber-900",
  resolved: "border-zinc-200 bg-zinc-100 text-zinc-700",
};

function formatBytes(bytes) {
  if (!bytes && bytes !== 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getFileFormatBadge(filename) {
  const parts = String(filename || "").split(".");
  if (parts.length < 2) return "TEXT";
  return parts.pop().toUpperCase();
}

function validateFileBeforeUpload(file) {
  if (!file) return "Please select a document to upload.";
  if (file.size === 0) return "The selected file is empty (0 bytes).";
  if (file.size > MAX_FILE_SIZE_BYTES) {
    return "File exceeds the 15 MB limit. Please upload a smaller document.";
  }
  const dotIdx = file.name.lastIndexOf(".");
  if (dotIdx !== -1) {
    const ext = file.name.slice(dotIdx).toLowerCase();
    if (BINARY_EXTENSIONS.has(ext)) {
      return `Unsupported binary format (${ext}). Supported formats: PDF, DOCX, XLSX/XLS, CSV, JSON, Markdown, TXT, Logs, YAML, SQL, and code.`;
    }
  }
  return "";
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

export default function KnowledgeHubView({
  stats,
  projects,
  cards,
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

  const [submitting, setSubmitting] = useState(false);
  const [wakingUp, setWakingUp] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [extractionResult, setExtractionResult] = useState(null);

  const [activeCategory, setActiveCategory] = useState("all");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [knowledgeSearch, setKnowledgeSearch] = useState("");

  const [docSearch, setDocSearch] = useState("");
  const [selectedDocId, setSelectedDocId] = useState("");
  const [chunks, setChunks] = useState([]);
  const [chunksLoading, setChunksLoading] = useState(false);
  const [chunksError, setChunksError] = useState("");
  const [chunkSearch, setChunkSearch] = useState("");

  const fileInputRef = useRef(null);
  const datalistId = useId();

  const projectSuggestions = useMemo(() => {
    const merged = new Set([...projects, ...PROJECT_CHIPS]);
    return Array.from(merged).sort((a, b) => a.localeCompare(b));
  }, [projects]);

  const categoryCounts = useMemo(() => {
    const counts = { all: cards.length };
    for (const cat of CATEGORIES) {
      if (cat !== "all") counts[cat] = 0;
    }
    for (const c of cards) {
      const key = String(c.type || "decision").toLowerCase();
      counts[key] = (counts[key] || 0) + 1;
    }
    return counts;
  }, [cards]);

  const filteredCards = useMemo(() => {
    const q = knowledgeSearch.trim().toLowerCase();
    return cards.filter((c) => {
      if (activeCategory !== "all" && c.type !== activeCategory) return false;
      if (sourceFilter !== "all" && String(c.source_provider || "manual").toLowerCase() !== sourceFilter) return false;
      if (!q) return true;
      const hay = [
        c.title,
        c.summary,
        c.reasoning,
        c.solution,
        c.project,
        c.source_document_title,
        c.source_provider,
        ...(c.people || []),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [cards, activeCategory, sourceFilter, knowledgeSearch]);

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

  useEffect(() => {
    if (
      selectedDocId &&
      documents.length > 0 &&
      !documents.some((d) => String(d.id) === String(selectedDocId))
    ) {
      setSelectedDocId("");
      setChunks([]);
    }
  }, [documents, selectedDocId]);

  function handleFilePicked(file) {
    if (!file) return;
    const validationErr = validateFileBeforeUpload(file);
    if (validationErr) {
      setSubmitError(validationErr);
      setSelectedFile(null);
      return;
    }
    setSubmitError("");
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

    if (mode === "file") {
      const validationErr = validateFileBeforeUpload(selectedFile);
      if (validationErr) {
        setSubmitError(validationErr);
        return;
      }
    } else if (!title.trim() || !rawText.trim()) {
      setSubmitError("Please provide both a document title and text content.");
      return;
    }

    setSubmitting(true);
    setWakingUp(false);

    try {
      let res;
      if (mode === "file") {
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
      // Preserve form inputs on failure so user can retry without re-typing
      setSubmitError(err.message || "Unable to process document.");
    } finally {
      setSubmitting(false);
      setWakingUp(false);
    }
  }

  const collisions = extractionResult?.collisions || [];
  const extractedCards = extractionResult?.cards || [];

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      {/* 1. Header & Live Workspace Bar */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-950">
            Knowledge Hub
          </h1>
          <p className="mt-1 text-sm text-zinc-600">
            Upload organizational documents to extract, categorize, and connect institutional memory.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold tabular-nums">
          <span className="rounded-full border border-zinc-200 bg-white px-3 py-1.5 text-zinc-800 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
            Documents: {stats ? stats.documents : documents.length}
          </span>
          <span className="rounded-full border border-[#E2A93B]/45 bg-[#E2A93B]/15 px-3 py-1.5 text-zinc-950">
            Knowledge Cards: {stats ? stats.memory_cards : cards.length}
          </span>
          <span
            className={`rounded-full border px-3 py-1.5 ${
              stats && stats.conflicts > 0
                ? "border-rose-200 bg-rose-50 text-rose-800"
                : "border-zinc-200 bg-white text-zinc-800"
            }`}
          >
            Conflicts: {stats ? stats.conflicts : 0}
          </span>
        </div>
      </div>

      {/* 2. Upload Document & Note Collector */}
      <section className="space-y-5 rounded-xl border border-zinc-200 bg-white p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-zinc-950">
              Collect & Categorize New Knowledge
            </h2>
            <p className="text-xs text-zinc-500">
              Supported formats: PDF, DOCX, XLSX/XLS, CSV, JSON, Markdown, TXT, Logs, YAML, SQL, and source code (max 15 MB).
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Knowledge input method"
            className="inline-flex rounded-lg bg-zinc-100 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === "file"}
              onClick={() => {
                setMode("file");
                setSubmitError("");
              }}
              className={`rounded-md px-3.5 py-1.5 text-sm transition ${
                mode === "file"
                  ? "bg-white font-semibold text-zinc-950 shadow-xs"
                  : "font-medium text-zinc-600 hover:text-zinc-900"
              }`}
            >
              Upload Document
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "text"}
              onClick={() => {
                setMode("text");
                setSubmitError("");
              }}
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

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <label
                htmlFor="hub-title"
                className="mb-1.5 block text-sm font-semibold text-zinc-800"
              >
                Title
              </label>
              <input
                id="hub-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Auto-filled from filename or enter title"
                className="w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-[15px] text-zinc-900 placeholder:text-zinc-400 focus:border-[#E2A93B] focus:outline-none focus:ring-2 focus:ring-[#E2A93B]/30"
              />
            </div>

            <div>
              <label
                htmlFor="hub-project"
                className="mb-1.5 block text-sm font-semibold text-zinc-800"
              >
                Project
              </label>
              <input
                id="hub-project"
                list={datalistId}
                type="text"
                value={project}
                onChange={(e) => setProject(e.target.value)}
                placeholder="Optional project or team name"
                className="w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-[15px] text-zinc-900 placeholder:text-zinc-400 focus:border-[#E2A93B] focus:outline-none focus:ring-2 focus:ring-[#E2A93B]/30"
              />
              <datalist id={datalistId}>
                {projectSuggestions.map((sug) => (
                  <option key={sug} value={sug} />
                ))}
              </datalist>
              {projectSuggestions.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {projectSuggestions.slice(0, 4).map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => setProject(chip)}
                      className={`rounded-md border px-2 py-0.5 text-xs font-medium transition ${
                        project === chip
                          ? "border-[#E2A93B] bg-[#E2A93B]/20 text-zinc-950"
                          : "border-zinc-200 bg-zinc-50 text-zinc-600 hover:border-zinc-300 hover:text-zinc-900"
                      }`}
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div>
              <label
                htmlFor="hub-source-type"
                className="mb-1.5 block text-sm font-semibold text-zinc-800"
              >
                Source Type
              </label>
              <select
                id="hub-source-type"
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
                accept={SUPPORTED_ACCEPT}
                className="sr-only"
                aria-label="Choose supported document file"
                onChange={(e) => {
                  handleFilePicked(e.target.files?.[0]);
                  e.target.value = "";
                }}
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
                  className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-9 text-center transition ${
                    dragActive
                      ? "border-[#E2A93B] bg-[#E2A93B]/10"
                      : "border-zinc-300 bg-zinc-50 hover:border-[#E2A93B] hover:bg-[#E2A93B]/5"
                  }`}
                >
                  <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-[#E2A93B]/30 bg-[#E2A93B]/15 text-[#B8821D]">
                    <UploadCloud className="h-5 w-5" />
                  </div>
                  <p className="text-[15px] font-medium text-zinc-800">
                    Drop a document here, or{" "}
                    <span className="font-semibold text-[#B8821D]">browse files</span>
                  </p>
                  <p className="mt-1 text-xs text-zinc-500">
                    PDF, DOCX, XLSX/XLS, CSV, JSON, Markdown, TXT, Logs, YAML, SQL, or code
                  </p>
                </div>
              ) : (
                <div className="flex items-center justify-between rounded-xl border border-[#E2A93B]/45 bg-[#E2A93B]/10 px-4 py-3.5">
                  <div className="flex items-center gap-3">
                    <FileText className="h-5 w-5 text-[#B8821D]" />
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[15px] font-semibold text-zinc-900">
                          {selectedFile.name}
                        </span>
                        <span className="rounded-md border border-[#E2A93B]/40 bg-white px-2 py-0.5 text-xs font-semibold text-zinc-900">
                          {getFileFormatBadge(selectedFile.name)}
                        </span>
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
                htmlFor="hub-raw-text"
                className="mb-1.5 block text-sm font-semibold text-zinc-800"
              >
                Notes or Thread Content
              </label>
              <textarea
                id="hub-raw-text"
                rows={6}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder="Paste meeting notes, Slack discussions, RFC excerpts, or incident logs..."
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
                    ? "Waking up workspace — reading document, extracting knowledge, generating embeddings, and checking existing organizational memory..."
                    : "Reading document, extracting knowledge, generating 768-d embeddings, checking existing memory, and saving Memory Cards..."}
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
              {submitting ? "Processing..." : "Collect & Categorize"}
            </button>
          </div>
        </form>
      </section>

      {/* 3. Latest Processing & Categorization Result */}
      {extractionResult && (
        <section className="space-y-5 rounded-xl border border-zinc-200 bg-white p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {extractionResult.duplicate_skipped ? (
                <Info className="h-5 w-5 text-amber-600" />
              ) : (
                <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              )}
              <h2 className="text-base font-semibold text-zinc-950">
                {extractionResult.duplicate_skipped
                  ? `Already Indexed — ${extractionResult.title}`
                  : `Processed & Categorized — ${extractionResult.title}`}
              </h2>
            </div>
            {extractionResult.duplicate_skipped && (
              <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900">
                Duplicate Upload Prevented
              </span>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4">
              <div className="text-xs font-medium text-zinc-600">Chunks</div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-zinc-950">
                {extractionResult.chunks_created}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4">
              <div className="text-xs font-medium text-zinc-600">Knowledge Cards</div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-[#B8821D]">
                {extractionResult.cards_created}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4">
              <div className="text-xs font-medium text-zinc-600">Collisions</div>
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
            <div className="space-y-3 rounded-xl border border-rose-200 bg-rose-50/70 p-5">
              <div className="flex items-center gap-2 text-xs font-semibold text-rose-800">
                <ShieldAlert className="h-4 w-4 text-rose-600" />
                Memory Collisions & Supersessions Detected
              </div>
              <div className="space-y-3">
                {collisions.map((col, idx) => {
                  const isContradict = col.relation_type === "contradicts";
                  return (
                    <div
                      key={idx}
                      className={`space-y-2.5 rounded-xl border p-4 ${
                        isContradict
                          ? "border-rose-200 bg-white"
                          : "border-amber-200 bg-amber-50/80"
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
                        <span className="ml-auto font-medium tabular-nums text-zinc-600">
                          {col.similarityPct}% match
                        </span>
                      </div>

                      {col.explanation && (
                        <p className="text-sm leading-relaxed text-zinc-800">
                          {col.explanation}
                        </p>
                      )}

                      <div className="grid gap-2.5 sm:grid-cols-2">
                        <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
                          <div className="text-[11px] font-semibold text-zinc-500">
                            Newly Extracted Memory Card
                          </div>
                          <div className="mt-0.5 text-xs font-semibold text-zinc-900">
                            {col.source_card_title}
                          </div>
                          {col.source_quote && (
                            <blockquote className="mt-1.5 border-l-2 border-[#E2A93B] pl-2.5 text-xs text-zinc-600">
                              "{col.source_quote}"
                            </blockquote>
                          )}
                        </div>
                        <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
                          <div className="text-[11px] font-semibold text-zinc-500">
                            Existing Memory Card
                          </div>
                          <div className="mt-0.5 text-xs font-semibold text-zinc-900">
                            {col.target_card_title}
                          </div>
                          {col.target_quote && (
                            <blockquote className="mt-1.5 border-l-2 border-zinc-300 pl-2.5 text-xs text-zinc-600">
                              "{col.target_quote}"
                            </blockquote>
                          )}
                        </div>
                      </div>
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
                {extractionResult.duplicate_skipped
                  ? "Existing Categorized Knowledge Cards"
                  : "Newly Categorized Knowledge Cards"}
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                {extractedCards.map((card, idx) => {
                  const catCls =
                    CATEGORY_BADGES[card.type] ||
                    "border-zinc-200 bg-zinc-100 text-zinc-700";
                  return (
                    <button
                      key={card.id || idx}
                      type="button"
                      onClick={() => onSelectCard && onSelectCard(card)}
                      className="rounded-xl border border-zinc-200 bg-zinc-50 p-4 text-left transition hover:border-zinc-300 hover:bg-white hover:shadow-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold capitalize ${catCls}`}
                        >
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
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {/* 4A. Categorized Knowledge Base Explorer */}
      <section className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-zinc-950">
              Categorized Knowledge Base
            </h2>
            <p className="text-xs text-zinc-500">
              Browse structured insights extracted across all ingested sources. Click any card to view full reasoning, solution, and source quote.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter knowledge cards by source platform"
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-800 focus:border-[#E2A93B] focus:outline-none focus:ring-2 focus:ring-[#E2A93B]/30"
            >
              {SOURCE_FILTER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <div className="relative sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-zinc-400" />
              <input
                type="search"
                value={knowledgeSearch}
                onChange={(e) => setKnowledgeSearch(e.target.value)}
                placeholder="Search knowledge cards..."
                aria-label="Search categorized knowledge"
                className="w-full rounded-lg border border-zinc-300 bg-white py-2 pl-9 pr-3 text-[15px] text-zinc-900 placeholder:text-zinc-400 focus:border-[#E2A93B] focus:outline-none focus:ring-2 focus:ring-[#E2A93B]/30"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {CATEGORIES.map((cat) => {
            const active = activeCategory === cat;
            const count = categoryCounts[cat] ?? 0;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(cat)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold capitalize tabular-nums transition ${
                  active
                    ? "border-[#E2A93B] bg-[#E2A93B] text-zinc-950 shadow-xs"
                    : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50"
                }`}
              >
                <span>{cat === "all" ? "All Categories" : cat}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[11px] ${
                    active ? "bg-white/70 text-zinc-950" : "bg-zinc-100 text-zinc-600"
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {filteredCards.length === 0 ? (
          <div className="rounded-xl border border-zinc-200 bg-white p-8 text-center text-sm text-zinc-600 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
            {cards.length === 0
              ? "No categorized knowledge cards yet. Upload a document or paste notes above to populate your Knowledge Hub."
              : "No knowledge cards match this category or search query."}
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {filteredCards.map((card) => {
              const catCls =
                CATEGORY_BADGES[card.type] ||
                "border-zinc-200 bg-zinc-100 text-zinc-700";
              const statusCls =
                STATUS_BADGES[card.status] ||
                "border-zinc-200 bg-zinc-100 text-zinc-700";
              const isSuperseded = card.status === "superseded";

              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => onSelectCard && onSelectCard(card)}
                  className={`group flex flex-col justify-between rounded-xl border p-5 text-left shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition hover:border-zinc-300 hover:shadow-sm ${
                    isSuperseded
                      ? "border-amber-200/80 bg-zinc-50/90 opacity-90 hover:bg-white hover:opacity-100"
                      : "border-zinc-200 bg-white"
                  }`}
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold capitalize ${catCls}`}
                        >
                          {card.type}
                        </span>
                        <SourceBadge provider={card.source_provider || "manual"} />
                        {card.project && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-zinc-100 px-2.5 py-0.5 text-xs text-zinc-700">
                            <FolderKanban className="h-3 w-3 text-[#B8821D]" />
                            {card.project}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        {card.has_conflict && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-xs font-semibold text-rose-800">
                            <AlertTriangle className="h-3 w-3" />
                            Conflict
                          </span>
                        )}
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold capitalize ${statusCls}`}
                        >
                          {card.status}
                        </span>
                      </div>
                    </div>

                    <h3 className="mt-3 text-base font-semibold leading-snug text-zinc-900 group-hover:text-zinc-950">
                      {card.title}
                    </h3>
                    <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-zinc-600">
                      {card.summary}
                    </p>
                    {card.source_document_title && (
                      <div className="mt-2 inline-flex items-center gap-1 text-xs text-zinc-500">
                        <FileText className="h-3 w-3 text-zinc-400" />
                        <span className="truncate max-w-[300px]">{card.source_document_title}</span>
                      </div>
                    )}
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200/80 pt-3">
                    <div className="flex flex-wrap gap-1.5">
                      {card.people.slice(0, 2).map((person) => (
                        <span
                          key={person}
                          className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-zinc-100 px-2.5 py-0.5 text-xs font-medium text-zinc-700"
                        >
                          <User className="h-2.5 w-2.5 text-[#B8821D]" />
                          {person}
                        </span>
                      ))}
                      {card.people.length > 2 && (
                        <span className="text-xs tabular-nums text-zinc-500">
                          +{card.people.length - 2}
                        </span>
                      )}
                    </div>

                    {card.card_date && (
                      <span className="inline-flex items-center gap-1 text-xs tabular-nums text-zinc-500">
                        <Calendar className="h-3 w-3" />
                        {formatDate(card.card_date)}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* 4B. Ingested Documents & Extracted Chunks Explorer */}
      <section className="space-y-4 border-t border-zinc-200 pt-7">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="flex items-center gap-2 text-base font-semibold tabular-nums text-zinc-950">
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
              ? "No documents indexed yet. Upload a document or paste notes above."
              : "No documents match your search."}
          </div>
        ) : (
          <div
            className={`grid gap-5 ${
              selectedDocId ? "lg:grid-cols-12" : "grid-cols-1"
            }`}
          >
            <div
              className={
                selectedDocId
                  ? "space-y-2.5 lg:col-span-5"
                  : "grid gap-3 md:grid-cols-2"
              }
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
                    <div className="flex min-w-0 items-start gap-2.5">
                      <FileText className="mt-0.5 h-4 w-4 shrink-0 text-[#B8821D]" />
                      <div className="min-w-0 flex-1">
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
                            Uploaded: {formatDate(doc.uploaded_at)}
                          </span>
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

            {selectedDocId && (
              <div className="lg:col-span-7">
                <div className="sticky top-6 rounded-xl border border-zinc-200 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
                  <div className="flex items-start justify-between gap-3 border-b border-zinc-200 pb-3.5">
                    <div>
                      <h3 className="text-base font-semibold text-zinc-950">
                        Document Chunks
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
                      aria-label="Close extracted chunks panel"
                      className="rounded-lg border border-zinc-300 bg-white p-1.5 text-zinc-600 transition hover:bg-zinc-50 hover:text-zinc-950"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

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
