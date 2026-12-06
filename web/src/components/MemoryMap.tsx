"use client";
import { Minus, Pause, Play, Plus, RotateCcw, Search, SkipBack, SkipForward, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { TeamData } from "./TeamApp";
import type { Message, Topic } from "@/lib/types";
import { api, fmtDay, fmtTime } from "@/lib/client";
import { supabaseBrowser } from "@/lib/supabase";
import MessageList from "./MessageList";
import SourceBadge from "./SourceBadge";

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
  const [zoom, setZoom] = useState(0.86);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const didInitialFitRef = useRef(false);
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
  const sortedMsgs = useMemo(
    () =>
      data.messages
        .filter((m) => (role === "All" || m.sender_tag === role) && Boolean(m.sent_at))
        .map((m) => ({ m, ts: new Date(m.sent_at!).getTime() }))
        .filter((x) => Number.isFinite(x.ts))
        .sort((a, b) => a.ts - b.ts),
    [data.messages, role],
  );
  const tMin = sortedMsgs[0]?.ts ?? 0;
  const tMax = sortedMsgs[sortedMsgs.length - 1]?.ts ?? 0;
  const [cutoff, setCutoff] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<1 | 2 | 4>(1);
  const [pinnedEventMsg, setPinnedEventMsg] = useState<Message | null>(null);
  const [hoverMilestoneId, setHoverMilestoneId] = useState<string | null>(null);
  const [activePulses, setActivePulses] = useState<Record<string, { kind: "message" | "decision" | "conflict"; key: number }>>({});
  const prevTopicCountsRef = useRef<Record<string, number>>({});
  const prevCutRef = useRef<number>(tMax);
  const pulseCounterRef = useRef(0);

  const cut = cutoff ?? tMax;

  useEffect(() => {
    if (!playing) return;
    if (tMax <= tMin) {
      setPlaying(false);
      return;
    }
    const baseStep = Math.max((tMax - tMin) / 72, 60_000);
    const id = setInterval(() => {
      setCutoff((c) => {
        const next = (c ?? tMin) + baseStep * speed;
        if (next >= tMax) {
          setPlaying(false);
          return tMax;
        }
        return next;
      });
    }, 110);
    return () => clearInterval(id);
  }, [playing, tMin, tMax, speed]);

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

  // Detect newly incremented topics as replay advances to emit pulse rings & spoke signals
  useEffect(() => {
    const currentCounts: Record<string, number> = {};
    for (const { t, st } of shown) {
      currentCounts[t.id] = st!.msgs.length;
    }

    if (cut > prevCutRef.current) {
      const nextPulses: Record<string, { kind: "message" | "decision" | "conflict"; key: number }> = {};
      for (const { t, st } of shown) {
        const prevCount = prevTopicCountsRef.current[t.id] ?? 0;
        const currCount = st!.msgs.length;
        if (currCount > prevCount) {
          pulseCounterRef.current += 1;
          const addedMsgs = st!.msgs.slice(prevCount);
          const hasDecision = addedMsgs.some((m) => m.is_decision);
          const kind: "message" | "decision" | "conflict" = t.conflict ? "conflict" : hasDecision ? "decision" : "message";
          nextPulses[t.id] = { kind, key: pulseCounterRef.current };
        }
      }
      if (Object.keys(nextPulses).length > 0) {
        setActivePulses((prev) => ({ ...prev, ...nextPulses }));
        const keys = new Set(Object.values(nextPulses).map((p) => p.key));
        setTimeout(() => {
          setActivePulses((prev) => {
            const copy = { ...prev };
            for (const [tid, val] of Object.entries(copy)) {
              if (keys.has(val.key)) delete copy[tid];
            }
            return copy;
          });
        }, 700);
      }
    }

    prevTopicCountsRef.current = currentCounts;
    prevCutRef.current = cut;
  }, [shown, cut]);

  // Activity sparkline histogram & milestone pins (decisions + conflicts)
  const histogram = useMemo(() => {
    const buckets = 36;
    if (tMax <= tMin) return Array.from({ length: buckets }, () => ({ count: 0, ratio: 0.15, endTs: tMax }));
    const counts = new Array<number>(buckets).fill(0);
    const span = tMax - tMin;
    for (const { ts } of sortedMsgs) {
      const idx = Math.min(buckets - 1, Math.max(0, Math.floor(((ts - tMin) / span) * buckets)));
      counts[idx] += 1;
    }
    const maxC = Math.max(1, ...counts);
    return counts.map((count, i) => ({
      count,
      ratio: count === 0 ? 0.12 : 0.2 + (count / maxC) * 0.8,
      endTs: tMin + ((i + 1) / buckets) * span,
    }));
  }, [sortedMsgs, tMin, tMax]);

  const milestones = useMemo(() => {
    if (tMax <= tMin) return [];
    const span = tMax - tMin;
    const out: { id: string; kind: "decision" | "conflict"; ts: number; pct: number; label: string; msg?: Message }[] = [];
    const decisionMsgs = sortedMsgs.filter(({ m }) => m.is_decision).slice(0, 14);
    for (const { m, ts } of decisionMsgs) {
      out.push({
        id: `dec-${m.id}`,
        kind: "decision",
        ts,
        pct: Math.min(99, Math.max(1, ((ts - tMin) / span) * 100)),
        label: `${m.sender}: ${m.body.slice(0, 64)}`,
        msg: m,
      });
    }
    for (const t of data.topics) {
      if (!t.conflict) continue;
      const latestConflictVal = t.conflict.values[t.conflict.values.length - 1];
      const ts = latestConflictVal?.sent_at
        ? new Date(latestConflictVal.sent_at).getTime()
        : t.last_seen
          ? new Date(t.last_seen).getTime()
          : tMax;
      if (!Number.isFinite(ts)) continue;
      out.push({
        id: `conf-${t.id}`,
        kind: "conflict",
        ts,
        pct: Math.min(99, Math.max(1, ((ts - tMin) / span) * 100)),
        label: `Conflict in ${t.name} (${t.conflict.slot})`,
      });
    }
    return out;
  }, [sortedMsgs, data.topics, tMin, tMax]);

  const visibleDecisions = useMemo(() => {
    let n = 0;
    for (const m of visible.values()) {
      if (m.is_decision) n += 1;
    }
    return n;
  }, [visible]);

  const liveEvent = useMemo(() => {
    const activeMsg =
      pinnedEventMsg ??
      ((playing || cut < tMax)
        ? [...sortedMsgs].reverse().find(({ ts }) => ts <= cut)?.m ?? null
        : null);
    if (!activeMsg) return null;
    const link = data.links.find((l) => l.message_id === activeMsg.id);
    const topicName = link ? data.topics.find((t) => t.id === link.topic_id)?.name ?? null : null;
    return { msg: activeMsg, topicName };
  }, [pinnedEventMsg, playing, cut, tMax, sortedMsgs, data.links, data.topics]);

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

  const fitMetrics = useMemo(() => {
    if (!layout.length) return { zoom: 0.86, pan: { x: 0, y: 0 } };
    let minX = CX - 65;
    let maxX = CX + 65;
    let minY = CY - 65;
    let maxY = CY + 65;
    for (const n of layout) {
      minX = Math.min(minX, n.x - n.r - 12, n.label.pillX);
      maxX = Math.max(maxX, n.x + n.r + 12, n.label.pillX + n.label.pillW);
      minY = Math.min(minY, n.y - n.r - 12, n.label.pillY);
      maxY = Math.max(maxY, n.y + n.r + 12, n.label.pillY + n.label.pillH);
      for (const l of n.leaves) {
        minX = Math.min(minX, l.x - 16, l.pillX);
        maxX = Math.max(maxX, l.x + 16, l.pillX + l.pillW);
        minY = Math.min(minY, l.y - 16, l.pillY);
        maxY = Math.max(maxY, l.y + 16, l.pillY + l.pillH);
      }
    }
    const contentW = Math.max(maxX - minX, 1);
    const contentH = Math.max(maxY - minY, 1);
    const fitZ = clampZoom(Math.min(0.9, Math.min((W * 0.86) / contentW, (H * 0.84) / contentH)));
    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;
    return {
      zoom: fitZ,
      pan: { x: -fitZ * (midX - CX), y: -fitZ * (midY - CY) },
    };
  }, [layout]);

  useEffect(() => {
    if (!didInitialFitRef.current && layout.length > 0) {
      didInitialFitRef.current = true;
      setZoom(fitMetrics.zoom);
      setPan(fitMetrics.pan);
    }
  }, [layout.length, fitMetrics]);

  function resetView() {
    setZoom(fitMetrics.zoom);
    setPan(fitMetrics.pan);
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
        <p className="max-w-md text-sm text-muted">Upload a WhatsApp chat export or import Gmail. DejaVu groups messages into topics with rules and draws them here.</p>
        <button className="btn-primary" onClick={goUpload}>Upload a WhatsApp chat</button>
      </div>
    );
  }

  const sourceName = (id: string) => data.sources.find((s) => s.id === id)?.name ?? "";
  const sourceKind = (id: string) => data.sources.find((s) => s.id === id)?.kind ?? "";

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#FAFAFA] lg:flex-row">
      <section className="flex min-h-0 min-w-0 flex-1 flex-col gap-3.5 overflow-hidden bg-[#FAFAFA] px-5 pt-4 pb-5">
        {/* top toolbar: role pills + counter on left, topic search + zoom controls on right */}
        <div className="flex shrink-0 flex-wrap items-center gap-3">
          <div className="flex rounded-xl border border-[#E5E5EA] bg-white p-1 text-[13.5px] font-medium" role="group" aria-label="Role view">
            {(["All", "Client", "Dev", "Other"] as Role[]).map((r) => (
              <button key={r} onClick={() => setRole(r)} className={`rounded-lg px-3 py-1 transition ${role === r ? "bg-[#111111] text-white shadow-xs" : "text-[#52525B] hover:text-[#111111]"}`}>{r}</button>
            ))}
          </div>
          <span className="text-[13.5px] font-medium tabular-nums text-[#52525B]">{visible.size} of {data.messages.length} messages · {shown.length} topics</span>

          <div className="ml-auto flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#52525B]" aria-hidden />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search topic or keyword..."
                aria-label="Search topic or keyword"
                className="input min-h-[38px] w-52 pl-9 pr-8 text-[13.5px] sm:w-64"
              />
              {search && (
                <button
                  type="button"
                  aria-label="Clear topic search"
                  onClick={() => setSearch("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#52525B] hover:text-[#111111]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center rounded-xl border border-[#E5E5EA] bg-white p-0.5 shadow-xs" role="group" aria-label="Map zoom controls">
              <button
                type="button"
                aria-label="Zoom out"
                onClick={() => setZoom((z) => clampZoom(z - 0.2))}
                disabled={zoom <= MIN_ZOOM}
                className="grid h-8 w-8 place-items-center rounded-lg text-[#52525B] hover:bg-zinc-100 hover:text-[#111111] disabled:opacity-40"
              >
                <Minus className="h-4 w-4" />
              </button>
              <span className="w-12 text-center text-[13px] font-semibold tabular-nums text-[#111111]">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                aria-label="Zoom in"
                onClick={() => setZoom((z) => clampZoom(z + 0.2))}
                disabled={zoom >= MAX_ZOOM}
                className="grid h-8 w-8 place-items-center rounded-lg text-[#52525B] hover:bg-zinc-100 hover:text-[#111111] disabled:opacity-40"
              >
                <Plus className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={resetView}
                className="ml-0.5 inline-flex h-8 items-center gap-1 rounded-lg border-l border-[#E5E5EA] px-2.5 text-[13px] font-medium text-[#52525B] hover:bg-zinc-100 hover:text-[#111111]"
                title="Fit and reset view"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Fit</span>
              </button>
            </div>
          </div>
        </div>

        {/* full-bleed interactive SVG canvas with dot-grid */}
        <div
          ref={containerRef}
          style={{
            backgroundImage: "radial-gradient(#e2e8f0 1px, transparent 1px)",
            backgroundSize: "24px 24px",
          }}
          className="relative min-h-0 flex-1 overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm select-none"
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
            <rect width={W} height={H} fill="transparent" />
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

              {/* 1. Render all spoke lines, leaf edges, and animated signal dots BEFORE center hub */}
              {layout.map((n) => {
                const matched = nodeMatchesSearch(n);
                const dimmedByHover = hover !== null && hover !== n.t.id;
                const dimmedBySearch = Boolean(needle) && !matched;
                const nodeOpacity = dimmedByHover || dimmedBySearch ? 0.25 : 1;
                const pulse = activePulses[n.t.id];
                const pulseColor =
                  pulse?.kind === "conflict" ? "#e11d48" : pulse?.kind === "decision" ? "#059669" : "#4f46e5";

                return (
                  <g key={`edges-${n.t.id}`} style={{ opacity: nodeOpacity, transition: "opacity 180ms ease" }}>
                    <line
                      x1={CX}
                      y1={CY}
                      x2={n.x}
                      y2={n.y}
                      stroke={pulse ? pulseColor : hover === n.t.id || (needle && matched) ? "#6366f1" : "#cbd5e1"}
                      strokeWidth={pulse ? 2.6 : hover === n.t.id ? 2 : 1.35}
                      style={{ transition: "stroke 200ms ease, stroke-width 200ms ease" }}
                    />
                    {pulse && (
                      <circle key={`sig-${n.t.id}-${pulse.key}`} r={5} fill={pulseColor} opacity={0.95}>
                        <animateMotion
                          path={`M ${CX} ${CY} L ${n.x} ${n.y}`}
                          dur="0.45s"
                          fill="freeze"
                          calcMode="spline"
                          keySplines="0.2 0.8 0.2 1"
                          keyTimes="0;1"
                        />
                      </circle>
                    )}
                    {n.leaves.map((l) => (
                      <line key={`edge-${l.k}`} x1={n.x} y1={n.y} x2={l.x} y2={l.y} stroke="#e2e8f0" strokeWidth={1.15} />
                    ))}
                  </g>
                );
              })}

              {/* 2. Center hub sits cleanly ON TOP of all spoke lines */}
              <g>
                <circle cx={CX} cy={CY} r={58} fill="#18181b" />
                <text x={CX} y={CY - 4} textAnchor="middle" fill="#ffffff" fontSize={16} fontWeight={700} fontFamily="system-ui, sans-serif">
                  {(data.team?.name ?? "Team").slice(0, 14)}
                </text>
                <text x={CX} y={CY + 17} textAnchor="middle" fill="#cbd5e1" fontSize={13} fontWeight={500} fontFamily="system-ui, sans-serif">
                  {visible.size} msgs
                </text>
              </g>

              {/* 3. Topic nodes, expanding pulse rings, and outer keyword pills */}
              {layout.map((n) => {
                const conflict = Boolean(n.t.conflict);
                const active = selTopic?.id === n.t.id;
                const matched = nodeMatchesSearch(n);
                const dimmedByHover = hover !== null && hover !== n.t.id;
                const dimmedBySearch = Boolean(needle) && !matched;
                const nodeOpacity = dimmedByHover || dimmedBySearch ? 0.25 : 1;
                const pulse = activePulses[n.t.id];
                const pulseColor =
                  pulse?.kind === "conflict" ? "#e11d48" : pulse?.kind === "decision" ? "#059669" : "#4f46e5";

                return (
                  <g key={n.t.id} style={{ opacity: nodeOpacity, transition: "opacity 220ms ease" }}>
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
                            fill={on || kwMatched ? "#3730a3" : "#3f3f46"}
                            fontSize={13.5}
                            fontWeight={on || kwMatched ? 600 : 500}
                            fontFamily="var(--font-sans)"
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
                      style={{
                        transformBox: "fill-box",
                        transformOrigin: "center",
                        transform: hover === n.t.id || active ? "scale(1.04)" : "scale(1)",
                        transition: "transform 180ms ease",
                      }}
                    >
                      {pulse && (
                        <circle
                          key={`ring-${n.t.id}-${pulse.key}`}
                          cx={n.x}
                          cy={n.y}
                          r={n.r}
                          fill="none"
                          stroke={pulseColor}
                          strokeWidth={3}
                        >
                          <animate attributeName="r" from={String(n.r)} to={String(n.r + 24)} dur="0.65s" fill="freeze" />
                          <animate attributeName="stroke-opacity" from="0.9" to="0" dur="0.65s" fill="freeze" />
                        </circle>
                      )}
                      <circle
                        cx={n.x}
                        cy={n.y}
                        r={n.r + (active || hover === n.t.id ? 4 : 0)}
                        fill={conflict ? "#fff1f2" : active ? "#e0e7ff" : "#eef2ff"}
                        stroke={conflict ? "#e11d48" : needle && matched ? "#4338ca" : pulse ? pulseColor : "#6366f1"}
                        strokeWidth={active || (needle && matched) || pulse ? 3 : 2}
                        style={{ transition: "r 300ms ease-out, fill 200ms ease, stroke 200ms ease" }}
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
                        fill={conflict ? "#be123c" : "#111111"}
                        fontSize={15}
                        fontWeight={600}
                        fontFamily="var(--font-sans)"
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

          {/* Live On-Canvas Event Ticker HUD during Replay / Milestone inspection */}
          {liveEvent && (
            <div className="pointer-events-auto absolute bottom-12 right-4 z-10 w-[380px] max-w-[calc(100%-2rem)] rounded-xl border border-zinc-200/90 bg-white/95 p-3.5 shadow-lg backdrop-blur-xs transition-opacity duration-200">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <SourceBadge kind={sourceKind(liveEvent.msg.source_id)} size="sm" />
                  <span className="text-xs font-semibold text-zinc-900">{liveEvent.msg.sender}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  {liveEvent.msg.is_decision && (
                    <span className="chip border-emerald-200 bg-emerald-50 text-emerald-800">Decision</span>
                  )}
                  <button
                    type="button"
                    aria-label="Close event preview"
                    onClick={() => setPinnedEventMsg(null)}
                    className="rounded p-0.5 text-slate-500 hover:bg-zinc-100 hover:text-zinc-900"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <p className="line-clamp-2 text-[13.5px] leading-snug text-slate-700">{liveEvent.msg.body}</p>
              <div className="mt-1.5 flex items-center justify-between text-xs text-slate-500">
                <span>{liveEvent.topicName ? `Topic: ${liveEvent.topicName}` : "Team Memory"}</span>
                <span>{fmtTime(liveEvent.msg.sent_at)}</span>
              </div>
            </div>
          )}

          {/* Compact translucent legend & timestamp overlays inside bottom corners of canvas */}
          <div className="pointer-events-none absolute bottom-3 left-4 z-10 flex flex-wrap items-center gap-3.5 rounded-full border border-[#E5E5EA] bg-white/90 px-3.5 py-1 text-[12.5px] font-medium text-[#52525B] backdrop-blur-sm">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full border-2 border-indigo-500 bg-indigo-50" />
              <span>Topic</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full border-2 border-rose-600 bg-rose-50" />
              <span>Possible conflict</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-600" />
              <span>Decisions found</span>
            </span>
          </div>

          <div className="pointer-events-none absolute bottom-3 right-4 z-10 rounded-full border border-[#E5E5EA] bg-white/90 px-3.5 py-1 text-[12.5px] font-medium text-[#52525B] backdrop-blur-sm">
            As of {fmtTime(new Date(cut).toISOString())} · <span className="font-semibold text-[#111111]">{role} view</span>
          </div>
        </div>

        {/* Sleek Floating Replay Dock */}
        {tMax > tMin && (() => {
          const pct = Math.min(100, Math.max(0, ((cut - tMin) / Math.max(tMax - tMin, 1)) * 100));
          const stepDelta = Math.max((tMax - tMin) / 20, 60_000);
          return (
            <div className="flex shrink-0 flex-wrap items-center gap-5 rounded-2xl border border-[#E5E5EA] bg-white px-5 py-3 shadow-[0_4px_20px_rgba(15,23,42,0.06)]">
              {/* Left Playback Controls + Speed Pill */}
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Step back"
                  onClick={() => {
                    setPlaying(false);
                    setPinnedEventMsg(null);
                    setCutoff(Math.max(tMin, cut - stepDelta));
                  }}
                  className="grid h-8 w-8 place-items-center rounded-xl text-[#52525B] transition hover:bg-zinc-100 hover:text-[#111111]"
                >
                  <SkipBack className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPinnedEventMsg(null);
                    if (!playing && cut >= tMax) setCutoff(tMin);
                    setPlaying(!playing);
                  }}
                  className="inline-flex min-w-[98px] items-center justify-center gap-1.5 rounded-xl bg-[#111111] px-4 py-2 text-[13.5px] font-medium text-white shadow-xs transition hover:bg-neutral-800"
                >
                  {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  <span>{playing ? "Pause" : "Replay"}</span>
                </button>
                <button
                  type="button"
                  aria-label="Step forward"
                  onClick={() => {
                    setPlaying(false);
                    setPinnedEventMsg(null);
                    setCutoff(Math.min(tMax, cut + stepDelta));
                  }}
                  className="grid h-8 w-8 place-items-center rounded-xl text-[#52525B] transition hover:bg-zinc-100 hover:text-[#111111]"
                >
                  <SkipForward className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setSpeed((s) => (s === 1 ? 2 : s === 2 ? 4 : 1))}
                  className="ml-1 h-8 rounded-xl border border-[#E5E5EA] bg-[#FAFAFA] px-2.5 text-[13.5px] font-semibold tabular-nums text-[#111111] transition hover:bg-zinc-100"
                  title="Cycle playback speed"
                >
                  {speed}x
                </button>
              </div>

              {/* Center Visual Activity Track (Sparkline Histogram + Milestone Pins + Custom Thumb) */}
              <div className="relative flex min-w-[220px] flex-1 flex-col py-1.5">
                {(playing || cut < tMax) && (
                  <div
                    style={{ left: `${pct}%`, transform: "translateX(-50%)" }}
                    className="pointer-events-none absolute -top-2 z-20 whitespace-nowrap rounded-lg bg-[#111111] px-2.5 py-0.5 text-[12px] font-medium tabular-nums text-white shadow-sm"
                  >
                    {fmtTime(new Date(cut).toISOString())}
                  </div>
                )}

                <div className="relative h-8 w-full">
                  {/* Histogram Bars */}
                  <div className="pointer-events-none absolute inset-x-0 bottom-2 flex h-6 items-end gap-[2px] px-0.5">
                    {histogram.map((b, idx) => (
                      <div
                        key={idx}
                        style={{ height: `${Math.round(b.ratio * 100)}%` }}
                        className={`flex-1 rounded-t-[2px] transition-colors ${
                          b.endTs <= cut ? "bg-indigo-400/50" : "bg-slate-200/80"
                        }`}
                      />
                    ))}
                  </div>

                  {/* Subtle Track & Custom Scrubber Thumb */}
                  <div className="pointer-events-none absolute inset-x-0 bottom-1.5 h-1 rounded-full bg-slate-200/90">
                    <div
                      style={{ width: `${pct}%` }}
                      className="h-full rounded-full bg-[#111111]/80 transition-[width] duration-75"
                    />
                  </div>
                  <div
                    style={{ left: `${pct}%`, transform: "translate(-50%, 50%)" }}
                    className="pointer-events-none absolute bottom-2 z-20 h-3.5 w-3.5 rounded-full border-2 border-white bg-[#111111] shadow-[0_1px_4px_rgba(15,23,42,0.35)]"
                  />

                  {/* Invisible Accessible Range Input */}
                  <input
                    type="range"
                    aria-label="Timeline"
                    className="relative z-10 h-8 w-full cursor-pointer opacity-0"
                    min={tMin}
                    max={tMax}
                    step={60_000}
                    value={cut}
                    onChange={(e) => {
                      setPlaying(false);
                      setPinnedEventMsg(null);
                      setCutoff(Number(e.target.value));
                    }}
                  />

                  {/* Clickable Milestone Pins (Decisions = emerald, Conflicts = rose) */}
                  {milestones.map((ms) => (
                    <div
                      key={ms.id}
                      style={{ left: `${ms.pct}%`, transform: "translateX(-50%)" }}
                      className="absolute bottom-0.5 z-20"
                    >
                      <button
                        type="button"
                        aria-label={ms.label}
                        onMouseEnter={() => setHoverMilestoneId(ms.id)}
                        onMouseLeave={() => setHoverMilestoneId(null)}
                        onClick={() => {
                          setPlaying(false);
                          setCutoff(ms.ts);
                          if (ms.msg) setPinnedEventMsg(ms.msg);
                        }}
                        className={`h-2.5 w-2.5 rounded-full ring-2 ring-white transition-transform hover:scale-125 ${
                          ms.kind === "conflict" ? "bg-rose-500" : "bg-emerald-500"
                        }`}
                      />
                      {hoverMilestoneId === ms.id && (
                        <div className="pointer-events-none absolute bottom-5 left-1/2 z-30 w-60 -translate-x-1/2 rounded-xl border border-[#E5E5EA] bg-white px-3 py-2 text-[12.5px] text-[#52525B] shadow-lg">
                          <div className="font-semibold text-[#111111]">{fmtTime(new Date(ms.ts).toISOString())}</div>
                          <div className="mt-0.5 line-clamp-2">{ms.label}</div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                <div className="mt-0.5 flex justify-between text-[12.5px] font-medium tabular-nums text-[#52525B]">
                  <span>{fmtDay(new Date(tMin).toISOString())}</span>
                  <span>{fmtDay(new Date(tMax).toISOString())}</span>
                </div>
              </div>

              {/* Right Cumulative Live Counters */}
              <div className="flex shrink-0 items-center divide-x divide-[#E5E5EA]">
                <div className="pr-3.5">
                  <div className="text-[11.5px] font-medium uppercase tracking-wide text-[#52525B]">Messages</div>
                  <div className="text-[15px] font-semibold tabular-nums text-[#111111]">{visible.size}</div>
                </div>
                <div className="px-3.5">
                  <div className="text-[11.5px] font-medium uppercase tracking-wide text-[#52525B]">Topics</div>
                  <div className="text-[15px] font-semibold tabular-nums text-[#111111]">{shown.length}</div>
                </div>
                <div className="pl-3.5">
                  <div className="text-[11.5px] font-medium uppercase tracking-wide text-[#52525B]">Decisions</div>
                  <div className="text-[15px] font-semibold tabular-nums text-[#111111]">{visibleDecisions}</div>
                </div>
              </div>
            </div>
          );
        })()}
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
