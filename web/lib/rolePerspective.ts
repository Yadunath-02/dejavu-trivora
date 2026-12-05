import type { MemoryCard, RadarMatch } from "./api";

export type UserRole =
  | "All Roles"
  | "Engineering Lead"
  | "Product Manager"
  | "Security & Ops";

export const USER_ROLES: UserRole[] = [
  "All Roles",
  "Engineering Lead",
  "Product Manager",
  "Security & Ops",
];

export interface WorkspacePreferences {
  autoScanOnIngest: boolean;
  compactCitations: boolean;
  notifyCollisions: boolean;
  notifyGaps: boolean;
}

export interface KnowledgeGap {
  id: string;
  query: string;
  missingInfo: string;
  project: string;
  askedCount: number;
  lastAsked: string;
  suggestedOwner: string;
  status: "open" | "requested";
}

export const INITIAL_KNOWLEDGE_GAPS: KnowledgeGap[] = [
  {
    id: "gap-pgbouncer-beta",
    query: "What information is missing about Project Beta's DR & PgBouncer limits?",
    missingInfo:
      "Checkout postmortem confirmed 100/100 pool saturation, but Beta's exact PgBouncer pool_size, query_wait_timeout, and disaster recovery RPO targets are undocumented.",
    project: "Project Beta",
    askedCount: 5,
    lastAsked: "12m ago",
    suggestedOwner: "Sofia Alvarez",
    status: "open",
  },
  {
    id: "gap-vendor-sla",
    query: "Q4 Vendor Contract SLA & failover penalty thresholds",
    missingInfo:
      "No finalized vendor SLA addendum or downtime penalty schedule is indexed in Platform Core documents.",
    project: "Platform Core",
    askedCount: 6,
    lastAsked: "24m ago",
    suggestedOwner: "Marcus Vance",
    status: "open",
  },
  {
    id: "gap-gpu-budget",
    query: "Q4 Kubernetes GPU budget allocation for inference nodes",
    missingInfo:
      "No approved Q4 GPU quota or cluster autoscaling cost cap exists across Project Beta planning docs.",
    project: "Project Beta",
    askedCount: 4,
    lastAsked: "1h ago",
    suggestedOwner: "Liam Chen",
    status: "open",
  },
];

export interface EchoPulseAlert {
  id: string;
  title: string;
  detail: string;
  severity: "collision" | "conflict" | "reversal" | "gap";
  timestamp: string;
  targetTab: "workspace" | "vault" | "graph" | "insights";
  vaultSubView?: "cards" | "evolution";
  radarQuery?: string;
}

export const INITIAL_ECHO_ALERTS: EchoPulseAlert[] = [
  {
    id: "pulse-collision-1",
    title: "Contradiction Detected: Alpha Redis Fix vs. Gamma Warning",
    detail:
      "Project Beta's /orders/summary proposal overlaps Alpha's 90s TTL cache and Gamma's stale-refund rejection.",
    severity: "collision",
    timestamp: "2m ago",
    targetTab: "workspace",
    radarQuery:
      "Project Beta: Slow /orders/summary API under peak traffic (2,340ms p99). Considering adding a 90s Redis read-through cache like Project Alpha.",
  },
  {
    id: "pulse-sla-conflict",
    title: "Important Memory Updated: 99.99% Uptime SLA Addendum",
    detail:
      "May SLA addendum and April security audit superseded February's 99.9% / 15-min stateless JWT specification.",
    severity: "conflict",
    timestamp: "14m ago",
    targetTab: "vault",
    vaultSubView: "evolution",
  },
  {
    id: "pulse-adr-reversal",
    title: "Decision Reversed: ADR-042 Prohibits Order Summary Caching",
    detail:
      "June ADR-042 reversed March's Project Alpha caching pattern in favor of read-replica covering indexes.",
    severity: "reversal",
    timestamp: "42m ago",
    targetTab: "graph",
  },
  {
    id: "pulse-gap-sla",
    title: "New Knowledge Gap: Project Beta DR & PgBouncer Limits",
    detail:
      "5 queries returned Insufficient evidence. Documentation request ready for Sofia Alvarez.",
    severity: "gap",
    timestamp: "1h ago",
    targetTab: "insights",
  },
];

export function isCardRelevantToRole(
  card: MemoryCard,
  role: UserRole
): boolean {
  if (role === "All Roles") return true;
  const hay = `${card.title} ${card.summary} ${card.tags.join(" ")} ${
    card.project
  }`.toLowerCase();

  if (role === "Engineering Lead") {
    return (
      hay.includes("redis") ||
      hay.includes("postgres") ||
      hay.includes("latency") ||
      hay.includes("index") ||
      hay.includes("replica") ||
      hay.includes("pgbouncer") ||
      hay.includes("p99") ||
      hay.includes("summary")
    );
  }
  if (role === "Product Manager") {
    return (
      hay.includes("order") ||
      hay.includes("checkout") ||
      hay.includes("refund") ||
      hay.includes("reversal") ||
      hay.includes("adr-042") ||
      hay.includes("dispute") ||
      hay.includes("sla") ||
      hay.includes("beta")
    );
  }
  return (
    hay.includes("consistency") ||
    hay.includes("ledger") ||
    hay.includes("jwt") ||
    hay.includes("auth") ||
    hay.includes("security") ||
    hay.includes("sla") ||
    hay.includes("warning")
  );
}

export function getRoleRadarInsight(
  match: RadarMatch,
  role: UserRole
): string | null {
  if (role === "All Roles") return null;
  if (role === "Engineering Lead") {
    return "Architecture Lens: Verify replica lag tolerances, index coverage, and PgBouncer pool isolation before shipping.";
  }
  if (role === "Product Manager") {
    return "Product Risk Lens: Prioritizes checkout total integrity and refund accuracy over raw response caching.";
  }
  return "Security & Ops Lens: Enforces ADR-042 compliance and 99.99% gateway availability guardrails.";
}
