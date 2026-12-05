import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  Database,
  FileText,
  FileUp,
  RefreshCw,
  Search,
  UploadCloud,
  X,
  XCircle,
} from "lucide-react";
import { DejaVuLogo } from "../components/Sidebar";
import {
  fetchDevChunks,
  fetchDocuments,
  ingestFile,
  ingestText,
} from "../lib/api";

const SOURCE_TYPES = [
  { value: "postmortem", label: "Postmortem" },
  { value: "rfc", label: "RFC / Design Doc" },
  { value: "meeting_notes", label: "Meeting Notes" },
  { value: "slack_thread", label: "Slack Thread" },
  { value: "policy", label: "Policy / Runbook" },
  { value: "document", label: "Document" },
];

function formatDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 16);
  return d.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function DevInspector() {
  const [documents, setDocuments] = useState([]);
  const [chunks, setChunks] = useState([]);
  const [loadingChunks, setLoadingChunks] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [selectedDocId, setSelectedDocId] = useState("");
  const [searchText, setSearchText] = useState("");

  // Quick Record Uploader state
  const [mode, setMode] = useState("file");
  const [title, setTitle] = useState("");
  const [project, setProject] = useState("");
  const [sourceType, setSourceType] = useState("rfc");
  const [selectedFile, setSelectedFile] = useState(null);
  const [rawText, setRawText] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [uploadSummary, setUploadSummary] = useState(null);

  const fileInputRef = useRef(null);

  const loadInspectorData = useCallback(async (docIdOverride) => {
    const activeDocId = docIdOverride !== undefined ? docIdOverride : selectedDocId;
    setLoadingChunks(true);
    setLoadError("");
    try {
      const [docsRes, chunksRes] = await Promise.all([
        fetchDocuments(),
        fetchDevChunks({ document_id: activeDocId || null, limit: 200 }),
      ]);
      setDocuments(docsRes);
      setChunks(chunksRes);
    } catch (err) {
      setLoadError(err.message || "Unable to load chunks.");
    } finally {
      setLoadingChunks(false);
    }
  }, [selectedDocId]);

  useEffect(() => {
    loadInspectorData();
  }, [loadInspectorData]);

  const filteredChunks = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return chunks;
    return chunks.filter(
      (ch) =>
        ch.text.toLowerCase().includes(q) ||
        ch.document_title.toLowerCase().includes(q) ||
        ch.id.toLowerCase().includes(q)
    );
  }, [chunks, searchText]);

  function handleFileChange(file) {
    if (!file) return;
    setSelectedFile(file);
    if (!title.trim()) {
      setTitle(file.name.replace(/\.[^/.]+$/, ""));
    }
  }

  async function handleQuickIngest(e) {
    e.preventDefault();
    if (uploading) return;

    setUploadError("");
    setUploadSummary(null);
    setUploading(true);

    try {
      let res;
      if (mode === "file") {
        if (!selectedFile) {
          throw new Error("Select a PDF, TXT, or MD file first.");
        }
        res = await ingestFile({
          file: selectedFile,
          title: title.trim() || selectedFile.name,
          project: project.trim() || null,
          source_type: sourceType,
        });
      } else {
        if (!title.trim() || !rawText.trim()) {
          throw new Error("Enter both a title and text content.");
        }
        res = await ingestText({
          title: title.trim(),
          project: project.trim() || null,
          source_type: sourceType,
          text: rawText.trim(),
        });
      }

      setUploadSummary(res);
      setSelectedFile(null);
      setRawText("");
      setTitle("");

      // Auto-filter to the newly uploaded document and reload saved chunks
      const newDocId = res.document_id || "";
      setSelectedDocId(newDocId);
      await loadInspectorData(newDocId);
    } catch (err) {
      setUploadError(err.message || "Failed to ingest record.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b border-zinc-200 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-6 py-4">
          <div className="flex items-center gap-3">
            <DejaVuLogo className="h-8 w-8" />
            <div>
              <h1 className="text-lg font-bold tracking-tight text-zinc-950">
                Developer Data Inspector
              </h1>
              <p className="text-xs text-zinc-500">
                Upload records and inspect saved chunks
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <a
              href="/"
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-sm font-medium text-zinc-800 transition hover:bg-zinc-50"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to App
            </a>

            <button
              type="button"
              onClick={() => loadInspectorData()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E2A93B] px-4 py-2 text-sm font-semibold text-zinc-950 shadow-xs transition-colors hover:bg-[#D1982A]"
            >
              <RefreshCw className={`h-4 w-4 ${loadingChunks ? "animate-spin" : ""}`} />
              Refresh Chunks
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-6 py-7">
        {/* Quick Record Uploader */}
        <section className="rounded-xl border border-zinc-200 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <FileUp className="h-4 w-4 text-[#B8821D]" />
              <h2 className="text-base font-semibold text-zinc-950">
                Quick Record Uploader
              </h2>
            </div>

            <div className="inline-flex rounded-lg bg-zinc-100 p-1">
              <button
                type="button"
                onClick={() => setMode("file")}
                className={`rounded-md px-3 py-1 text-xs transition ${
                  mode === "file"
                    ? "bg-white font-semibold text-zinc-950 shadow-xs"
                    : "font-medium text-zinc-600 hover:text-zinc-900"
                }`}
              >
                Upload File
              </button>
              <button
                type="button"
                onClick={() => setMode("text")}
                className={`rounded-md px-3 py-1 text-xs transition ${
                  mode === "text"
                    ? "bg-white font-semibold text-zinc-950 shadow-xs"
                    : "font-medium text-zinc-600 hover:text-zinc-900"
                }`}
              >
                Paste Text
              </button>
            </div>
          </div>

          <form onSubmit={handleQuickIngest} className="space-y-4">
            <div className="grid gap-3 md:grid-cols-3">
              <div>
                <label
                  htmlFor="dev-title"
                  className="mb-1 block text-sm font-semibold text-zinc-800"
                >
                  Title
                </label>
                <input
                  id="dev-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Record title"
                  className="w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-[15px] text-zinc-900 placeholder:text-zinc-400 focus:border-[#E2A93B] focus:outline-none focus:ring-2 focus:ring-[#E2A93B]/30"
                />
              </div>

              <div>
                <label
                  htmlFor="dev-project"
                  className="mb-1 block text-sm font-semibold text-zinc-800"
                >
                  Project
                </label>
                <input
                  id="dev-project"
                  type="text"
                  value={project}
                  onChange={(e) => setProject(e.target.value)}
                  placeholder="e.g., Payments"
                  className="w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-[15px] text-zinc-900 placeholder:text-zinc-400 focus:border-[#E2A93B] focus:outline-none focus:ring-2 focus:ring-[#E2A93B]/30"
                />
              </div>

              <div>
                <label
                  htmlFor="dev-source-type"
                  className="mb-1 block text-sm font-semibold text-zinc-800"
                >
                  Source Type
                </label>
                <select
                  id="dev-source-type"
                  value={sourceType}
                  onChange={(e) => setSourceType(e.target.value)}
                  className="w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-[15px] text-zinc-900 focus:border-[#E2A93B] focus:outline-none focus:ring-2 focus:ring-[#E2A93B]/30"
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
              <div className="flex flex-wrap items-center gap-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.txt,.md,.markdown"
                  className="sr-only"
                  onChange={(e) => handleFileChange(e.target.files?.[0])}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 bg-zinc-50 px-4 py-2 text-sm font-medium text-zinc-800 transition hover:border-[#E2A93B] hover:bg-white"
                >
                  <UploadCloud className="h-4 w-4 text-[#B8821D]" />
                  {selectedFile ? selectedFile.name : "Choose PDF / TXT / MD"}
                </button>
                {selectedFile && (
                  <button
                    type="button"
                    onClick={() => setSelectedFile(null)}
                    aria-label="Clear file"
                    className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            ) : (
              <textarea
                rows={4}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder="Paste raw text to chunk, embed, and inspect..."
                aria-label="Paste text to ingest"
                className="w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-[15px] text-zinc-900 placeholder:text-zinc-400 focus:border-[#E2A93B] focus:outline-none focus:ring-2 focus:ring-[#E2A93B]/30"
              />
            )}

            {uploadError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800">
                {uploadError}
              </div>
            )}

            {uploadSummary && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-900 tabular-nums">
                Ingested <strong>{uploadSummary.title}</strong> —{" "}
                {uploadSummary.chunks_created} chunks, {uploadSummary.cards_created} cards,{" "}
                {(uploadSummary.collisions || []).length} collisions.
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={
                  uploading ||
                  (mode === "file" ? !selectedFile : !title.trim() || !rawText.trim())
                }
                className="inline-flex items-center gap-2 rounded-lg bg-[#E2A93B] px-5 py-2.5 text-[15px] font-semibold text-zinc-950 shadow-xs transition-colors hover:bg-[#D1982A] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <FileUp className="h-4 w-4" />
                {uploading ? "Ingesting..." : "Ingest & Inspect Chunks"}
              </button>
            </div>
          </form>
        </section>

        {/* Saved Chunks Viewer */}
        <section className="space-y-4">
          <div className="flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)] sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center">
              <select
                aria-label="Filter chunks by document"
                value={selectedDocId}
                onChange={(e) => setSelectedDocId(e.target.value)}
                className="rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 focus:border-[#E2A93B] focus:outline-none focus:ring-2 focus:ring-[#E2A93B]/30 sm:max-w-xs"
              >
                <option value="">All Documents</option>
                {documents.map((doc) => (
                  <option key={doc.id} value={doc.id}>
                    {doc.title} ({doc.chunk_count}c)
                  </option>
                ))}
              </select>

              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
                <input
                  type="search"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="Search chunk text, document title, or chunk ID..."
                  aria-label="Search saved chunks"
                  className="w-full rounded-lg border border-zinc-300 bg-white py-2 pl-9 pr-3.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-[#E2A93B] focus:outline-none focus:ring-2 focus:ring-[#E2A93B]/30"
                />
              </div>
            </div>

            <div className="inline-flex items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs font-semibold tabular-nums text-zinc-700">
              <Database className="h-3.5 w-3.5 text-[#B8821D]" />
              {filteredChunks.length} matching chunk{filteredChunks.length === 1 ? "" : "s"}
            </div>
          </div>

          {loadError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
              {loadError}
            </div>
          )}

          {loadingChunks ? (
            <div className="space-y-3">
              <div className="h-32 animate-pulse rounded-xl border border-zinc-200 bg-white" />
              <div className="h-32 animate-pulse rounded-xl border border-zinc-200 bg-white" />
            </div>
          ) : filteredChunks.length === 0 ? (
            <div className="rounded-xl border border-zinc-200 bg-white p-8 text-center text-sm text-zinc-600 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
              No saved chunks found for the current filter.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredChunks.map((ch) => (
                <article
                  key={ch.id}
                  className="rounded-xl border border-zinc-200 bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 pb-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <FileText className="h-4 w-4 text-[#B8821D]" />
                      <span className="text-sm font-semibold text-zinc-950">
                        {ch.document_title}
                      </span>
                      {ch.project && (
                        <span className="rounded-full border border-zinc-200 bg-zinc-100 px-2.5 py-0.5 text-xs font-medium text-zinc-700">
                          {ch.project}
                        </span>
                      )}
                      <span className="rounded-md border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-xs font-medium tabular-nums text-zinc-700">
                        Page {ch.page}
                      </span>
                      <span className="rounded-md border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-xs tabular-nums text-zinc-600">
                        {ch.char_count} chars
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      {ch.has_embedding ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                          <CheckCircle2 className="h-3 w-3" />
                          Embedded ✓
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-800">
                          <XCircle className="h-3 w-3" />
                          Missing
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 tabular-nums">
                    <span>Chunk ID: {ch.id}</span>
                    <span>{formatDate(ch.created_at)}</span>
                  </div>

                  <div className="mt-3 max-h-60 overflow-y-auto whitespace-pre-wrap rounded-lg border border-zinc-200/80 bg-zinc-50 p-3.5 text-sm leading-relaxed text-zinc-800">
                    {ch.text}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
