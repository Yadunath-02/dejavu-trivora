export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ||
  process.env.NEXT_PUBLIC_API_BASE_URL ||
  "http://localhost:8000";

export type SourceType = "meeting" | "report" | "email" | "doc";

export type MemoryCardType =
  | "DECISION"
  | "PROBLEM"
  | "SOLUTION"
  | "LESSON"
  | "WARNING"
  | "PROJECT_UPDATE"
  | "EVENT";

export type MemoryCardStatus = "Active" | "Superseded" | "Disputed";

export type AnswerStatus =
  | "Supported"
  | "Partially supported"
  | "Insufficient evidence";

export type FeedbackRating = "helpful" | "outdated" | "wrong";

export type EvolutionRelationType = "UPDATE" | "CONTRADICTION" | "DUPLICATE";

export interface MemoryCard {
  id: string;
  type: MemoryCardType;
  title: string;
  summary: string;
  quote: string;
  project: string;
  date: string;
  people: string[];
  tags: string[];
  source_document: string;
  source_type?: SourceType;
  confidence?: number;
  version?: string;
  status?: MemoryCardStatus;
}

export interface Citation {
  card_id: string;
  source_document: string;
  project: string;
  date: string;
  type: MemoryCardType;
  quote: string;
  summary?: string;
  people?: string[];
  tags?: string[];
  confidence?: number;
}

export interface RadarMatch {
  id: string;
  card_id?: string;
  source_document: string;
  project: string;
  date: string;
  type: MemoryCardType;
  title?: string;
  quote: string;
  relevance_reason: string;
  actionable_takeaway: string;
  similarity_score?: number;
  people?: string[];
  tags?: string[];
  stance?: "supports" | "cautions" | "contradicts";
}

export interface MemoryCollision {
  id: string;
  title: string;
  summary: string;
  severity: "high" | "critical";
  side_a: {
    project: string;
    source_document: string;
    date: string;
    claim: string;
    quote: string;
    card_id?: string;
  };
  side_b: {
    project: string;
    source_document: string;
    date: string;
    claim: string;
    quote: string;
    card_id?: string;
  };
  recommendation: string;
}

export interface IngestRequest {
  title: string;
  source_type: SourceType;
  content: string;
  project?: string;
  date?: string;
}

export interface IngestResponse {
  document_id: string;
  title: string;
  source_type: SourceType;
  cards: MemoryCard[];
  message?: string;
}

export interface AskRequest {
  question: string;
  session_id?: string;
}

export interface AskResponse {
  session_id: string;
  answer: string;
  status: AnswerStatus;
  citations: Citation[];
  follow_ups?: string[];
}

export interface EchoRadarRequest {
  context: string;
  project?: string;
}

export interface EchoRadarResponse {
  query_context: string;
  matches: RadarMatch[];
  collisions: MemoryCollision[];
  has_collision: boolean;
}

export interface TimelineEntry {
  id: string;
  topic: string;
  project: string;
  relation_type: EvolutionRelationType;
  version_from: string;
  version_to: string;
  old_claim: {
    claim: string;
    quote: string;
    date: string;
    source_document: string;
    project?: string;
    people?: string[];
  };
  new_claim: {
    claim: string;
    quote: string;
    date: string;
    source_document: string;
    project?: string;
    people?: string[];
  };
  delta_summary: string;
}

export interface TimelineResponse {
  entries: TimelineEntry[];
}

export interface FeedbackRequest {
  target_id: string;
  target_type: "answer" | "radar_match" | "card";
  rating: FeedbackRating;
  session_id?: string;
  comment?: string;
}

export interface FeedbackResponse {
  ok: boolean;
  message: string;
  adapted: boolean;
}

export interface HealthResponse {
  status: "ok" | "degraded" | "offline";
  radar_active: boolean;
  version?: string;
  latency_ms?: number;
}

async function apiFetch<T>(
  path: string,
  options?: RequestInit
): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      ...(options?.headers || {}),
    },
  });

  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const errBody = await res.json();
      detail = errBody?.detail || errBody?.message || detail;
    } catch {
      // ignore non-JSON error body
    }
    throw new Error(detail);
  }

  return (await res.json()) as T;
}

export async function checkHealth(): Promise<HealthResponse> {
  const start = performance.now();
  try {
    const res = await fetch(`${API_BASE_URL}/health`, {
      method: "GET",
      cache: "no-store",
    });
    const latency_ms = Math.round(performance.now() - start);
    if (!res.ok) {
      return { status: "degraded", radar_active: false, latency_ms };
    }
    const data = await res.json().catch(() => ({}));
    return {
      status: "ok",
      radar_active: data.radar_active ?? true,
      version: data.version,
      latency_ms,
    };
  } catch {
    return { status: "offline", radar_active: false };
  }
}

export async function ingestDocument(
  payload: IngestRequest,
  mockMode: boolean
): Promise<IngestResponse> {
  if (mockMode) {
    const { simulateMockIngest } = await import("./mockData");
    return simulateMockIngest(payload);
  }
  const raw = await apiFetch<{
    document_id: string;
    title: string;
    cards?: Array<Record<string, unknown>>;
    message?: string;
  }>("/ingest/text", {
    method: "POST",
    body: JSON.stringify({
      title: payload.title,
      source_type: payload.source_type,
      text: payload.content,
      project: payload.project,
    }),
  });
  return {
    document_id: raw.document_id,
    title: raw.title,
    source_type: payload.source_type,
    message: raw.message,
    cards: (raw.cards || []).map((c, idx) => ({
      id: String(c.id || `card-${idx}`),
      type: (String(c.type || "DECISION").toUpperCase() as MemoryCardType) || "DECISION",
      title: String(c.title || payload.title),
      summary: String(c.summary || ""),
      quote: String(c.source_quote || c.quote || ""),
      project: String(c.project || payload.project || "General"),
      date: String(c.card_date || c.date || new Date().toISOString().slice(0, 10)),
      people: Array.isArray(c.people) ? c.people.map(String) : [],
      tags: Array.isArray(c.tags) ? c.tags.map(String) : [],
      source_document: String(c.source_document || payload.title),
      source_type: payload.source_type,
    })),
  };
}

export async function askMemory(
  payload: AskRequest,
  mockMode: boolean
): Promise<AskResponse> {
  if (mockMode) {
    const { simulateMockAsk } = await import("./mockData");
    return simulateMockAsk(payload);
  }
  const raw = await apiFetch<{
    session_id?: string;
    answer: string;
    evidence_status?: string;
    citations?: Array<{
      ref?: number;
      doc_title?: string;
      quote?: string;
      full_text?: string;
      similarity?: number;
      chunk_id?: string;
    }>;
    suggested_followups?: string[];
  }>("/qa", {
    method: "POST",
    body: JSON.stringify({
      question: payload.question,
      session_id: payload.session_id || "default",
    }),
  });

  const statusMap: Record<string, AnswerStatus> = {
    sufficient: "Supported",
    partial: "Partially supported",
    insufficient: "Insufficient evidence",
  };

  return {
    session_id: raw.session_id || payload.session_id || "default",
    answer: raw.answer,
    status: statusMap[raw.evidence_status || "insufficient"] || "Insufficient evidence",
    citations: (raw.citations || []).map((c, idx) => ({
      card_id: c.chunk_id || `cit-${c.ref ?? idx}`,
      source_document: c.doc_title || "Unknown Document",
      project: "Workspace",
      date: "",
      type: "DECISION",
      quote: c.quote || "",
      summary: c.full_text || "",
      confidence: c.similarity,
    })),
    follow_ups: raw.suggested_followups || [],
  };
}

export async function runEchoRadar(
  payload: EchoRadarRequest,
  mockMode: boolean
): Promise<EchoRadarResponse> {
  if (mockMode) {
    const { simulateMockRadar } = await import("./mockData");
    return simulateMockRadar(payload);
  }
  const raw = await apiFetch<{
    summary?: string;
    alerts?: Array<{
      severity?: string;
      title?: string;
      detail?: string;
      relevance_reason?: string;
      card_title?: string;
      source_quote?: string;
    }>;
  }>("/radar", {
    method: "POST",
    body: JSON.stringify({
      context_text: payload.context,
      project: payload.project,
    }),
  });

  const alerts = raw.alerts || [];
  const matches: RadarMatch[] = alerts.map((a, idx) => ({
    id: `radar-${idx}`,
    source_document: a.card_title || "Workspace Memory",
    project: payload.project || "Workspace",
    date: "",
    type: a.severity === "collision" ? "WARNING" : "LESSON",
    title: a.title,
    quote: a.source_quote || a.detail || "",
    relevance_reason: a.relevance_reason || a.detail || "",
    actionable_takeaway: a.detail || "",
    stance:
      a.severity === "collision"
        ? "contradicts"
        : a.severity === "warning"
        ? "cautions"
        : "supports",
  }));

  const collisions: MemoryCollision[] = alerts
    .filter((a) => a.severity === "collision")
    .map((a, idx) => ({
      id: `collision-${idx}`,
      title: a.title || "Memory Collision Detected",
      summary: a.detail || "",
      severity: "high",
      side_a: {
        project: payload.project || "Current Context",
        source_document: "Active Context",
        date: "",
        claim: payload.context,
        quote: payload.context,
      },
      side_b: {
        project: payload.project || "Workspace",
        source_document: a.card_title || "Prior Record",
        date: "",
        claim: a.detail || "",
        quote: a.source_quote || a.detail || "",
      },
      recommendation: a.relevance_reason || a.detail || "",
    }));

  return {
    query_context: payload.context,
    matches,
    collisions,
    has_collision: collisions.length > 0,
  };
}

export async function getTimeline(mockMode: boolean): Promise<TimelineResponse> {
  if (mockMode) {
    const { MOCK_TIMELINE } = await import("./mockData");
    return new Promise((resolve) =>
      setTimeout(() => resolve({ entries: MOCK_TIMELINE }), 250)
    );
  }
  const raw = await apiFetch<TimelineResponse | TimelineEntry[]>("/timeline", {
    method: "GET",
  });
  if (Array.isArray(raw)) {
    return { entries: raw };
  }
  return raw;
}

export async function submitFeedback(
  payload: FeedbackRequest,
  mockMode: boolean
): Promise<FeedbackResponse> {
  if (mockMode) {
    return new Promise((resolve) =>
      setTimeout(
        () =>
          resolve({
            ok: true,
            message: "Memory adapted",
            adapted: true,
          }),
        200
      )
    );
  }
  return apiFetch<FeedbackResponse>("/feedback", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}


export interface IntegrationConnector {
  provider: string;
  display_name: string;
  category: string;
  connected: boolean;
  status: "connected" | "disconnected";
  masked_key: string | null;
  synced_records: number;
  last_synced_at: string | null;
}

export interface IntegrationsStatusResponse {
  connected_count: number;
  total_synced: number;
  open_alerts: number;
  connectors: IntegrationConnector[];
}

export async function getIntegrationsStatus(): Promise<IntegrationsStatusResponse> {
  return apiFetch<IntegrationsStatusResponse>("/integrations/status", {
    method: "GET",
  });
}

export async function connectIntegration(
  provider: string,
  apiKey: string
): Promise<IntegrationConnector> {
  return apiFetch<IntegrationConnector>(`/integrations/${provider}/connect`, {
    method: "POST",
    body: JSON.stringify({ api_key: apiKey }),
  });
}

export async function disconnectIntegration(
  provider: string
): Promise<IntegrationConnector> {
  return apiFetch<IntegrationConnector>(`/integrations/${provider}/disconnect`, {
    method: "POST",
  });
}

export async function syncIntegration(
  provider: string
): Promise<{ synced_records?: number; status?: string; detail?: string }> {
  return apiFetch<{ synced_records?: number; status?: string; detail?: string }>(
    `/integrations/${provider}/sync`,
    { method: "POST" }
  );
}
