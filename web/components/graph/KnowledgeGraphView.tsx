"use client";

import React, { useMemo, useState } from "react";
import {
  ReactFlow,
  Background,
  BackgroundVariant,
  Handle,
  Position,
  MarkerType,
  type Edge,
  type Node,
  type NodeProps,
  type ReactFlowInstance,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { ChevronRight, Maximize2 } from "lucide-react";
import { useTheme } from "@/components/theme/ThemeProvider";

export type StitchNodeCategory = "project" | "decision" | "lesson" | "people";

interface GraphConnection {
  id: string;
  name: string;
  note: string;
  caution?: boolean;
}

interface PastelNodeData extends Record<string, unknown> {
  label: string;
  category: StitchNodeCategory;
  ownerMeta: string;
  connections: GraphConnection[];
}

type PastelFlowNode = Node<PastelNodeData, "pastelNode">;

const CATEGORY_LABEL: Record<StitchNodeCategory, string> = {
  project: "Project",
  decision: "Decision",
  lesson: "Lesson",
  people: "People",
};

const CATEGORY_BADGE_CLASSES: Record<StitchNodeCategory, string> = {
  project:
    "bg-[var(--node-project-bg)] text-[var(--node-project-fg)] border border-[var(--node-project-border)]",
  decision:
    "bg-[var(--state-verified-bg)] text-[var(--state-verified-fg)] border border-[var(--state-verified)]/30",
  lesson:
    "bg-[var(--state-caution-bg)] text-[var(--state-caution-fg)] border border-[var(--state-caution)]/30",
  people:
    "bg-[var(--node-people-bg)] text-[var(--node-people-fg)] border border-[var(--node-people-border)]",
};

const NODE_STYLE_CLASSES: Record<
  StitchNodeCategory,
  { base: string; selectedBorder: string }
> = {
  project: {
    base: "bg-[var(--node-project-bg)] text-[var(--node-project-fg)] border-[var(--node-project-border)]",
    selectedBorder: "ring-2 ring-[var(--dv-accent)]",
  },
  decision: {
    base: "bg-[var(--state-verified-bg)] text-[var(--state-verified-fg)] border-[var(--state-verified)]",
    selectedBorder: "ring-2 ring-[var(--state-verified)]",
  },
  lesson: {
    base: "bg-[var(--state-caution-bg)] text-[var(--state-caution-fg)] border-[var(--state-caution)]",
    selectedBorder: "ring-2 ring-[var(--state-caution)]",
  },
  people: {
    base: "bg-[var(--node-people-bg)] text-[var(--node-people-fg)] border-[var(--node-people-border)]",
    selectedBorder: "ring-2 ring-[var(--dv-accent)]",
  },
};

function PastelPillNode({ data, selected }: NodeProps<PastelFlowNode>) {
  const visual = NODE_STYLE_CLASSES[data.category];
  return (
    <div
      className={`flex min-w-[155px] cursor-pointer items-center justify-center rounded-full border px-5 py-3 text-center text-[14px] font-medium transition ${
        visual.base
      } ${selected ? `${visual.selectedBorder} font-semibold border-2` : ""}`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-2 !w-2 !border-0 !bg-transparent"
      />
      <Handle
        type="source"
        position={Position.Right}
        className="!h-2 !w-2 !border-0 !bg-transparent"
      />
      <span>{data.label}</span>
    </div>
  );
}

const nodeTypes = {
  pastelNode: PastelPillNode,
};

const GRAPH_RECORDS: Array<{
  id: string;
  position: { x: number; y: number };
  data: PastelNodeData;
}> = [
  {
    id: "alpha",
    position: { x: 40, y: 65 },
    data: {
      label: "Project Alpha",
      category: "project",
      ownerMeta: "Owner: Priya · Ops  |  Mar 2026",
      connections: [
        { id: "lookups", name: "Saved Lookups", note: "Solved slowdown" },
        { id: "priya", name: "Priya · Ops", note: "Project owner" },
      ],
    },
  },
  {
    id: "priya",
    position: { x: 315, y: 35 },
    data: {
      label: "Priya · Ops",
      category: "people",
      ownerMeta: "Operations Lead  |  3 notes",
      connections: [
        { id: "lookups", name: "Saved Lookups", note: "Primary owner" },
        { id: "alpha", name: "Project Alpha", note: "Led review" },
      ],
    },
  },
  {
    id: "beta",
    position: { x: 590, y: 85 },
    data: {
      label: "Project Beta",
      category: "project",
      ownerMeta: "Owner: Priya · Ops  |  Apr 2026",
      connections: [
        { id: "lookups", name: "Saved Lookups", note: "Helpful match" },
        { id: "checkout", name: "Checkout Speed", note: "Target outcome" },
      ],
    },
  },
  {
    id: "lookups",
    position: { x: 310, y: 185 },
    data: {
      label: "Saved Lookups",
      category: "decision",
      ownerMeta: "Owner: Priya · Ops  |  Mar 2026",
      connections: [
        { id: "alpha", name: "Project Alpha", note: "Created here" },
        { id: "beta", name: "Project Beta", note: "Helpful match" },
        {
          id: "gamma",
          name: "Project Gamma",
          note: "Different approach (Caution)",
          caution: true,
        },
      ],
    },
  },
  {
    id: "gamma",
    position: { x: 50, y: 270 },
    data: {
      label: "Project Gamma",
      category: "project",
      ownerMeta: "Owner: Arjun · Finance  |  Feb 2026",
      connections: [
        {
          id: "lookups",
          name: "Saved Lookups",
          note: "Different approach (Caution)",
          caution: true,
        },
        { id: "arjun", name: "Arjun · Finance", note: "Project owner" },
        { id: "safeguard", name: "Billing Safeguard", note: "Created here" },
      ],
    },
  },
  {
    id: "checkout",
    position: { x: 580, y: 295 },
    data: {
      label: "Checkout Speed",
      category: "decision",
      ownerMeta: "Owner: Priya · Ops  |  Apr 2026",
      connections: [
        { id: "lookups", name: "Saved Lookups", note: "Applies here" },
        { id: "beta", name: "Project Beta", note: "Active focus" },
      ],
    },
  },
  {
    id: "arjun",
    position: { x: 45, y: 390 },
    data: {
      label: "Arjun · Finance",
      category: "people",
      ownerMeta: "Finance Lead  |  2 notes",
      connections: [
        { id: "gamma", name: "Project Gamma", note: "Primary owner" },
        { id: "safeguard", name: "Billing Safeguard", note: "Approved rule" },
      ],
    },
  },
  {
    id: "safeguard",
    position: { x: 325, y: 390 },
    data: {
      label: "Billing Safeguard",
      category: "lesson",
      ownerMeta: "Owner: Arjun · Finance  |  Feb 2026",
      connections: [
        { id: "gamma", name: "Project Gamma", note: "Created here" },
        { id: "arjun", name: "Arjun · Finance", note: "Approved by" },
      ],
    },
  },
];

export default function KnowledgeGraphView() {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";

  const [selectedNodeId, setSelectedNodeId] = useState<string>("lookups");
  const [activeFilter, setActiveFilter] = useState<StitchNodeCategory | null>(
    null
  );
  const [zoomPercent, setZoomPercent] = useState<number>(100);
  const [rfInstance, setRfInstance] =
    useState<ReactFlowInstance<PastelFlowNode, Edge> | null>(null);

  const selectedRecord =
    GRAPH_RECORDS.find((n) => n.id === selectedNodeId) || GRAPH_RECORDS[3];

  const connectedSet = useMemo(() => {
    const ids = new Set<string>([selectedRecord.id]);
    selectedRecord.data.connections.forEach((c) => ids.add(c.id));
    return ids;
  }, [selectedRecord]);

  const { nodes, edges } = useMemo(() => {
    const neutralEdge = isDark ? "#7A8694" : "#7A8694";
    const cautionEdge = isDark ? "#E2C49B" : "#C58B43";
    const labelBgStyle = {
      fill: isDark ? "#25282C" : "#FFFFFF",
      stroke: isDark ? "#32363A" : "#E6E2DC",
      fillOpacity: 1,
    };
    const labelStyle = {
      fill: isDark ? "#B5BAC0" : "#5C6166",
      fontSize: 11,
      fontWeight: 500,
    };

    const flowNodes: PastelFlowNode[] = GRAPH_RECORDS.map((rec) => {
      const dimmedByFilter =
        activeFilter !== null && rec.data.category !== activeFilter;
      const dimmedBySelection =
        activeFilter === null && !connectedSet.has(rec.id);

      return {
        id: rec.id,
        type: "pastelNode",
        position: rec.position,
        selected: rec.id === selectedRecord.id,
        data: rec.data,
        style: {
          opacity: dimmedByFilter ? 0.35 : dimmedBySelection ? 0.52 : 1,
          transition: "opacity 180ms ease-out",
        },
      };
    });

    const rawEdges: Array<{
      id: string;
      source: string;
      target: string;
      label?: string;
      caution?: boolean;
    }> = [
      { id: "e-alpha-lookups", source: "alpha", target: "lookups", label: "Solved" },
      { id: "e-priya-lookups", source: "priya", target: "lookups", label: "Owned by" },
      { id: "e-lookups-beta", source: "lookups", target: "beta", label: "Applies to" },
      { id: "e-lookups-checkout", source: "lookups", target: "checkout", label: "Applies to" },
      {
        id: "e-lookups-gamma",
        source: "lookups",
        target: "gamma",
        label: "Caution",
        caution: true,
      },
      { id: "e-gamma-arjun", source: "gamma", target: "arjun", label: "Owned by" },
      { id: "e-gamma-safeguard", source: "gamma", target: "safeguard", label: "Solved" },
      { id: "e-beta-checkout", source: "beta", target: "checkout" },
    ];

    const flowEdges: Edge[] = rawEdges.map((edge) => {
      const isHighlighted =
        edge.source === selectedRecord.id || edge.target === selectedRecord.id;
      const stroke = edge.caution ? cautionEdge : neutralEdge;
      return {
        id: edge.id,
        source: edge.source,
        target: edge.target,
        label: edge.label,
        type: "smoothstep",
        style: {
          stroke,
          strokeWidth: edge.caution ? 1.75 : 1.5,
          strokeDasharray: edge.caution ? "5 4" : undefined,
          opacity: isHighlighted ? 1 : 0.32,
        },
        labelStyle: edge.caution
          ? {
              ...labelStyle,
              fill: isDark ? "#FBF2E6" : "#5E4826",
            }
          : labelStyle,
        labelBgStyle: edge.caution
          ? {
              fill: isDark ? "#463722" : "#FBF2E6",
              stroke: isDark ? "#E2C49B" : "#7A5B32",
              fillOpacity: 1,
            }
          : labelBgStyle,
        labelBgPadding: [8, 4],
        labelBgBorderRadius: 9999,
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: stroke,
          width: 14,
          height: 14,
        },
      };
    });

    return { nodes: flowNodes, edges: flowEdges };
  }, [activeFilter, connectedSet, isDark, selectedRecord.id]);

  return (
    <main className="grid flex-1 grid-cols-1 xl:grid-cols-[minmax(0,1fr)_360px]">
      {/* Airy Dot-Grid Graph Canvas */}
      <section className="flex flex-col gap-4 p-4 md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Pastel Node Category Filters */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              ["project", "decision", "lesson", "people"] as StitchNodeCategory[]
            ).map((cat) => {
              const active = activeFilter === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setActiveFilter(active ? null : cat)}
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold tracking-[0.2px] transition ${
                    CATEGORY_BADGE_CLASSES[cat]
                  } ${
                    activeFilter && !active ? "opacity-45" : "opacity-100"
                  }`}
                >
                  {CATEGORY_LABEL[cat]}
                </button>
              );
            })}
          </div>

          {/* Crisp Zoom Controls */}
          <div className="hidden items-center gap-1.5 md:flex">
            <button
              type="button"
              onClick={() => void rfInstance?.zoomOut({ duration: 150 })}
              aria-label="Zoom out"
              className="rounded-lg border border-[var(--dv-border)] bg-[var(--dv-surface)] px-2.5 py-1 text-[12px] font-medium text-[var(--dv-text)] transition hover:bg-[var(--dv-elevated)]"
            >
              −
            </button>
            <button
              type="button"
              onClick={() => void rfInstance?.zoomTo(1, { duration: 150 })}
              className="rounded-lg border border-[var(--dv-border)] bg-[var(--dv-surface)] px-2.5 py-1 font-mono text-[11px] font-semibold tabular-nums text-[var(--dv-text)] transition hover:bg-[var(--dv-elevated)]"
            >
              {zoomPercent}%
            </button>
            <button
              type="button"
              onClick={() =>
                void rfInstance?.fitView({ padding: 0.2, duration: 180 })
              }
              aria-label="Fit to view"
              title="Fit to view"
              className="inline-flex items-center justify-center rounded-lg border border-[var(--dv-border)] bg-[var(--dv-surface)] p-1.5 text-[var(--dv-text-secondary)] transition hover:bg-[var(--dv-elevated)] hover:text-[var(--dv-text)]"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void rfInstance?.zoomIn({ duration: 150 })}
              aria-label="Zoom in"
              className="rounded-lg border border-[var(--dv-border)] bg-[var(--dv-surface)] px-2.5 py-1 text-[12px] font-medium text-[var(--dv-text)] transition hover:bg-[var(--dv-elevated)]"
            >
              +
            </button>
          </div>
        </div>

        {/* Desktop Dot-Grid ReactFlow Stage */}
        <div className="dv-card hidden min-h-[540px] flex-1 overflow-hidden rounded-2xl border border-[var(--dv-border)] bg-[var(--dv-surface)] md:block">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onInit={(instance) => {
              setRfInstance(instance);
              setZoomPercent(Math.round(instance.getZoom() * 100));
            }}
            onViewportChange={(vp) => setZoomPercent(Math.round(vp.zoom * 100))}
            onNodeClick={(_, node) => setSelectedNodeId(node.id)}
            fitView
            fitViewOptions={{ padding: 0.18 }}
            className={resolvedTheme}
            proOptions={{ hideAttribution: true }}
          >
            <Background
              variant={BackgroundVariant.Dots}
              color={isDark ? "#32363A" : "#E6E2DC"}
              gap={20}
              size={1.2}
            />
          </ReactFlow>
        </div>

        {/* Mobile List Fallback matching Stitch */}
        <div className="flex flex-col gap-2 md:hidden">
          {GRAPH_RECORDS.filter(
            (n) => !activeFilter || n.data.category === activeFilter
          ).map((node) => (
            <button
              key={node.id}
              type="button"
              onClick={() => setSelectedNodeId(node.id)}
              className={`dv-card flex items-center justify-between rounded-xl border p-4 text-left ${
                selectedNodeId === node.id
                  ? "border-[var(--dv-accent)] bg-[var(--dv-surface)]"
                  : "border-[var(--dv-border)] bg-[var(--dv-surface)]"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    CATEGORY_BADGE_CLASSES[node.data.category]
                  }`}
                >
                  {CATEGORY_LABEL[node.data.category]}
                </span>
                <span className="text-[14px] font-semibold text-[var(--dv-text)]">
                  {node.data.label}
                </span>
              </div>
              <ChevronRight className="h-4 w-4 text-[var(--dv-text-secondary)]" />
            </button>
          ))}
        </div>
      </section>

      {/* Right-Hand Connection Inspector (Owner + Connected To ONLY, no duplicate quote box) */}
      <aside className="flex flex-col gap-4 border-t border-[var(--dv-border)] bg-[var(--dv-surface-low)] p-6 xl:border-t-0 xl:border-l">
        <div className="flex flex-col gap-1.5">
          <span className="text-[11px] font-semibold tracking-[0.3px] text-[var(--dv-text-secondary)]">
            Connection Inspector
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-headline text-[22px] font-semibold leading-[28px] tracking-[-0.15px] text-[var(--dv-text)]">
              {selectedRecord.data.label}
            </h2>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                CATEGORY_BADGE_CLASSES[selectedRecord.data.category]
              }`}
            >
              {CATEGORY_LABEL[selectedRecord.data.category]}
            </span>
          </div>
          <p className="text-[13px] text-[var(--dv-text-secondary)]">
            {selectedRecord.data.ownerMeta}
          </p>
        </div>

        <div className="flex flex-col gap-2 border-t border-[var(--dv-border)] pt-3">
          <span className="text-[11px] font-semibold tracking-[0.3px] text-[var(--dv-text-secondary)]">
            Connected To
          </span>
          <div className="flex flex-col gap-1.5">
            {selectedRecord.data.connections.map((conn) => (
              <button
                key={`${selectedRecord.id}-${conn.id}`}
                type="button"
                onClick={() => setSelectedNodeId(conn.id)}
                className="flex items-center justify-between gap-2 rounded-lg border border-[var(--dv-border)] bg-[var(--dv-surface)] px-3 py-2.5 text-left transition hover:border-[var(--dv-accent)]/50"
              >
                <span className="text-[12.5px] font-medium text-[var(--dv-text)]">
                  {conn.name}
                </span>
                <span
                  className={`text-[12px] ${
                    conn.caution
                      ? "text-[var(--state-caution-fg)]"
                      : "text-[var(--dv-text-secondary)]"
                  }`}
                >
                  {conn.note}
                </span>
              </button>
            ))}
          </div>
        </div>
      </aside>
    </main>
  );
}
