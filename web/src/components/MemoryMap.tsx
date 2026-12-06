"use client";
import { Minus, Plus, RotateCcw, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { TeamData } from "./TeamApp";
import type { Message, Topic } from "@/lib/types";
import { api, fmtDay, fmtTime } from "@/lib/client";
import { supabaseBrowser } from "@/lib/supabase";
import MessageList from "./MessageList";

type Role = "All" | "Client" | "Dev" | "Other";
type Sel = { kind: "topic"; id: string } | { kind: "keyword"; topicId: string; keyword: string } | null;

const W = 1440;
const H = 810;
const CX = W / 2;
const CY = H / 2;
const MIN_ZOOM = 0.6;
const MAX_ZOOM = 2.5;

function clampZoom(z: number) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(z * 100) / 100));
}

function wrapTopicLabel(name: string, maxChars = 16): string[] {
  const clean = name.trim();
  if (clean.length <= maxChars) return [clean];
  const words = clean.split(/\s+/);
  if (words.length <= 1) return [clean];
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (next.length <= maxChars || !cur) {
      cur = next;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  if (lines.length <= 2) return lines;
  return [lines[0], lines.slice(1).join(" ")];
}

export default function MemoryMap({ data, teamId, refresh, goUpload }: {
  data: TeamData; teamId: string; refresh: () => Promise<void>; goUpload: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [role, setRole] = useState<Role>("All");
  const [sel, setSel] = useState<Sel>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragStartRef = useRef<{ clientX: number; clientY: number; panX: number; panY: number } | null>(null);
  const dragMovedRef = useRef(false);

  // Mouse-wheel zoom (0.6x to 2.5x) without scrolling the outer container
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 0.9;
      setZoom((z) => clampZoom(z * factor));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // ---------- timeline ----------
  const times = useMemo(
    () => data.messages.map((m) => (m.sent_at ? new Date(m.sent_at).getTime() : 0)).filter(Boolean).sort((a, b) => a - b),
    [data.messages],
  );
  const tMin = times[0] ?? 0;
  const tMax = times[times.length - 1] ?? 0;
  const [cutoff, setCutoff] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const cut = cutoff ?? tMax;
  useEffect(() => {
    if (!playing) return;
    const step = Math.max((tMax - tMin) / 60, 60_000);
    const id = setInterval(() => {
      setCutoff((c) => {
        const next = (c ?? tMin) + step;
        if (next >= tMax) { setPlaying(false); return tMax; }
        return next;
      });
    }, 120);
    return () => clearInterval(id);
  }, [playing, tMin, tMax]);

  // ---------- filtered view ----------
  const visible = useMemo(() => {
    const ok = new Map<string, Message>();
    for (const m of data.messages) {
      if (role !== "All" && m.sender_tag !== role) continue;
      if (m.sent_at && new Date(m.sent_at).getTime() > cut) continue;
      ok.set(m.id, m);
    }
    return ok;
  }, [data.messages, role, cut]);

  const topicStats = useMemo(() => {
    const s = new Map<string, { msgs: Message[]; kw: Map<string, number> }>();
    for (const l of data.links) {
      const m = visible.get(l.message_id);
      if (!m) continue;
      const e = s.get(l.topic_id) ?? { msgs: [] as Message[], kw: new Map<string, number>() };
      e.msgs.push(m);
      for (const k of l.matched_keywords) e.kw.set(k, (e.kw.get(k) ?? 0) + 1);
      s.set(l.topic_id, e);
    }
    return s;
  }, [data.links, visible]);

  const shown = useMemo(
    () => data.topics
      .map((t) => ({ t, st: topicStats.get(t.id) }))
      .filter((x) => x.st && x.st.msgs.length > 0)
      .sort((a, b) => b.st!.msgs.length - a.st!.msgs.length),
    [data.topics, topicStats],
  );

  // ---------- widescreen elliptical radial layout ----------
  const layout = useMemo(() => {
    const n = shown.length;
    const R = n > 10 ? 285 : 245;
    const max = Math.max(1, ...shown.map((x) => x.st!.msgs.length));
    return shown.map(({ t, st }, i) => {
      const a = (i / Math.max(n, 1)) * Math.PI * 2 - Math.PI / 2;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      const x = CX + cos * R * 1.48;
      const y = CY + sin * R * 0.84;
      const r = 20 + Math.sqrt(st!.msgs.length / max) * 24;
      const kws = [...st!.kw.entries()].sort((p, q) => q[1] - p[1]).slice(0, n > 12 ? 2 : 3);
      const leaves = kws.map(([k, c], j) => {
        const spread = n > 12 ? 0.17 : 0.22;
        const la = a + (j - (kws.length - 1) / 2) * spread;
        const lc = Math.cos(la);
        const lx = CX + lc * (R + 130) * 1.48;
        const ly = CY + Math.sin(la) * (R + 100) * 0.84;
        const anchor = (lc > 0.22 ? "start" : lc < -0.22 ? "end" : "middle") as "start" | "end" | "middle";
        const text = `${k} (${c})`;
        const pillW = Math.max(54, text.length * 7.6 + 18);
        const pillH = 24;
        const textX = anchor === "start" ? lx + 14 : anchor === "end" ? lx - 14 : lx;
        const textY = anchor === "middle" ? ly + (ly > CY ? 26 : -16) : ly + 4.5;
        const pillX = anchor === "start" ? textX - 9 : anchor === "end" ? textX - pillW + 9 : textX - pillW / 2;
        const pillY = textY - 16.5;
        return { k, c, text, x: lx, y: ly, anchor, textX, textY, pillX, pillY, pillW, pillH };
      });
      const decisions = st!.msgs.filter((m) => m.is_decision).length;
      const lines = wrapTopicLabel(t.name);
      const side = Math.abs(cos) >= 0.45;
      const anchor = (side ? (cos > 0 ? "end" : "start") : cos > 0.12 ? "start" : cos < -0.12 ? "end" : "middle") as
        | "start"
        | "end"
        | "middle";
      const labelX = side ? x - cos * (r + 16) : cos > 0.12 ? x + 12 : cos < -0.12 ? x - 12 : x;
      const labelY = side
        ? lines.length > 1
          ? y - 3
          : y + 5
        : sin < 0
          ? y - r - (lines.length > 1 ? 34 : 18)
          : y + r + 24;
      const lineHeight = 18;
      const pillW = Math.max(...lines.map((l) => l.length)) * 8.4 + 22;
      const pillH = lines.length * lineHeight + 10;
      const pillX = anchor === "start" ? labelX - 11 : anchor === "end" ? labelX - pillW + 11 : labelX - pillW / 2;
      const pillY = labelY - 16;
      return {
        t,
        x,
        y,
        r,
        label: { x: labelX, y: labelY, anchor, pillX, pillY, pillW, pillH, lineHeight },
        lines,
        count: st!.msgs.length,
        leaves,
        decisions,
        last: st!.msgs[st!.msgs.length - 1]?.sent_at,
      };
    });
  }, [shown]);

  const needle = search.trim().toLowerCase();

  function nodeMatchesSearch(n: (typeof layout)[number]) {
    if (!needle) return true;
    if (n.t.name.toLowerCase().includes(needle)) return true;
    return n.leaves.some((l) => l.k.toLowerCase().includes(needle));
  }

  function handlePointerDown(e: React.PointerEvent<SVGSVGElement>) {
    if (e.button !== 0) return;
    dragMovedRef.current = false;
    setDragging(true);
    dragStartRef.current = { clientX: e.clientX, clientY: e.clientY, panX: pan.x, panY: pan.y };
  }

  function handlePointerMove(e: React.PointerEvent<SVGSVGElement>) {
    if (!dragging || !dragStartRef.current || !containerRef.current) return;
    const dx = e.clientX - dragStartRef.current.clientX;
    const dy = e.clientY - dragStartRef.current.clientY;
    if (Math.hypot(dx, dy) > 4) dragMovedRef.current = true;
    const rect = containerRef.current.getBoundingClientRect();
    const scaleX = W / Math.max(rect.width, 1);
    const scaleY = H / Math.max(rect.height, 1);
    setPan({
      x: dragStartRef.current.panX + dx * scaleX,
      y: dragStartRef.current.panY + dy * scaleY,
    });
  }

  function stopDrag() {
    setDragging(false);
    dragStartRef.current = null;
  }

  function resetView() {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }

  const selTopic = sel ? data.topics.find((t) => t.id === (sel.kind === "topic" ? sel.id : sel.topicId)) ?? null : null;
  const selMsgs = useMemo(() => {
    if (!selTopic) return [];
    const msgs = topicStats.get(selTopic.id)?.msgs ?? [];
    if (sel?.kind === "keyword") {
      const ids = new Set(data.links.filter((l) => l.topic_id === selTopic.id && l.matched_keywords.includes(sel.keyword)).map((l) => l.message_id));
      return msgs.filter((m) => ids.has(m.id));
    }
    return msgs;
  }, [selTopic, sel, topicStats, data.links]);

  if (!data.messages.length) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-16 text-center">
        <h2 className="text-lg font-semibold">Your team&apos;s memory is empty</h2>
        <p className="max-w-md text-sm text-muted">Upload a WhatsApp chat export or import Gmail. Echo groups messages into topics with rules and draws them here.</p>
        <button className="btn-primary" onClick={goUpload}>Upload a WhatsApp chat</button>
      </div>
    );
  }

  const sourceName = (id: string) => data.sources.find((s) => s.id === id)?.name ?? "";
  const sourceKind = (id: string) => data.sources.find((s) => s.id === id)?.kind ?? "";

  return (
    <div className="flex h-full flex-col lg:flex-row">
      <section className="flex min-h-0 min-w-0 flex-1 flex-col p-5">
        {/* top toolbar: role pills + counter on left, topic search + zoom controls on right */}
        <div className="mb-3.5 flex flex-wrap items-center gap-3">
          <div className="flex rounded-lg border border-line bg-zinc-50 p-1 text-[13.5px] font-medium" role="group" aria-label="Role view">
            {(["All", "Client", "Dev", "Other"] as Role[]).map((r) => (
              <button key={r} onClick={() => setRole(r)} className={`rounded-md px-3 py-1 transition ${role === r ? "bg-white text-zinc-950 shadow-sm" : "text-slate-600 hover:text-zinc-950"}`}>{r}</button>
            ))}
          </div>
          <span className="text-sm font-medium text-slate-600">{visible.size} of {data.messages.length} messages · {shown.length} topics</span>

          <div className="ml-auto flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search topic or keyword..."
                aria-label="Search topic or keyword"
                className="input min-h-[36px] w-52 pl-9 pr-8 text-sm sm:w-60"
              />
              {search && (
                <button
                  type="button"
                  aria-label="Clear topic search"
                  onClick={() => setSearch("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-500 hover:text-zinc-900"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center rounded-lg border border-line bg-white p-0.5 shadow-xs" role="group" aria-label="Map zoom controls">
              <button
                type="button"
                aria-label="Zoom out"
                onClick={() => setZoom((z) => clampZoom(z - 0.2))}
                disabled={zoom <= MIN_ZOOM}
                className="grid h-8 w-8 place-items-center rounded-md text-slate-700 hover:bg-zinc-100 disabled:opacity-40"
              >
                <Minus className="h-4 w-4" />
              </button>
              <span className="w-12 text-center text-xs font-semibold tabular-nums text-slate-700">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                aria-label="Zoom in"
                onClick={() => setZoom((z) => clampZoom(z + 0.2))}
                disabled={zoom >= MAX_ZOOM}
                className="grid h-8 w-8 place-items-center rounded-md text-slate-700 hover:bg-zinc-100 disabled:opacity-40"
              >
                <Plus className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={resetView}
                className="ml-0.5 inline-flex h-8 items-center gap-1 rounded-md border-l border-zinc-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-zinc-100"
                title="Fit and reset view"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Fit</span>
              </button>
            </div>
          </div>
        </div>

        {/* full-bleed interactive SVG canvas */}
        <div
          ref={containerRef}
          className="card relative h-full min-h-[600px] w-full flex-1 overflow-hidden select-none"
        >
          <svg
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="xMidYMid meet"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={stopDrag}
            onPointerLeave={stopDrag}
            className={`block h-full w-full ${dragging ? "cursor-grabbing" : "cursor-grab"}`}
            role="img"
            aria-label="Topic map"
          >
            <rect width={W} height={H} fill="#ffffff" />
            <g transform={`translate(${CX + pan.x}, ${CY + pan.y}) scale(${zoom}) translate(${-CX}, ${-CY})`}>
              {/* elliptical memory rings spread across widescreen canvas */}
              {[95, 180, 275, 385, 495].map((r, i) => (
                <ellipse
                  key={r}
                  cx={CX}
                  cy={CY}
                  rx={r * 1.48}
                  ry={r * 0.84}
                  fill="none"
                  stroke="#6366f1"
                  strokeOpacity={0.14 - i * 0.02}
                  strokeWidth={1}
                />
              ))}

              {/* center hub */}
              <g>
                <circle cx={CX} cy={CY} r={58} fill="#18181b" />
                <text x={CX} y={CY - 4} textAnchor="middle" fill="#ffffff" fontSize={16} fontWeight={700} fontFamily="system-ui, sans-serif">
                  {(data.team?.name ?? "Team").slice(0, 14)}
                </text>
                <text x={CX} y={CY + 17} textAnchor="middle" fill="#cbd5e1" fontSize={13} fontWeight={500} fontFamily="system-ui, sans-serif">
                  {visible.size} msgs
                </text>
              </g>

              {/* topic clusters, spokes, and outer keyword pills */}
              {layout.map((n) => {
                const conflict = Boolean(n.t.conflict);
                const active = selTopic?.id === n.t.id;
                const matched = nodeMatchesSearch(n);
                const dimmedByHover = hover !== null && hover !== n.t.id;
                const dimmedBySearch = Boolean(needle) && !matched;
                const nodeOpacity = dimmedByHover || dimmedBySearch ? 0.25 : 1;

                return (
                  <g key={n.t.id} style={{ opacity: nodeOpacity, transition: "opacity 160ms ease" }}>
                    <line
                      x1={CX}
                      y1={CY}
                      x2={n.x}
                      y2={n.y}
                      stroke={hover === n.t.id || (needle && matched) ? "#6366f1" : "#cbd5e1"}
                      strokeWidth={hover === n.t.id ? 2 : 1.35}
                    />
                    {n.leaves.map((l) => (
                      <line key={`edge-${l.k}`} x1={n.x} y1={n.y} x2={l.x} y2={l.y} stroke="#e2e8f0" strokeWidth={1.15} />
                    ))}

                    {n.leaves.map((l) => {
                      const on = sel?.kind === "keyword" && sel.topicId === n.t.id && sel.keyword === l.k;
                      const kwMatched = Boolean(needle) && l.k.toLowerCase().includes(needle);
                      return (
                        <g
                          key={l.k}
                          className="cursor-pointer"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!dragMovedRef.current) setSel({ kind: "keyword", topicId: n.t.id, keyword: l.k });
                          }}
                        >
                          <circle cx={l.x} cy={l.y} r={5.5 + Math.min(l.c, 8)} fill={on || kwMatched ? "#4f46e5" : "#cbd5e1"} />
                          <rect
                            x={l.pillX}
                            y={l.pillY}
                            width={l.pillW}
                            height={l.pillH}
                            rx={6}
                            fill="rgba(255, 255, 255, 0.92)"
                            stroke={on || kwMatched ? "#818cf8" : "#e2e8f0"}
                            strokeWidth={on || kwMatched ? 1.5 : 1}
                          />
                          <text
                            x={l.textX}
                            y={l.textY}
                            textAnchor={l.anchor}
                            fill={on || kwMatched ? "#3730a3" : "#334155"}
                            fontSize={13}
                            fontWeight={on || kwMatched ? 600 : 500}
                            fontFamily="system-ui, sans-serif"
                          >
                            {l.text}
                          </text>
                        </g>
                      );
                    })}

                    <g
                      className="cursor-pointer outline-none [&:focus-visible>circle]:stroke-[4px]"
                      tabIndex={0}
                      role="button"
                      aria-label={`${n.t.name}, ${n.count} messages`}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!dragMovedRef.current) setSel({ kind: "topic", id: n.t.id });
                      }}
                      onKeyDown={(e) => { if (e.key === "Enter") setSel({ kind: "topic", id: n.t.id }); }}
                      onMouseEnter={() => setHover(n.t.id)}
                      onMouseLeave={() => setHover(null)}
                    >
                      <circle
                        cx={n.x}
                        cy={n.y}
                        r={n.r + (active || hover === n.t.id ? 4 : 0)}
                        fill={conflict ? "#fff1f2" : active ? "#e0e7ff" : "#eef2ff"}
                        stroke={conflict ? "#e11d48" : needle && matched ? "#4338ca" : "#6366f1"}
                        strokeWidth={active || (needle && matched) ? 3 : 2}
                      />
                      <text
                        x={n.x}
                        y={n.y + 5}
                        textAnchor="middle"
                        fill={conflict ? "#9f1239" : "#312e81"}
                        fontSize={14}
                        fontWeight={700}
                        fontFamily="system-ui, sans-serif"
                      >
                        {n.count}
                      </text>
                      <rect
                        x={n.label.pillX}
                        y={n.label.pillY}
                        width={n.label.pillW}
                        height={n.label.pillH}
                        rx={6}
                        fill="rgba(255, 255, 255, 0.92)"
                        stroke={conflict ? "#fecdd3" : active || hover === n.t.id ? "#c7d2fe" : "#e2e8f0"}
                        strokeWidth={1}
                      />
                      <text
                        x={n.label.x}
                        y={n.label.y}
                        textAnchor={n.label.anchor}
                        fill={conflict ? "#be123c" : "#0f172a"}
                        fontSize={14.5}
                        fontWeight={600}
                        fontFamily="system-ui, sans-serif"
                      >
                        {n.lines.map((line, idx) => (
                          <tspan key={idx} x={n.label.x} dy={idx === 0 ? 0 : n.label.lineHeight}>{line}</tspan>
                        ))}
                      </text>
                      {n.decisions > 0 && (
                        <g>
                          <circle cx={n.x + n.r * 0.75} cy={n.y + n.r * 0.75} r={11} fill="#059669" stroke="#fff" strokeWidth={2} />
                          <text x={n.x + n.r * 0.75} y={n.y + n.r * 0.75 + 4} textAnchor="middle" fill="#ffffff" fontSize={12} fontWeight={700} fontFamily="system-ui, sans-serif">{n.decisions}</text>
                        </g>
                      )}
                    </g>
                  </g>
                );
              })}
            </g>
          </svg>

          {/* hover summary: overlaid on the map so it never changes the map's size */}
          {hover && (() => { const t = data.topics.find((x) => x.id === hover); return t ? (
            <p className="pointer-events-none absolute inset-x-4 top-4 line-clamp-2 rounded-lg border border-line bg-white/95 px-4 py-2.5 text-sm text-slate-600 shadow-sm"><b className="text-text">{t.name}:</b> {t.summary ?? "Click to open and generate a summary."}</p>
          ) : null; })()}
        </div>

        {/* full-width readable HTML legend & timestamp bar */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 px-1 text-[13px] font-medium text-slate-700">
          <div className="flex flex-wrap items-center gap-5">
            <span className="inline-flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full border-2 border-indigo-500 bg-indigo-50" />
              <span>Topic (size = messages)</span>
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full border-2 border-rose-600 bg-rose-50" />
              <span>Possible conflict</span>
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" />
              <span>Decisions found</span>
            </span>
          </div>
          <div className="text-slate-600">
            As of {fmtTime(new Date(cut).toISOString())} · <span className="font-semibold text-zinc-900">{role} view</span>
          </div>
        </div>

        {/* timeline slider */}
        {tMax > tMin && (
          <div className="mt-2.5 flex items-center gap-3.5">
            <button className="btn-ghost btn-sm w-24" onClick={() => { if (!playing && cut >= tMax) setCutoff(tMin); setPlaying(!playing); }}>
              {playing ? "Pause" : "Replay"}
            </button>
            <span className="w-16 text-[13px] font-medium text-slate-600">{fmtDay(new Date(tMin).toISOString())}</span>
            <input type="range" aria-label="Timeline" className="flex-1 accent-[#4f46e5]" min={tMin} max={tMax} step={60_000} value={cut}
              onChange={(e) => { setPlaying(false); setCutoff(Number(e.target.value)); }} />
            <span className="w-16 text-right text-[13px] font-medium text-slate-600">{fmtDay(new Date(tMax).toISOString())}</span>
          </div>
        )}
      </section>

      {/* drawer */}
      {selTopic && (
        <TopicPanel key={selTopic.id} topic={selTopic} teamId={teamId} msgs={selMsgs} keyword={sel?.kind === "keyword" ? sel.keyword : null}
          sourceName={sourceName} sourceKind={sourceKind} refresh={refresh} close={() => setSel(null)} clearKeyword={() => setSel({ kind: "topic", id: selTopic.id })} />
      )}
    </div>
  );
}

function TopicPanel({ topic, teamId, msgs, keyword, sourceName, sourceKind, refresh, close, clearKeyword }: {
  topic: Topic; teamId: string; msgs: Message[]; keyword: string | null; sourceName: (id: string) => string; sourceKind: (id: string) => string;
  refresh: () => Promise<void>; close: () => void; clearKeyword: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [kw, setKw] = useState(topic.keywords.join(", "));
  const [editing, setEditing] = useState(false);

  async function summarize() {
    setBusy(true); setErr("");
    try { await api("/api/topics/summarize", { teamId, topicId: topic.id }); await refresh(); }
    catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  async function saveKeywords() {
    setBusy(true); setErr("");
    const keywords = kw.split(",").map((k) => k.trim().toLowerCase()).filter(Boolean);
    const sb = supabaseBrowser();
    const { error } = await sb.from("topics").update({ keywords }).eq("id", topic.id);
    if (error) setErr(error.message);
    else { await api("/api/topics/rebuild", { teamId }); await refresh(); setEditing(false); }
    setBusy(false);
  }

  return (
    <aside className="w-full shrink-0 border-t border-line bg-panel lg:h-full lg:w-[420px] lg:overflow-y-auto lg:border-l lg:border-t-0 border-zinc-200">
      <div className="flex items-start justify-between border-b border-line p-5">
        <div>
          <h2 className="text-lg font-semibold text-zinc-950">{topic.name}</h2>
          <p className="mt-0.5 text-xs text-slate-600">{topic.message_count} messages · {fmtDay(topic.first_seen)} to {fmtDay(topic.last_seen)}</p>
        </div>
        <button className="rounded-lg p-1.5 text-slate-600 hover:bg-zinc-100 hover:text-text" aria-label="Close panel" onClick={close}><X className="h-4 w-4" /></button>
      </div>

      {topic.conflict && (
        <div className="m-5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm">
          <div className="mb-1.5 font-semibold text-rose-700">Possible conflict: {topic.conflict.slot}</div>
          {topic.conflict.values.map((v) => (
            <div key={v.message_id} className="text-text">
              <b>{v.value}</b> <span className="text-slate-600">by {v.sender}, {fmtTime(v.sent_at)}</span>
            </div>
          ))}
        </div>
      )}

      <div className="space-y-2.5 p-5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-700">Summary</h3>
          <button className="text-sm font-medium text-indigo-700 hover:underline disabled:opacity-50" disabled={busy} onClick={summarize}>
            {busy ? "Working…" : topic.summary ? "Refresh" : "Summarise"}
          </button>
        </div>
        <p className="whitespace-pre-wrap text-[15px] leading-relaxed">{topic.summary ?? "No summary yet."}</p>
        {topic.summary_updated_at && <p className="text-xs text-slate-600">Updated {fmtTime(topic.summary_updated_at)}</p>}
        {err && <p className="text-sm text-rose-700">{err}</p>}
      </div>

      <div className="space-y-2.5 border-t border-line p-5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-700">Keyword rules</h3>
          <button className="text-sm font-medium text-indigo-700 hover:underline" onClick={() => setEditing(!editing)}>{editing ? "Cancel" : "Edit"}</button>
        </div>
        {editing ? (
          <div className="space-y-2">
            <label className="label" htmlFor="kw">Comma separated. Messages containing any of these join this topic.</label>
            <textarea id="kw" className="input h-auto min-h-20 py-2" value={kw} onChange={(e) => setKw(e.target.value)} />
            <button className="btn-primary btn-sm" disabled={busy} onClick={saveKeywords}>Save and re-tag messages</button>
          </div>
        ) : (
          <div className="flex flex-wrap gap-1">{topic.keywords.map((k) => <span key={k} className={`chip ${k === keyword ? "border-indigo-300 bg-indigo-50 text-indigo-800" : ""}`}>{k}</span>)}</div>
        )}
      </div>

      <div className="border-t border-line p-4">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-zinc-700">
            Source messages {keyword && <>matching &ldquo;{keyword}&rdquo;</>} ({msgs.length})
          </h3>
          {keyword && <button className="text-xs font-medium text-indigo-700" onClick={clearKeyword}>Show all</button>}
        </div>
        <MessageList msgs={[...msgs].reverse()} sourceName={sourceName} sourceKind={sourceKind} highlight={keyword ? [keyword] : topic.keywords} refresh={refresh} />
      </div>
    </aside>
  );
}
