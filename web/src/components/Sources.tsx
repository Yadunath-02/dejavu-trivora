"use client";
import { useMemo, useState } from "react";
import PageHeader from "./PageHeader";
import { FileText, MessageCircle, Type, UploadCloud } from "lucide-react";
import type { ImportResult, TeamData } from "./TeamApp";
import { api, apiForm, fmtTime } from "@/lib/client";
import { scanTextForBackendAlerts, uploadFileToBackend } from "@/lib/backend";
import { supabaseBrowser } from "@/lib/supabase";
import SourceBadge, { sourceLabel } from "./SourceBadge";

const MODES = [
  { id: "whatsapp", label: "WhatsApp chat", Icon: MessageCircle },
  { id: "file", label: "File", Icon: FileText },
  { id: "paste", label: "Paste text", Icon: Type },
] as const;
type Mode = (typeof MODES)[number]["id"];
const WA_ACCEPT = ".txt,.md,.markdown,text/plain,text/markdown";
const DOC_ACCEPT = ".pdf,.docx,.txt,.md,.markdown";
const WA_EXTENSIONS = [".txt", ".md", ".markdown"];
const DOC_EXTENSIONS = [".pdf", ".docx", ".txt", ".md", ".markdown", ".csv", ".xlsx", ".pptx", ".json"];
const SOURCE_TYPES = ["Meeting Transcript", "PDF Document", "Project Spec", "Report"];

function hasAllowedExtension(filename: string, allowed: string[]): boolean {
  const lower = filename.trim().toLowerCase();
  return allowed.some((ext) => lower.endsWith(ext));
}

export default function Sources({ data, teamId, refresh, onImported }: {
  data: TeamData; teamId: string; refresh: () => Promise<void>; onImported: (r: ImportResult) => void;
}) {
  const [mode, setMode] = useState<Mode>("whatsapp");
  const [file, setFile] = useState<File | null>(null);
  const [drag, setDrag] = useState(false);
  const [text, setText] = useState("");
  const [title, setTitle] = useState("");
  const [project, setProject] = useState("");
  const [sourceType, setSourceType] = useState(SOURCE_TYPES[0]);
  const [devNames, setDevNames] = useState("");
  const [clientNames, setClientNames] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [inner, setInner] = useState("");

  function pick(f: File | null) {
    if (!f) {
      setFile(null);
      return;
    }
    const allowed = mode === "whatsapp" ? WA_EXTENSIONS : DOC_EXTENSIONS;
    if (!hasAllowedExtension(f.name, allowed)) {
      setFile(null);
      setMsg({
        ok: false,
        text:
          mode === "whatsapp"
            ? "Unsupported file type. Choose a .txt, .md, or .markdown chat file."
            : "Unsupported file type. Choose a .pdf, .docx, .txt, or .md file.",
      });
      return;
    }
    setMsg(null);
    setFile(f);
    if (!title) setTitle(f.name.replace(/\.[^.]+$/, ""));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    try {
      if (mode === "whatsapp") {
        if (!file) throw new Error("Choose a .txt or .md chat file first.");
        const rawText = await file.text();
        const r = await api<ImportResult & { participants: string[]; skippedSystem: number; skippedMedia: number }>("/api/ingest/whatsapp", {
          teamId, filename: file.name, text: rawText, devNames, clientNames,
        });
        await Promise.allSettled([
          uploadFileToBackend(file, {
            teamId,
            title: file.name,
            sourceLabel: file.name.toLowerCase().endsWith(".txt") ? "whatsapp" : "Markdown Chat",
          }),
          scanTextForBackendAlerts({
            team_id: teamId,
            title: file.name,
            text: rawText.slice(0, 8000),
            source_type: "whatsapp_chat",
            source_provider: "whatsapp",
          }),
        ]);
        setMsg({ ok: true, text: `Imported ${r.imported} items from ${r.participants.length} contributor${r.participants.length === 1 ? "" : "s"} (${file.name}).` });
        onImported(r);
      } else {
        if (mode === "file") {
          if (!file) throw new Error("Choose a file first.");
          const form = new FormData();
          form.set("file", file); form.set("teamId", teamId); form.set("title", title); form.set("project", project); form.set("sourceType", sourceType);

          const [backendRes, localRes] = await Promise.allSettled([
            uploadFileToBackend(file, {
              teamId,
              title: title || file.name,
              project,
              sourceLabel: sourceType,
            }),
            apiForm<ImportResult & { fileType: string; items: number; rows?: number; pages?: number; slides?: number }>("/api/ingest/file", form),
          ]);

          const b = backendRes.status === "fulfilled" ? backendRes.value : null;
          const r = localRes.status === "fulfilled" ? localRes.value : null;
          if (!b && !r) {
            const firstErr = backendRes.status === "rejected" ? backendRes.reason : (localRes as PromiseRejectedResult).reason;
            throw new Error(firstErr instanceof Error ? firstErr.message : "Upload failed.");
          }

          if (b) {
            const cardsCount = b.cards_created ?? 0;
            const decisionsCount = b.decisions_created ?? 0;
            const conflictsCount = b.conflicts_detected ?? 0;
            setMsg({
              ok: true,
              text: `Processed "${b.title || title || file.name}" (${sourceType}): ${cardsCount} Memory Cards, ${decisionsCount} Decisions, and ${conflictsCount} Conflicts extracted.`,
            });
          } else if (r) {
            const what = r.rows ? `${r.rows} rows` : `${r.items} chunks${r.pages ? ` from ${r.pages} pages` : ""}`;
            setMsg({ ok: true, text: `Added ${r.fileType} "${title || file.name}": ${what}.` });
          }
          if (r) {
            onImported(r);
          } else {
            await refresh();
          }
        } else {
          if (!text.trim()) throw new Error("Paste some text first.");
          const r = await api<ImportResult & { chunks: number }>("/api/ingest/text", {
            teamId, title: title || "Pasted notes", text, project, sourceType,
          });
          scanTextForBackendAlerts({
            team_id: teamId,
            title: title || "Pasted notes",
            text,
            source_type: sourceType,
            source_provider: "manual",
          }).catch(() => {});
          setMsg({ ok: true, text: `Added "${title || "Pasted notes"}" as ${r.chunks} ${r.chunks === 1 ? "chunk" : "chunks"}.` });
          onImported(r);
        }
        setText("");
      }
      setFile(null); setTitle("");
    } catch (err) {
      setMsg({ ok: false, text: (err as Error).message });
    }
    setBusy(false);
  }

  async function remove(id: string, name: string) {
    if (!confirm(`Delete "${name}" and everything imported from it? You can undo this from History.`)) return;
    const { error } = await supabaseBrowser().from("sources").delete().eq("id", id);
    if (error) setMsg({ ok: false, text: error.message });
    if (open === id) setOpen(null);
    await api("/api/topics/rebuild", { teamId }).catch(() => {});
    await refresh();
  }

  const people = useMemo(() => {
    const m = new Map<string, { tag: string; n: number }>();
    for (const x of data.messages) {
      const e = m.get(x.sender) ?? { tag: x.sender_tag, n: 0 };
      e.n++;
      m.set(x.sender, e);
    }
    return [...m.entries()].sort((a, b) => b[1].n - a[1].n);
  }, [data.messages]);

  async function setTag(sender: string, tag: string) {
    const { error } = await supabaseBrowser().rpc("set_sender_tag", { p_team: teamId, p_sender: sender, p_tag: tag });
    if (error) setMsg({ ok: false, text: error.message });
    await refresh();
  }

  const sources = useMemo(() => {
    const t = q.trim().toLowerCase();
    return data.sources.filter((s) => !t || `${s.name} ${sourceLabel(s.kind)} ${s.meta?.project ?? ""} ${s.meta?.sourceType ?? ""}`.toLowerCase().includes(t));
  }, [data.sources, q]);
  const openSource = data.sources.find((s) => s.id === open);
  const openItems = useMemo(() => {
    if (!open) return [];
    const t = inner.trim().toLowerCase();
    return data.messages.filter((m) => m.source_id === open && (!t || `${m.sender} ${m.subject ?? ""} ${m.body}`.toLowerCase().includes(t)));
  }, [data.messages, open, inner]);

  const isWa = mode === "whatsapp";
  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Ingest" />
      <div className="min-h-0 w-full flex-1 overflow-y-auto p-6">

      <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <form onSubmit={submit} className="card space-y-5 self-start p-6">
          <div role="tablist" aria-label="What are you adding?" className="grid grid-cols-3 gap-1.5 rounded-xl bg-zinc-100 p-1">
            {MODES.map(({ id, label, Icon }) => (
              <button key={id} type="button" role="tab" aria-selected={mode === id}
                onClick={() => { setMode(id); setFile(null); setMsg(null); }}
                className={`flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[13.5px] font-medium transition-colors ${mode === id ? "bg-white text-[#111111] shadow-xs" : "text-[#52525B] hover:text-[#111111]"}`}>
                <Icon size={15} aria-hidden />{label}
              </button>
            ))}
          </div>

          {mode !== "paste" ? (
            <div className="space-y-2.5">
              <label
                onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
                onDragLeave={() => setDrag(false)}
                onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files?.[0] ?? null); }}
                className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-4 py-8 text-center transition-colors ${drag ? "border-indigo-500 bg-indigo-50" : "border-[#E5E5EA] hover:border-zinc-300"}`}>
                <UploadCloud size={22} className="text-[#52525B]" aria-hidden />
                <span className="text-[15px] font-semibold text-[#111111]">{file ? `Replace file (${file.name})` : "Drop a file here or click to choose"}</span>
                <span className="text-[13.5px] leading-[1.45] text-[#52525B]">
                  {isWa
                    ? "WhatsApp Export (.txt) or Markdown chat / notes (.md, .markdown)"
                    : "PDF, DOCX, TXT, or Markdown (.pdf, .docx, .txt, .md, .markdown), up to 15 MB"}
                </span>
                <input
                  type="file"
                  className="sr-only"
                  accept={isWa ? WA_ACCEPT : DOC_ACCEPT}
                  onChange={(e) => {
                    pick(e.target.files?.[0] ?? null);
                    e.target.value = "";
                  }}
                />
              </label>

              {file && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E5E5EA] bg-[#FAFAFA] px-3.5 py-2.5 text-[13.5px]">
                  <div className="flex min-w-0 items-center gap-2">
                    <FileText className="h-4 w-4 shrink-0 text-[#52525B]" aria-hidden />
                    <span className="truncate font-medium text-[#111111]">{file.name}</span>
                    <span className="shrink-0 tabular-nums text-[#52525B]">
                      ({Math.max(1, Math.round(file.size / 1024))} KB)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFile(null)}
                    className="shrink-0 font-medium text-rose-700 hover:underline"
                  >
                    Remove
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div>
              <label className="label" htmlFor="paste">Text</label>
              <textarea id="paste" rows={8} className="input h-auto resize-y py-2" value={text} onChange={(e) => setText(e.target.value)}
                placeholder="Paste meeting notes, a Slack thread or an email…" />
            </div>
          )}

          {isWa ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label className="label" htmlFor="dev">Dev names</label>
                <input id="dev" className="input" placeholder="Alex, Jordan" value={devNames} onChange={(e) => setDevNames(e.target.value)} /></div>
              <div><label className="label" htmlFor="cl">Client names</label>
                <input id="cl" className="input" placeholder="Taylor" value={clientNames} onChange={(e) => setClientNames(e.target.value)} /></div>
              <p className="text-xs text-muted sm:col-span-2">Optional. Everyone else is tagged Other, and you can change roles later.</p>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2"><label className="label" htmlFor="title">Title</label>
                <input id="title" className="input" placeholder="Sprint 4 planning" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
              <div><label className="label" htmlFor="proj">Project</label>
                <input id="proj" className="input" placeholder="Checkout revamp" value={project} onChange={(e) => setProject(e.target.value)} /></div>
              <div><label className="label" htmlFor="stype">Source type</label>
                <select id="stype" className="input" value={sourceType} onChange={(e) => setSourceType(e.target.value)}>
                  {SOURCE_TYPES.map((t) => <option key={t}>{t}</option>)}
                </select></div>
            </div>
          )}

          {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-emerald-700" : "text-rose-700"}`}>{msg.text}</p>}
          <button className="btn-primary w-full justify-center" disabled={busy}>
            {busy ? "Adding to memory…" : isWa ? "Import chat" : "Add to memory"}
          </button>
        </form>

        <section className="card flex min-h-[420px] flex-col p-0">
          <div className="flex items-center gap-3 border-b border-[#E5E5EA] p-5">
            <h3 className="text-[16px] font-semibold text-[#111111]">Sources <span className="font-normal tabular-nums text-[#52525B]">({data.sources.length})</span></h3>
            <label className="sr-only" htmlFor="src-q">Search sources</label>
            <input id="src-q" className="input ml-auto max-w-60" placeholder="Search by name or project" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          {!openSource ? (
            <ul className="flex-1 divide-y divide-[#E5E5EA] overflow-y-auto">
              {sources.map((s) => (
                <li key={s.id} className="flex items-center gap-3.5 px-5 py-3.5 hover:bg-zinc-50">
                  {typeof s.meta?.fileType === "string"
                    ? <span className="chip shrink-0 gap-1 font-semibold text-[#52525B]"><FileText className="h-3.5 w-3.5" aria-hidden />{s.meta.fileType}</span>
                    : <SourceBadge kind={s.kind} />}
                  <button type="button" className="min-w-0 flex-1 text-left" onClick={() => { setOpen(s.id); setInner(""); }}>
                    <span className="block truncate text-[15.5px] font-semibold text-[#111111]">{s.name}</span>
                    <span className="block text-[13.5px] leading-[1.45] text-[#52525B]">
                      {s.message_count} {typeof s.meta?.rows === "number" ? (s.message_count === 1 ? "row" : "rows") : typeof s.meta?.slides === "number" ? (s.message_count === 1 ? "slide" : "slides") : s.kind === "document" ? (s.message_count === 1 ? "chunk" : "chunks") : (s.message_count === 1 ? "item" : "items")}
                      {typeof s.meta?.project === "string" && s.meta.project ? `, ${s.meta.project}` : ""}
                      {typeof s.meta?.sourceType === "string" ? `, ${s.meta.sourceType}` : ""}
                      , added {fmtTime(s.created_at)} by {data.members.find((m) => m.user_id === s.created_by)?.profiles?.display_name ?? "a member"}
                    </span>
                  </button>
                  <button type="button" className="text-[13.5px] font-medium text-rose-700 hover:underline" onClick={() => remove(s.id, s.name)}>Delete</button>
                </li>
              ))}
              {!sources.length && (
                <li className="p-8 text-center text-[14.5px] text-[#52525B]">{data.sources.length ? "No source matches that search." : "Nothing here yet. Import a chat or add a document to start the memory."}</li>
              )}
            </ul>
          ) : (
            <div className="flex flex-1 flex-col">
              <div className="flex flex-wrap items-center gap-2 border-b border-[#E5E5EA] px-4 py-3">
                <button type="button" className="btn-ghost btn-sm" onClick={() => setOpen(null)}>Back to sources</button>
                {typeof openSource.meta?.fileType === "string"
                  ? <span className="chip shrink-0 gap-1 font-semibold text-[#111111]"><FileText className="h-3.5 w-3.5" aria-hidden />{openSource.meta.fileType}</span>
                  : <SourceBadge kind={openSource.kind} />}
                <span className="min-w-0 flex-1 truncate text-[14.5px] font-semibold text-[#111111]">{openSource.name}</span>
                <label className="sr-only" htmlFor="in-q">Search inside this source</label>
                <input id="in-q" className="input max-w-48 h-9" placeholder="Search inside" value={inner} onChange={(e) => setInner(e.target.value)} />
              </div>
              <ol className="max-h-[560px] flex-1 space-y-2.5 overflow-y-auto p-4">
                {openItems.map((m) => (
                  <li key={m.id} className="rounded-2xl border border-[#E5E5EA] p-3.5">
                    <div className="mb-1 flex flex-wrap items-center gap-2 text-[13px] text-[#52525B]">
                      <span className="font-semibold text-[#111111]">{m.sender}</span>
                      <span className={`chip tag-${m.sender_tag}`}>{m.sender_tag}</span>
                      <time className="tabular-nums" dateTime={m.sent_at ?? undefined}>{fmtTime(m.sent_at)}</time>
                      {m.url && <a href={m.url} target="_blank" rel="noreferrer noopener" className="font-medium text-indigo-700 hover:underline">Open original</a>}
                    </div>
                    {m.subject && <p className="text-[14.5px] font-semibold text-[#111111]">{m.subject}</p>}
                    <p className="whitespace-pre-wrap text-[14.5px] leading-[1.6] text-[#1C1C1E]">{m.body}</p>
                  </li>
                ))}
                {!openItems.length && <li className="p-6 text-center text-[14.5px] text-[#52525B]">Nothing inside matches that search.</li>}
              </ol>
            </div>
          )}
        </section>
      </div>

      {people.length > 0 && (
        <section className="card mt-6 p-5">
          <h3 className="text-[16px] font-semibold text-[#111111]">People and roles</h3>
          <p className="mb-3 text-[14px] leading-[1.45] text-[#52525B]">Roles drive the Client, Dev and Other filter on the map.</p>
          <ul className="grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
            {people.map(([name, p]) => (
              <li key={name} className="flex items-center gap-3 text-[14px]">
                <span className="min-w-0 flex-1 truncate font-medium text-[#111111]">{name} <span className="text-[13px] tabular-nums text-[#52525B]">({p.n})</span></span>
                <label className="sr-only" htmlFor={`r-${name}`}>Role for {name}</label>
                <select id={`r-${name}`} className="input w-28 h-9 text-[13.5px]" value={p.tag} onChange={(e) => setTag(name, e.target.value)}>
                  <option>Client</option><option>Dev</option><option>Other</option>
                </select>
              </li>
            ))}
          </ul>
        </section>
      )}
      </div>
    </div>
  );
}
