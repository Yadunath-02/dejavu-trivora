import type {
  AskRequest,
  AskResponse,
  Citation,
  EchoRadarRequest,
  EchoRadarResponse,
  IngestRequest,
  IngestResponse,
  MemoryCard,
  MemoryCardType,
  MemoryCollision,
  RadarMatch,
  SourceType,
  TimelineEntry,
} from "./api";

export const MOCK_MEMORY_CARDS: MemoryCard[] = [
  {
    id: "card-alpha-01",
    type: "PROBLEM",
    title: "Project Alpha: /catalog/summary p99 latency spike under load",
    summary:
      "During March flash traffic, /catalog/summary hit 1,420ms p99 due to repeated aggregate queries against primary Postgres.",
    quote:
      "Our /catalog/summary endpoint spiked to 1,420ms p99 at 1,800 RPS because each summary request ran three unindexed aggregate joins on the primary DB.",
    project: "Project Alpha",
    date: "2026-03-14",
    people: ["Maya Lin", "Devon Brooks"],
    tags: ["latency", "postgres", "summary-api", "performance"],
    source_document: "alpha_db_retro_mar.txt",
    source_type: "meeting",
    confidence: 0.96,
    version: "v1",
    status: "Active",
  },
  {
    id: "card-alpha-02",
    type: "SOLUTION",
    title: "Project Alpha: Redis read-through cache reduced p99 to 48ms",
    summary:
      "Added a 90-second Redis read-through cache in front of /catalog/summary, cutting p99 latency by 96%.",
    quote:
      "Adding a Redis read-through cache with a 90s TTL in front of /catalog/summary dropped p99 latency from 1,420ms down to 48ms and cut primary DB CPU by 68%.",
    project: "Project Alpha",
    date: "2026-03-14",
    people: ["Maya Lin", "Devon Brooks"],
    tags: ["redis", "caching", "latency", "summary-api"],
    source_document: "alpha_db_retro_mar.txt",
    source_type: "meeting",
    confidence: 0.98,
    version: "v1",
    status: "Superseded",
  },
  {
    id: "card-alpha-03",
    type: "LESSON",
    title: "Project Alpha: Unindexed summary joins exhaust PgBouncer pools",
    summary:
      "Long-running aggregate queries held PgBouncer transaction pool slots open >1.2s, starving unrelated auth checks.",
    quote:
      "Unindexed summary joins held PgBouncer connections open for >1.2s, starving unrelated healthcheck and auth queries.",
    project: "Project Alpha",
    date: "2026-03-14",
    people: ["Devon Brooks"],
    tags: ["pgbouncer", "postgres", "connection-pool"],
    source_document: "alpha_db_retro_mar.txt",
    source_type: "meeting",
    confidence: 0.93,
    version: "v1",
    status: "Active",
  },
  {
    id: "card-gamma-v1",
    type: "DECISION",
    title: "Project Gamma Draft: Initial 30s TTL cache proposal for dashboards",
    summary:
      "Early April RFC draft proposed a short 30-second cache TTL on customer summary views.",
    quote:
      "Initial Gamma draft allowed a 30s TTL cache on customer summary views assuming eventual consistency was tolerable for dashboards.",
    project: "Project Gamma",
    date: "2026-04-08",
    people: ["Arjun Patel"],
    tags: ["redis", "caching", "rfc"],
    source_document: "gamma_rfc_v1_apr.md",
    source_type: "doc",
    confidence: 0.91,
    version: "v1",
    status: "Superseded",
  },
  {
    id: "card-gamma-01",
    type: "WARNING",
    title: "Project Gamma: Rejected Redis caching on transactional summaries",
    summary:
      "Project Gamma rejected Redis caching for /ledger/summary due to stale balance/refund reads and double-settlement disputes.",
    quote:
      "We explicitly rejected Redis caching for /ledger/summary: even a 30s TTL caused stale order totals after partial refunds and triggered double-settlement disputes.",
    project: "Project Gamma",
    date: "2026-05-19",
    people: ["Arjun Patel", "Elena Rostova"],
    tags: ["redis", "caching", "data-consistency", "orders", "ledger"],
    source_document: "gamma_arch_review_may.md",
    source_type: "doc",
    confidence: 0.97,
    version: "v2",
    status: "Disputed",
  },
  {
    id: "card-gamma-02",
    type: "LESSON",
    title: "Project Gamma: Use covering indexes + read replica for summary APIs",
    summary:
      "Using a composite covering index on an async read replica achieved 65ms p99 without cache invalidation drift.",
    quote:
      "Moving summary aggregations to the Postgres read replica with a composite (tenant_id, created_at) covering index gave us 65ms p99 without cache invalidation drift.",
    project: "Project Gamma",
    date: "2026-05-19",
    people: ["Arjun Patel", "Elena Rostova"],
    tags: ["postgres", "read-replica", "indexing", "data-consistency"],
    source_document: "gamma_arch_review_may.md",
    source_type: "doc",
    confidence: 0.94,
    version: "v2",
    status: "Active",
  },
  {
    id: "card-platform-jun",
    type: "DECISION",
    title: "Org Policy Reversal: Ban TTL caching on order & billing summaries",
    summary:
      "June ADR-042 reversed the March recommendation, prohibiting TTL caches on order/payment summary endpoints.",
    quote:
      "Effective June 10: Redis TTL caching is prohibited on all order, checkout, and ledger summary endpoints. Teams must use read-replica covering indexes or explicit event-driven invalidation.",
    project: "Platform Core",
    date: "2026-06-10",
    people: ["Elena Rostova", "Maya Lin", "Marcus Vance"],
    tags: ["adr-042", "caching", "orders", "reversal", "architecture"],
    source_document: "platform_adr_042_jun.md",
    source_type: "doc",
    confidence: 0.99,
    version: "v2",
    status: "Active",
  },
  {
    id: "card-beta-01",
    type: "PROJECT_UPDATE",
    title: "Project Beta: /orders/summary degrading under peak traffic",
    summary:
      "Project Beta reports 2,340ms p99 on /orders/summary during evening checkout peaks and is evaluating caching options.",
    quote:
      "Project Beta /orders/summary hits 2,340ms p99 under peak checkout traffic; team is considering porting Project Alpha's 90s Redis cache pattern.",
    project: "Project Beta",
    date: "2026-06-18",
    people: ["Liam Chen", "Sofia Alvarez"],
    tags: ["project-beta", "orders", "latency", "summary-api"],
    source_document: "beta_incident_jun.md",
    source_type: "report",
    confidence: 0.95,
    version: "v1",
    status: "Disputed",
  },
  {
    id: "card-beta-02",
    type: "SOLUTION",
    title: "Project Beta: Read-replica covering index verified at 54ms p99",
    summary:
      "Benchmark confirmed routing /orders/summary to the read replica with a composite covering index eliminates latency spikes without stale refunds.",
    quote:
      "Routing /orders/summary to the Postgres read replica with covering index (customer_id, updated_at) INCLUDE (status, total_cents) reduced p99 from 2,340ms to 54ms with zero stale-refund drift.",
    project: "Project Beta",
    date: "2026-06-20",
    people: ["Liam Chen", "Sofia Alvarez"],
    tags: ["project-beta", "read-replica", "indexing", "orders"],
    source_document: "beta_replica_benchmark_jun.md",
    source_type: "report",
    confidence: 0.97,
    version: "v2",
    status: "Active",
  },
  {
    id: "card-delta-dup",
    type: "PROBLEM",
    title: "Project Beta: Checkout PgBouncer pool saturation (duplicate pattern)",
    summary:
      "Checkout postmortem logged 100/100 PgBouncer pool exhaustion caused by unindexed reporting queries.",
    quote:
      "Pool saturation at 100/100 active connections traced back to unindexed aggregate queries blocking short OLTP transactions.",
    project: "Project Beta",
    date: "2026-05-03",
    people: ["Sofia Alvarez"],
    tags: ["pgbouncer", "connection-pool", "checkout", "duplicate"],
    source_document: "delta_checkout_postmortem.md",
    source_type: "report",
    confidence: 0.92,
    version: "v1",
    status: "Active",
  },
  {
    id: "card-sla-v1",
    type: "DECISION",
    title: "Auth Gateway v1: 99.9% SLA & 15-min stateless JWT validation",
    summary:
      "February baseline spec targeted 99.9% gateway availability with local 15-minute JWT signature verification.",
    quote:
      "Gateway services target 99.9% monthly uptime SLA and verify JWT signatures locally with a 15-minute access token TTL and no Redis lookup.",
    project: "Platform Core",
    date: "2026-02-11",
    people: ["Marcus Vance"],
    tags: ["jwt", "auth", "sla", "security"],
    source_document: "auth_gateway_spec_v1.md",
    source_type: "doc",
    confidence: 0.95,
    version: "v1",
    status: "Superseded",
  },
  {
    id: "card-sla-v2",
    type: "EVENT",
    title: "Security Audit: 5-min JWT TTL + 500ms Redis JTI revocation",
    summary:
      "April security audit replaced 15-minute stateless JWTs with 5-minute tokens and a Redis JTI blocklist check.",
    quote:
      "Reduced JWT TTL to 5 minutes and added an in-memory/Redis JTI blocklist check so compromised sessions revoke within 500ms.",
    project: "Platform Core",
    date: "2026-04-22",
    people: ["Marcus Vance", "Elena Rostova"],
    tags: ["jwt", "auth", "security", "sla"],
    source_document: "security_audit_apr_email.txt",
    source_type: "email",
    confidence: 0.96,
    version: "v2",
    status: "Active",
  },
  {
    id: "card-sla-addendum",
    type: "DECISION",
    title: "Approved Gateway SLA Addendum: 99.99% Uptime Requirement",
    summary:
      "May executive addendum upgraded production checkout and auth gateways from 99.9% to 99.99% availability SLA.",
    quote:
      "Approved May 28: Production checkout and auth gateways must meet a 99.99% uptime SLA (<4.3 min monthly downtime), superseding February's 99.9% baseline.",
    project: "Platform Core",
    date: "2026-05-28",
    people: ["Elena Rostova", "Marcus Vance"],
    tags: ["sla", "uptime", "auth", "checkout"],
    source_document: "sla_gateway_addendum_may.md",
    source_type: "doc",
    confidence: 0.98,
    version: "v2",
    status: "Active",
  },
  {
    id: "card-ops-unrelated",
    type: "EVENT",
    title: "Operations: Q2 Austin office ergonomic equipment stipend",
    summary:
      "Facilities announced a $600 Q2 desk and ergonomic chair reimbursement window for hybrid employees.",
    quote:
      "Facilities Q2 update: Full-time Austin employees may submit up to $600 for ergonomic chairs and monitor arms through June 30.",
    project: "Operations",
    date: "2026-05-12",
    people: ["Operations Team"],
    tags: ["facilities", "office", "stipend"],
    source_document: "facilities_q2_office_ergonomics.md",
    source_type: "email",
    confidence: 0.9,
    version: "v1",
    status: "Active",
  },
];

export const MOCK_TIMELINE: TimelineEntry[] = [
  {
    id: "tl-01",
    topic: "Caching Strategy for High-Traffic Summary APIs",
    project: "Platform Core / Alpha → Gamma",
    relation_type: "CONTRADICTION",
    version_from: "v1 (Mar 2026)",
    version_to: "v2 (Jun 2026)",
    old_claim: {
      claim:
        "Use a 90-second Redis read-through cache as the standard fix for all slow /summary endpoints.",
      quote:
        "Adding a Redis read-through cache with a 90s TTL in front of /catalog/summary dropped p99 latency from 1,420ms down to 48ms and cut primary DB CPU by 68%.",
      date: "2026-03-14",
      source_document: "alpha_db_retro_mar.txt",
      project: "Project Alpha",
      people: ["Maya Lin", "Devon Brooks"],
    },
    new_claim: {
      claim:
        "Ban Redis TTL caching on transactional/order summary endpoints; require read-replica covering indexes to guarantee data consistency.",
      quote:
        "Effective June 10: Redis TTL caching is prohibited on all order, checkout, and ledger summary endpoints. Teams must use read-replica covering indexes or explicit event-driven invalidation.",
      date: "2026-06-10",
      source_document: "platform_adr_042_jun.md",
      project: "Platform Core",
      people: ["Elena Rostova", "Maya Lin", "Marcus Vance"],
    },
    delta_summary:
      "March-to-June Decision Reversal: Project Alpha's catalog caching fix cannot be applied blindly to order/financial summaries after Project Gamma surfaced stale-refund race conditions in May.",
  },
  {
    id: "tl-02",
    topic: "Transactional Read Consistency vs. Cache TTL",
    project: "Project Gamma",
    relation_type: "UPDATE",
    version_from: "v1 (Apr 2026)",
    version_to: "v2 (May 2026)",
    old_claim: {
      claim:
        "Short 30-second cache TTLs are acceptable for near-real-time customer summary views.",
      quote:
        "Initial Gamma draft allowed a 30s TTL cache on customer summary views assuming eventual consistency was tolerable for dashboards.",
      date: "2026-04-08",
      source_document: "gamma_rfc_v1_apr.md",
      project: "Project Gamma",
      people: ["Arjun Patel"],
    },
    new_claim: {
      claim:
        "Zero TTL drift allowed on order/ledger views; use Postgres read replica with composite covering indexes instead.",
      quote:
        "We explicitly rejected Redis caching for /ledger/summary: even a 30s TTL caused stale order totals after partial refunds and triggered double-settlement disputes.",
      date: "2026-05-19",
      source_document: "gamma_arch_review_may.md",
      project: "Project Gamma",
      people: ["Arjun Patel", "Elena Rostova"],
    },
    delta_summary:
      "Updated guidance replaces short-TTL caching with index-optimized replica reads after QA reproduced stale totals during partial refunds.",
  },
  {
    id: "tl-03",
    topic: "PgBouncer Connection Pool Saturation Incident",
    project: "Project Alpha & Project Beta",
    relation_type: "DUPLICATE",
    version_from: "v1 (Mar 2026)",
    version_to: "v1-merged (May 2026)",
    old_claim: {
      claim:
        "Long-running unindexed summary queries exhaust PgBouncer transaction pool slots during traffic bursts.",
      quote:
        "Unindexed summary joins held PgBouncer connections open for >1.2s, starving unrelated healthcheck and auth queries.",
      date: "2026-03-14",
      source_document: "alpha_db_retro_mar.txt",
      project: "Project Alpha",
      people: ["Devon Brooks"],
    },
    new_claim: {
      claim:
        "Checkout postmortem logged the same PgBouncer pool exhaustion symptom caused by slow reporting queries.",
      quote:
        "Pool saturation at 100/100 active connections traced back to unindexed aggregate queries blocking short OLTP transactions.",
      date: "2026-05-03",
      source_document: "delta_checkout_postmortem.md",
      project: "Project Beta",
      people: ["Sofia Alvarez"],
    },
    delta_summary:
      "Merged duplicate root-cause findings into a single canonical memory cluster linking PgBouncer saturation to unindexed summary queries.",
  },
  {
    id: "tl-04",
    topic: "Gateway Uptime SLA & Token Revocation Specification",
    project: "Platform Core",
    relation_type: "UPDATE",
    version_from: "v1 (Feb 2026)",
    version_to: "v2 (May 2026)",
    old_claim: {
      claim:
        "99.9% uptime SLA and stateless 15-minute JWT validation without Redis lookup.",
      quote:
        "Gateway services target 99.9% monthly uptime SLA and verify JWT signatures locally with a 15-minute access token TTL and no Redis lookup.",
      date: "2026-02-11",
      source_document: "auth_gateway_spec_v1.md",
      project: "Platform Core",
      people: ["Marcus Vance"],
    },
    new_claim: {
      claim:
        "99.99% uptime SLA with 5-minute JWT TTL and <500ms Redis JTI revocation check.",
      quote:
        "Approved May 28: Production checkout and auth gateways must meet a 99.99% uptime SLA (<4.3 min monthly downtime), superseding February's 99.9% baseline.",
      date: "2026-05-28",
      source_document: "sla_gateway_addendum_may.md",
      project: "Platform Core",
      people: ["Elena Rostova", "Marcus Vance"],
    },
    delta_summary:
      "Security audit and May executive SLA addendum raised availability target from 99.9% to 99.99% and tightened session revocation to <500ms.",
  },
  {
    id: "tl-05",
    topic: "Project Beta /orders/summary Optimization Resolution",
    project: "Project Beta",
    relation_type: "UPDATE",
    version_from: "v1 (Jun 18)",
    version_to: "v2 (Jun 20)",
    old_claim: {
      claim:
        "Project Beta /orders/summary degraded to 2,340ms p99; team considered porting Alpha's 90s Redis cache.",
      quote:
        "Project Beta /orders/summary hits 2,340ms p99 under peak checkout traffic; team is considering porting Project Alpha's 90s Redis cache pattern.",
      date: "2026-06-18",
      source_document: "beta_incident_jun.md",
      project: "Project Beta",
      people: ["Liam Chen", "Sofia Alvarez"],
    },
    new_claim: {
      claim:
        "Verified read-replica covering index reduced /orders/summary p99 from 2,340ms to 54ms with zero stale-refund drift.",
      quote:
        "Routing /orders/summary to the Postgres read replica with covering index (customer_id, updated_at) INCLUDE (status, total_cents) reduced p99 from 2,340ms to 54ms with zero stale-refund drift.",
      date: "2026-06-20",
      source_document: "beta_replica_benchmark_jun.md",
      project: "Project Beta",
      people: ["Liam Chen", "Sofia Alvarez"],
    },
    delta_summary:
      "Beta adopted Gamma's replica-index architecture instead of Alpha's TTL cache, achieving 54ms p99 safely.",
  },
];

export const ALPHA_GAMMA_COLLISION: MemoryCollision = {
  id: "col-alpha-gamma-01",
  title: "MEMORY COLLISION WARNING: Redis Caching vs. Data Consistency",
  summary:
    "Project Alpha's caching fix directly conflicts with Project Gamma's architectural rejection and June's ADR-042 policy reversal for transactional summary endpoints.",
  severity: "critical",
  side_a: {
    project: "Project Alpha",
    source_document: "alpha_db_retro_mar.txt",
    date: "2026-03-14",
    claim:
      "Recommends 90s Redis read-through cache for slow /summary APIs (1,420ms -> 48ms p99).",
    quote:
      "Adding a Redis read-through cache with a 90s TTL in front of /catalog/summary dropped p99 latency from 1,420ms down to 48ms and cut primary DB CPU by 68%.",
    card_id: "card-alpha-02",
  },
  side_b: {
    project: "Project Gamma",
    source_document: "gamma_arch_review_may.md",
    date: "2026-05-19",
    claim:
      "Rejects Redis TTL caching on order/ledger summaries due to stale totals & double-settlement risk.",
    quote:
      "We explicitly rejected Redis caching for /ledger/summary: even a 30s TTL caused stale order totals after partial refunds and triggered double-settlement disputes.",
    card_id: "card-gamma-01",
  },
  recommendation:
    "Do NOT apply Project Alpha's 90s TTL cache directly to /orders/summary. Follow Project Gamma + ADR-042: isolate queries onto a Postgres read replica with a composite covering index, or use explicit event-key invalidation.",
};

export const BETA_RADAR_MATCHES: RadarMatch[] = [
  {
    id: "rad-gamma-01",
    card_id: "card-gamma-01",
    source_document: "gamma_arch_review_may.md",
    project: "Project Gamma",
    date: "2026-05-19",
    type: "WARNING",
    title: "Rejected Redis TTL caching for transactional summaries",
    quote:
      "We explicitly rejected Redis caching for /ledger/summary: even a 30s TTL caused stale order totals after partial refunds and triggered double-settlement disputes.",
    relevance_reason:
      "Project Beta's /orders/summary serves mutable order and refund state very similar to Gamma's /ledger/summary, where TTL caching caused stale totals.",
    actionable_takeaway:
      "Verify whether /orders/summary is read right after checkout or refund mutations before introducing any TTL cache.",
    similarity_score: 0.94,
    people: ["Arjun Patel", "Elena Rostova"],
    tags: ["redis", "data-consistency", "orders"],
    stance: "contradicts",
  },
  {
    id: "rad-alpha-02",
    card_id: "card-alpha-02",
    source_document: "alpha_db_retro_mar.txt",
    project: "Project Alpha",
    date: "2026-03-14",
    type: "SOLUTION",
    title: "Redis read-through cache cut /catalog/summary p99 by 96%",
    quote:
      "Adding a Redis read-through cache with a 90s TTL in front of /catalog/summary dropped p99 latency from 1,420ms down to 48ms and cut primary DB CPU by 68%.",
    relevance_reason:
      "Project Alpha solved an almost identical primary-DB aggregate bottleneck on a high-RPS /summary endpoint in March.",
    actionable_takeaway:
      "Check EXPLAIN ANALYZE on /orders/summary for unindexed joins first; only cache read-only catalog metadata, not mutable order totals.",
    similarity_score: 0.91,
    people: ["Maya Lin", "Devon Brooks"],
    tags: ["redis", "latency", "summary-api"],
    stance: "supports",
  },
  {
    id: "rad-gamma-02",
    card_id: "card-gamma-02",
    source_document: "gamma_arch_review_may.md",
    project: "Project Gamma",
    date: "2026-05-19",
    type: "LESSON",
    title: "Read replica + composite covering index hit 65ms p99 safely",
    quote:
      "Moving summary aggregations to the Postgres read replica with a composite (tenant_id, created_at) covering index gave us 65ms p99 without cache invalidation drift.",
    relevance_reason:
      "Provides a consistency-safe alternative to Redis TTL caching for Project Beta's peak-traffic /orders/summary bottleneck.",
    actionable_takeaway:
      "Benchmark routing /orders/summary to the read replica with a covering index on (customer_id, created_at) INCLUDE (status, total_cents).",
    similarity_score: 0.89,
    people: ["Arjun Patel", "Elena Rostova"],
    tags: ["postgres", "read-replica", "indexing"],
    stance: "cautions",
  },
  {
    id: "rad-platform-jun",
    card_id: "card-platform-jun",
    source_document: "platform_adr_042_jun.md",
    project: "Platform Core",
    date: "2026-06-10",
    type: "DECISION",
    title: "ADR-042 reverses March caching policy on order endpoints",
    quote:
      "Effective June 10: Redis TTL caching is prohibited on all order, checkout, and ledger summary endpoints. Teams must use read-replica covering indexes or explicit event-driven invalidation.",
    relevance_reason:
      "Active June governance rule directly governs Project Beta's /orders/summary endpoint.",
    actionable_takeaway:
      "Ensure any optimization PR for /orders/summary complies with ADR-042 before architecture sign-off.",
    similarity_score: 0.92,
    people: ["Elena Rostova", "Maya Lin", "Marcus Vance"],
    tags: ["adr-042", "reversal", "orders"],
    stance: "cautions",
  },
];

export interface DemoIngestPreset {
  id: string;
  label: string;
  title: string;
  project: string;
  source_type: SourceType;
  content: string;
}

export const DEMO_INGEST_PRESETS: DemoIngestPreset[] = [
  {
    id: "preset-alpha",
    label: "1. Project Alpha — Redis caching solution",
    title: "alpha_db_retro_mar.txt",
    project: "Project Alpha",
    source_type: "meeting",
    content: `Project Alpha Post-Incident Retro - March 14, 2026
Participants: Maya Lin, Devon Brooks

PROBLEM: Our /catalog/summary endpoint spiked to 1,420ms p99 at 1,800 RPS because each summary request ran three unindexed aggregate joins on the primary DB.

SOLUTION: Adding a Redis read-through cache with a 90s TTL in front of /catalog/summary dropped p99 latency from 1,420ms down to 48ms and cut primary DB CPU by 68%.`,
  },
  {
    id: "preset-gamma",
    label: "2. Project Gamma — caching consistency warning",
    title: "gamma_arch_review_may.md",
    project: "Project Gamma",
    source_type: "doc",
    content: `Project Gamma Architecture Review - May 19, 2026
Participants: Arjun Patel, Elena Rostova

WARNING: We explicitly rejected Redis caching for /ledger/summary: even a 30s TTL caused stale order totals after partial refunds and triggered double-settlement disputes.

LESSON: Moving summary aggregations to the Postgres read replica with a composite (tenant_id, created_at) covering index gave us 65ms p99 without cache invalidation drift.`,
  },
  {
    id: "preset-beta",
    label: "3. Project Beta — slow /orders/summary API",
    title: "beta_orders_perf_postmortem.md",
    project: "Project Beta",
    source_type: "report",
    content: `Project Beta Engineering Sync - June 18, 2026
Participants: Liam Chen, Sofia Alvarez

PROBLEM: During evening peak checkout traffic (2,100 RPS), GET /orders/summary degraded to 2,340ms p99 and triggered primary Postgres CPU alerts at 94%.

DECISION: Before deploying a quick 90-second Redis cache similar to Project Alpha, the team will run a 48-hour benchmark using a read-replica covering index on (customer_id, updated_at) to avoid stale order totals after refunds.`,
  },
  {
    id: "preset-reversal",
    label: "4. March-to-June decision reversal",
    title: "platform_adr_042_jun.md",
    project: "Platform Core",
    source_type: "doc",
    content: `Platform Core Architecture Decision Record ADR-042 - June 10, 2026
Participants: Elena Rostova, Maya Lin, Marcus Vance

DECISION: Effective June 10: Redis TTL caching is prohibited on all order, checkout, and ledger summary endpoints. Teams must use read-replica covering indexes or explicit event-driven invalidation.

LESSON: Performance fixes validated on read-mostly catalog endpoints (Project Alpha) cannot be copied blindly to transactional billing or order summaries.`,
  },
  {
    id: "preset-sla",
    label: "5. SLA/token specification conflict",
    title: "sla_gateway_addendum_may.md",
    project: "Platform Core",
    source_type: "email",
    content: `Security & Ops Audit Follow-up - May 28, 2026
Participants: Marcus Vance, Elena Rostova

DECISION: Approved May 28: Production checkout and auth gateways must meet a 99.99% uptime SLA (<4.3 min monthly downtime), superseding February's 99.9% baseline.

WARNING: Gateway services claiming 99.99% uptime SLA must verify Redis JTI fallback behavior so 500ms revocation checks do not fail open.`,
  },
];

export const SAMPLE_INGEST_DOC = DEMO_INGEST_PRESETS[2];
export const SAMPLE_SUPERSEDE_DOC = DEMO_INGEST_PRESETS[3];

export function cardToCitation(card: MemoryCard): Citation {
  return {
    card_id: card.id,
    source_document: card.source_document,
    project: card.project,
    date: card.date,
    type: card.type,
    quote: card.quote,
    summary: card.summary,
    people: card.people,
    tags: card.tags,
    confidence: card.confidence,
  };
}

function detectProject(text: string, fallback = "Project Beta"): string {
  const lower = text.toLowerCase();
  if (lower.includes("project alpha") || lower.includes("alpha"))
    return "Project Alpha";
  if (lower.includes("project gamma") || lower.includes("gamma"))
    return "Project Gamma";
  if (lower.includes("project beta") || lower.includes("beta"))
    return "Project Beta";
  if (lower.includes("platform")) return "Platform Core";
  return fallback;
}

function extractPeople(text: string): string[] {
  const known = [
    "Maya Lin",
    "Devon Brooks",
    "Arjun Patel",
    "Elena Rostova",
    "Liam Chen",
    "Sofia Alvarez",
    "Marcus Vance",
  ];
  const found = known.filter((name) =>
    text.toLowerCase().includes(name.toLowerCase())
  );
  return found.length > 0 ? found : ["Engineering Team"];
}

function extractTags(text: string): string[] {
  const candidates = [
    "redis",
    "caching",
    "postgres",
    "latency",
    "orders",
    "summary-api",
    "read-replica",
    "data-consistency",
    "refunds",
    "adr-042",
    "jwt",
    "auth",
    "sla",
  ];
  const lower = text.toLowerCase();
  const matched = candidates.filter(
    (tag) => lower.includes(tag.replace("-", " ")) || lower.includes(tag)
  );
  return matched.length > 0 ? matched.slice(0, 5) : ["architecture", "memory"];
}

export async function simulateMockIngest(
  payload: IngestRequest
): Promise<IngestResponse> {
  await new Promise((r) => setTimeout(r, 420));

  const lines = payload.content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 18);

  const project = payload.project || detectProject(payload.content);
  const people = extractPeople(payload.content);
  const tags = extractTags(payload.content);
  const today = payload.date || "2026-06-18";
  const docName = payload.title.trim() || "untitled_memory_note.txt";

  const cards: MemoryCard[] = [];
  const typePrefixes: Array<{ prefix: RegExp; type: MemoryCardType }> = [
    { prefix: /^(DECISION|DECIDED)\s*[:\-]\s*/i, type: "DECISION" },
    { prefix: /^(PROBLEM|ISSUE|INCIDENT)\s*[:\-]\s*/i, type: "PROBLEM" },
    { prefix: /^(SOLUTION|FIX|MITIGATION)\s*[:\-]\s*/i, type: "SOLUTION" },
    { prefix: /^(LESSON|TAKEAWAY)\s*[:\-]\s*/i, type: "LESSON" },
    { prefix: /^(WARNING|RISK|ALERT)\s*[:\-]\s*/i, type: "WARNING" },
    {
      prefix: /^(PROJECT_UPDATE|UPDATE|STATUS)\s*[:\-]\s*/i,
      type: "PROJECT_UPDATE",
    },
    { prefix: /^(EVENT|MILESTONE|REVIEW)\s*[:\-]\s*/i, type: "EVENT" },
  ];

  lines.forEach((line, idx) => {
    for (const { prefix, type } of typePrefixes) {
      if (prefix.test(line)) {
        const cleaned = line.replace(prefix, "").trim();
        cards.push({
          id: `ingested-${Date.now()}-${idx}`,
          type,
          title: `${project}: ${cleaned.slice(0, 64)}${
            cleaned.length > 64 ? "..." : ""
          }`,
          summary: cleaned,
          quote: line,
          project,
          date: today,
          people,
          tags,
          source_document: docName,
          source_type: payload.source_type,
          confidence: 0.94,
          version: "v1",
          status: type === "WARNING" ? "Disputed" : "Active",
        });
        return;
      }
    }
  });

  if (cards.length === 0) {
    const fallbackSentences = payload.content
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 15)
      .slice(0, 4);

    const fallbackTypes: MemoryCardType[] = [
      "PROBLEM",
      "DECISION",
      "SOLUTION",
      "LESSON",
    ];

    (fallbackSentences.length > 0
      ? fallbackSentences
      : [payload.content.trim()]
    )
      .slice(0, 4)
      .forEach((sentence, idx) => {
        const lower = sentence.toLowerCase();
        let inferredType: MemoryCardType =
          fallbackTypes[idx % fallbackTypes.length];
        if (
          lower.includes("decid") ||
          lower.includes("reject") ||
          lower.includes("approv")
        ) {
          inferredType = "DECISION";
        } else if (
          lower.includes("warn") ||
          lower.includes("risk") ||
          lower.includes("stale")
        ) {
          inferredType = "WARNING";
        } else if (
          lower.includes("slow") ||
          lower.includes("fail") ||
          lower.includes("spike") ||
          lower.includes("error")
        ) {
          inferredType = "PROBLEM";
        } else if (
          lower.includes("fix") ||
          lower.includes("cache") ||
          lower.includes("index") ||
          lower.includes("resolv")
        ) {
          inferredType = "SOLUTION";
        } else if (
          lower.includes("learn") ||
          lower.includes("lesson") ||
          lower.includes("avoid")
        ) {
          inferredType = "LESSON";
        }

        cards.push({
          id: `ingested-${Date.now()}-${idx}`,
          type: inferredType,
          title: `${project}: ${sentence.slice(0, 62)}${
            sentence.length > 62 ? "..." : ""
          }`,
          summary: sentence,
          quote: sentence,
          project,
          date: today,
          people,
          tags,
          source_document: docName,
          source_type: payload.source_type,
          confidence: 0.9,
          version: "v1",
          status: inferredType === "WARNING" ? "Disputed" : "Active",
        });
      });
  }

  return {
    document_id: `doc-${Date.now()}`,
    title: docName,
    source_type: payload.source_type,
    cards,
    message: `Extracted ${cards.length} structured memory card(s) from ${docName}.`,
  };
}

export async function simulateMockRadar(
  payload: EchoRadarRequest
): Promise<EchoRadarResponse> {
  await new Promise((r) => setTimeout(r, 360));
  const lower = payload.context.toLowerCase();

  const isCachingOrSummaryOrBeta =
    lower.includes("order") ||
    lower.includes("summary") ||
    lower.includes("redis") ||
    lower.includes("cache") ||
    lower.includes("caching") ||
    lower.includes("beta") ||
    lower.includes("latency") ||
    lower.includes("slow") ||
    lower.includes("traffic") ||
    lower.includes("replica");

  if (isCachingOrSummaryOrBeta) {
    return {
      query_context: payload.context,
      matches: BETA_RADAR_MATCHES,
      collisions: [ALPHA_GAMMA_COLLISION],
      has_collision: true,
    };
  }

  if (
    lower.includes("jwt") ||
    lower.includes("auth") ||
    lower.includes("token") ||
    lower.includes("session") ||
    lower.includes("sla")
  ) {
    return {
      query_context: payload.context,
      matches: [
        {
          id: "rad-sla-addendum",
          card_id: "card-sla-addendum",
          source_document: "sla_gateway_addendum_may.md",
          project: "Platform Core",
          date: "2026-05-28",
          type: "DECISION",
          title: "Approved 99.99% Uptime SLA Addendum (supersedes 99.9%)",
          quote:
            "Approved May 28: Production checkout and auth gateways must meet a 99.99% uptime SLA (<4.3 min monthly downtime), superseding February's 99.9% baseline.",
          relevance_reason:
            "May SLA addendum and April security audit supersede the February 99.9% / 15-min stateless JWT specification.",
          actionable_takeaway:
            "Verify Redis JTI revocation fallback behavior so <500ms revocation checks do not violate the 99.99% availability target.",
          similarity_score: 0.94,
          people: ["Elena Rostova", "Marcus Vance"],
          tags: ["sla", "jwt", "auth", "security"],
          stance: "cautions",
        },
      ],
      collisions: [],
      has_collision: false,
    };
  }

  return {
    query_context: payload.context,
    matches: BETA_RADAR_MATCHES.slice(0, 2),
    collisions: [ALPHA_GAMMA_COLLISION],
    has_collision: true,
  };
}

export async function simulateMockAsk(
  payload: AskRequest
): Promise<AskResponse> {
  await new Promise((r) => setTimeout(r, 400));
  const sessionId =
    payload.session_id || `sess-${Math.random().toString(36).slice(2, 8)}`;
  const lower = payload.question.toLowerCase();

  // 6. Insufficient evidence questions
  if (
    lower.includes("missing") ||
    lower.includes("kubernetes") ||
    lower.includes("gpu") ||
    lower.includes("budget") ||
    lower.includes("q4") ||
    lower.includes("vendor") ||
    lower.includes("dr ") ||
    lower.includes("rpo") ||
    lower.includes("unknown")
  ) {
    return {
      session_id: sessionId,
      status: "Insufficient evidence",
      answer:
        "Not found in organizational memory. Your organization has no indexed documentation covering Q4 vendor SLA penalties, Q4 Kubernetes GPU budgets, Project Beta disaster recovery RPO targets, or Beta's exact PgBouncer pool_size/query_wait_timeout thresholds.",
      citations: [],
      follow_ups: [
        "Which SLA value is supported by the latest approved document?",
        "Does the historical experience from Alpha apply to Beta?",
      ],
    };
  }

  // 5. Conflicting SLA / Token specifications
  if (
    lower.includes("sla") ||
    lower.includes("jwt") ||
    lower.includes("token") ||
    lower.includes("approved")
  ) {
    return {
      session_id: sessionId,
      status: "Supported",
      answer:
        "The latest approved specification mandates a 99.99% uptime SLA (<4.3 minutes monthly downtime) for production checkout and auth gateways, superseding February's 99.9% baseline. In addition, April's security audit tightened JWT lifetimes from 15 minutes to 5 minutes with a <500ms Redis JTI revocation check.",
      citations: [
        cardToCitation(MOCK_MEMORY_CARDS[12]),
        cardToCitation(MOCK_MEMORY_CARDS[11]),
        cardToCitation(MOCK_MEMORY_CARDS[10]),
      ],
      follow_ups: [
        "What changed in the March decision by June?",
        "What information is missing about Project Beta's DR & PgBouncer limits?",
      ],
    };
  }

  // 1. How did Project Alpha address API latency?
  if (
    lower.includes("alpha") &&
    !lower.includes("beta") &&
    !lower.includes("apply")
  ) {
    return {
      session_id: sessionId,
      status: "Supported",
      answer:
        "In March 2026, Project Alpha resolved a 1,420ms p99 latency spike on /catalog/summary (caused by three unindexed aggregate joins at 1,800 RPS) by deploying a 90-second Redis read-through cache, cutting p99 latency to 48ms and reducing primary DB CPU by 68%.",
      citations: [
        cardToCitation(MOCK_MEMORY_CARDS[0]),
        cardToCitation(MOCK_MEMORY_CARDS[1]),
      ],
      follow_ups: [
        "Does the historical experience from Alpha apply to Beta?",
        "What risks did Project Gamma identify with caching?",
      ],
    };
  }

  // 2. What risks did Project Gamma identify with caching?
  if (
    lower.includes("gamma") ||
    lower.includes("risk") ||
    lower.includes("billing") ||
    lower.includes("precaution")
  ) {
    return {
      session_id: sessionId,
      status: "Supported",
      answer:
        "In May 2026, Project Gamma rejected Redis caching on /ledger/summary because even a 30-second TTL served stale order totals immediately after partial refunds and triggered double-settlement disputes. They instead moved summary aggregations onto a Postgres read replica with a composite covering index, achieving 65ms p99 without cache invalidation drift.",
      citations: [
        cardToCitation(MOCK_MEMORY_CARDS[4]),
        cardToCitation(MOCK_MEMORY_CARDS[5]),
      ],
      follow_ups: [
        "Does the historical experience from Alpha apply to Beta?",
        "What changed in the March decision by June?",
      ],
    };
  }

  // 4. What changed in the March decision by June?
  if (
    lower.includes("march") ||
    lower.includes("june") ||
    lower.includes("changed")
  ) {
    return {
      session_id: sessionId,
      status: "Supported",
      answer:
        "Between March and June 2026, Platform Core reversed Project Alpha's broad 90-second Redis caching recommendation. On June 10, ADR-042 formally prohibited Redis TTL caching on all order, checkout, and ledger summary endpoints after Project Gamma proved stale-refund race conditions, requiring Postgres read-replica covering indexes instead.",
      citations: [
        cardToCitation(MOCK_MEMORY_CARDS[1]),
        cardToCitation(MOCK_MEMORY_CARDS[4]),
        cardToCitation(MOCK_MEMORY_CARDS[6]),
      ],
      follow_ups: [
        "Does the historical experience from Alpha apply to Beta?",
        "Which SLA value is supported by the latest approved document?",
      ],
    };
  }

  // Partial evidence scenario: PgBouncer saturation
  if (
    lower.includes("pgbouncer") ||
    lower.includes("pool") ||
    lower.includes("partially")
  ) {
    return {
      session_id: sessionId,
      status: "Partially supported",
      answer:
        "Organizational memory confirms that unindexed summary joins saturated PgBouncer connection pools (100/100 connections) in both Project Alpha and Project Beta checkout incidents. However, exact PgBouncer pool_size and query_wait_timeout configuration limits for Beta's cluster are not yet documented.",
      citations: [
        cardToCitation(MOCK_MEMORY_CARDS[2]),
        cardToCitation(MOCK_MEMORY_CARDS[9]),
      ],
      follow_ups: [
        "What information is missing about Project Beta's DR & PgBouncer limits?",
        "Does the historical experience from Alpha apply to Beta?",
      ],
    };
  }

  // 3. Default / Does the historical experience from Alpha apply to Beta?
  return {
    session_id: sessionId,
    status: "Supported",
    answer:
      "Only partially—Project Alpha's 90-second Redis cache cannot be copied directly to Project Beta's /orders/summary endpoint. While Alpha solved /catalog/summary latency with Redis in March, Project Gamma proved in May that even a 30s TTL causes stale order totals after partial refunds, and June's ADR-042 banned TTL caching on order summaries. Project Beta subsequently verified that routing /orders/summary to a Postgres read replica with a composite covering index dropped p99 from 2,340ms to 54ms safely.",
    citations: [
      cardToCitation(MOCK_MEMORY_CARDS[1]),
      cardToCitation(MOCK_MEMORY_CARDS[4]),
      cardToCitation(MOCK_MEMORY_CARDS[6]),
      cardToCitation(MOCK_MEMORY_CARDS[8]),
    ],
    follow_ups: [
      "What changed in the March decision by June?",
      "Which SLA value is supported by the latest approved document?",
      "What information is missing about Project Beta's DR & PgBouncer limits?",
    ],
  };
}

export async function simulateMockFeedback(rating: string): Promise<string> {
  await new Promise((r) => setTimeout(r, 220));
  if (rating === "outdated") {
    return "Marked outdated — answer confidence lowered for review";
  }
  if (rating === "wrong") {
    return "Flagged wrong — memory card marked for verification";
  }
  return "Memory adapted — helpful citation weight boosted";
}
