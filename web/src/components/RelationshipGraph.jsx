import { useMemo, useState } from "react";
import { ArrowRight, GitBranch } from "lucide-react";
import SourceBadge from "./SourceBadge";

const EDGE_COLORS = {
  contradicts: { stroke: "#e11d48", badge: "border-rose-200 bg-rose-50 text-rose-800" },
  supersedes: { stroke: "#d97706", badge: "border-amber-200 bg-amber-50 text-amber-900" },
  solved_by: { stroke: "#059669", badge: "border-emerald-200 bg-emerald-50 text-emerald-800" },
  same_incident: { stroke: "#b91c1c", badge: "border-rose-200 bg-rose-50 text-rose-800" },
  supports: { stroke: "#2563eb", badge: "border-blue-200 bg-blue-50 text-blue-800" },
  same_project: { stroke: "#71717a", badge: "border-zinc-200 bg-zinc-100 text-zinc-700" },
  related_to: { stroke: "#71717a", badge: "border-zinc-200 bg-zinc-100 text-zinc-700" },
  relates_to: { stroke: "#71717a", badge: "border-zinc-200 bg-zinc-100 text-zinc-700" },
};

export default function RelationshipGraph({ nodes = [], edges = [], onSelectCard }) {
  const [selectedEdgeId, setSelectedEdgeId] = useState(null);

  const layout = useMemo(() => {
    const connectedIds = new Set();
    for (const e of edges) {
      if (e.source_card) connectedIds.add(String(e.source_card));
      if (e.target_card) connectedIds.add(String(e.target_card));
    }
    const graphNodes = nodes.filter((n) => connectedIds.has(String(n.id))).slice(0, 14);
    const displayNodes = graphNodes.length > 0 ? graphNodes : nodes.slice(0, 8);

    const width = 760;
    const height = 420;
    const cx = width / 2;
    const cy = height / 2;
    const rx = 270;
    const ry = 148;

    const coords = new Map();
    const total = Math.max(displayNodes.length, 1);
    displayNodes.forEach((node, idx) => {
      const angle = (2 * Math.PI * idx) / total - Math.PI / 2;
      coords.set(String(node.id), {
        x: cx + rx * Math.cos(angle),
        y: cy + ry * Math.sin(angle),
        node,
      });
    });

    const visibleEdges = edges.filter(
      (e) => coords.has(String(e.source_card)) && coords.has(String(e.target_card))
    );

    return { width, height, coords, displayNodes, visibleEdges };
  }, [nodes, edges]);

  const activeEdge = useMemo(() => {
    if (!layout.visibleEdges.length) return null;
    return layout.visibleEdges.find((e) => String(e.id) === String(selectedEdgeId)) || layout.visibleEdges[0];
  }, [layout.visibleEdges, selectedEdgeId]);

  if (!nodes.length) {
    return (
      <div className="rounded-xl border border-dashed border-zinc-300 bg-white px-6 py-12 text-center text-[14px] text-zinc-600">
        No memory cards indexed yet to build the knowledge relationship graph.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-zinc-200 bg-white p-4 shadow-xs">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[14px] font-semibold text-zinc-950">
            <GitBranch className="h-4 w-4 text-[#B8821D]" />
            Cross-Source Knowledge Graph
          </div>
          <div className="flex flex-wrap gap-2 text-[11px] font-semibold">
            <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-rose-800">Contradicts</span>
            <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-amber-900">Supersedes</span>
            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-emerald-800">Solved By</span>
            <span className="rounded-full border border-zinc-200 bg-zinc-100 px-2 py-0.5 text-zinc-700">Related / Supports</span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <svg
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            className="mx-auto w-full max-w-[780px] select-none"
            role="img"
            aria-label="Organizational knowledge relationship graph"
          >
            <defs>
              <marker id="arrow-head" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#71717a" />
              </marker>
            </defs>

            {layout.visibleEdges.map((edge) => {
              const from = layout.coords.get(String(edge.source_card));
              const to = layout.coords.get(String(edge.target_card));
              if (!from || !to) return null;
              const style = EDGE_COLORS[edge.relation_type] || EDGE_COLORS.related_to;
              const isSelected = activeEdge && String(activeEdge.id) === String(edge.id);
              const mx = (from.x + to.x) / 2;
              const my = (from.y + to.y) / 2 - 18;
              return (
                <g
                  key={edge.id}
                  onClick={() => setSelectedEdgeId(edge.id)}
                  className="cursor-pointer"
                >
                  <path
                    d={`M ${from.x} ${from.y} Q ${mx} ${my} ${to.x} ${to.y}`}
                    fill="none"
                    stroke={style.stroke}
                    strokeWidth={isSelected ? 3 : 1.75}
                    strokeOpacity={isSelected ? 0.95 : 0.65}
                    markerEnd="url(#arrow-head)"
                  />
                  <rect
                    x={mx - 36}
                    y={my - 10}
                    width="72"
                    height="18"
                    rx="9"
                    fill="#ffffff"
                    stroke={style.stroke}
                    strokeWidth={isSelected ? 1.5 : 1}
                  />
                  <text
                    x={mx}
                    y={my + 3}
                    textAnchor="middle"
                    fontSize="9.5"
                    fontWeight="600"
                    fill="#18181b"
                  >
                    {String(edge.relation_type || "").slice(0, 12)}
                  </text>
                </g>
              );
            })}

            {layout.displayNodes.map((node) => {
              const pos = layout.coords.get(String(node.id));
              if (!pos) return null;
              const isSuperseded = node.status === "superseded";
              return (
                <g
                  key={node.id}
                  transform={`translate(${pos.x}, ${pos.y})`}
                  onClick={() => onSelectCard?.(node)}
                  className="cursor-pointer"
                >
                  <rect
                    x="-74"
                    y="-24"
                    width="148"
                    height="48"
                    rx="10"
                    fill={isSuperseded ? "#fffbeb" : "#ffffff"}
                    stroke={isSuperseded ? "#f59e0b" : "#d4d4d8"}
                    strokeWidth="1.5"
                  />
                  <text
                    x="0"
                    y="-4"
                    textAnchor="middle"
                    fontSize="10.5"
                    fontWeight="600"
                    fill="#18181b"
                  >
                    {String(node.title || "Card").slice(0, 22)}
                    {String(node.title || "").length > 22 ? "..." : ""}
                  </text>
                  <text
                    x="0"
                    y="12"
                    textAnchor="middle"
                    fontSize="9"
                    fill="#71717a"
                  >
                    {(node.source_provider || "manual").replace("_", " ")} · {node.type}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {activeEdge ? (
          <div className="mt-3 rounded-lg border border-zinc-200 bg-zinc-50 px-4 py-3 text-[13px]">
            <div className="flex flex-wrap items-center gap-2 font-semibold text-zinc-950">
              <span>{layout.coords.get(String(activeEdge.source_card))?.node?.title || "Source Card"}</span>
              <ArrowRight className="h-3.5 w-3.5 text-zinc-500" />
              <span
                className={`rounded-full border px-2 py-0.5 text-[11px] uppercase ${
                  (EDGE_COLORS[activeEdge.relation_type] || EDGE_COLORS.related_to).badge
                }`}
              >
                {activeEdge.relation_type}
              </span>
              <ArrowRight className="h-3.5 w-3.5 text-zinc-500" />
              <span>{layout.coords.get(String(activeEdge.target_card))?.node?.title || "Target Card"}</span>
            </div>
            {activeEdge.explanation && (
              <p className="mt-1.5 text-zinc-700">{activeEdge.explanation}</p>
            )}
            <div className="mt-2 flex flex-wrap items-center gap-3 text-[12px] text-zinc-500">
              <SourceBadge provider={activeEdge.source_provider_a || "manual"} />
              <span>linked to</span>
              <SourceBadge provider={activeEdge.source_provider_b || "manual"} />
            </div>
          </div>
        ) : (
          <p className="mt-2 text-center text-[13px] text-zinc-500">
            No cross-card links yet. Sync additional sources or ingest overlapping records to connect knowledge automatically.
          </p>
        )}
      </div>
    </div>
  );
}
