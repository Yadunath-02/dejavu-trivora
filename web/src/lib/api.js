const API_BASE = (import.meta.env.VITE_API_URL || "http://127.0.0.1:8000").replace(/\/+$/, "");
const REQUEST_TIMEOUT_MS = 90000;
const SLOW_THRESHOLD_MS = 5000;

/**
 * Convert a raw similarity score (0..1 or 0..100) into a clean integer percentage (0..100).
 */
export function normalizeSimilarityPct(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  const pct = num <= 1 ? num * 100 : num;
  return Math.max(0, Math.min(100, Math.round(pct)));
}

function cleanFilterValue(value) {
  const str = String(value ?? "").trim();
  if (!str) return null;
  const lower = str.toLowerCase();
  if (lower === "all" || lower === "all projects") return null;
  return str;
}

function parseErrorDetail(payload, status) {
  if (!payload) return `Unable to complete request (${status}).`;
  if (typeof payload === "string") return payload;
  if (typeof payload === "object") {
    const detail = payload.detail;
    if (typeof detail === "string" && detail.trim()) {
      return detail.trim();
    }
    if (Array.isArray(detail) && detail.length > 0) {
      const msgs = detail
        .map((item) => {
          if (typeof item === "string") return item;
          if (item && typeof item === "object") {
            const loc = Array.isArray(item.loc)
              ? item.loc.filter((p) => p !== "body").join(".")
              : "";
            const msg = item.msg || "Invalid input";
            return loc ? `${loc}: ${msg}` : msg;
          }
          return null;
        })
        .filter(Boolean);
      if (msgs.length > 0) return msgs.join("; ");
    }
  }
  return `Unable to complete request (${status}).`;
}

async function request(path, options = {}, { onSlow, retryOnTransient = false } = {}) {
  const maxAttempts = retryOnTransient ? 2 : 1;
  let attempt = 0;

  while (attempt < maxAttempts) {
    attempt += 1;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    const slowTimerId = onSlow ? setTimeout(() => onSlow(true), SLOW_THRESHOLD_MS) : null;

    try {
      const response = await fetch(`${API_BASE}${path}`, {
        credentials: "include",
        ...options,
        signal: controller.signal,
      });

      const contentType = response.headers.get("content-type") || "";
      let payload = null;
      if (contentType.includes("application/json")) {
        payload = await response.json();
      } else {
        const text = await response.text();
        payload = text ? { detail: text } : null;
      }

      if (!response.ok) {
        if (retryOnTransient && attempt < maxAttempts && [502, 503, 504].includes(response.status)) {
          await new Promise((r) => setTimeout(r, 800));
          continue;
        }
        throw new Error(parseErrorDetail(payload, response.status));
      }

      return payload;
    } catch (err) {
      if (err && err.name === "AbortError") {
        throw new Error("This request took longer than expected. Please try again.");
      }
      if (err instanceof TypeError) {
        if (retryOnTransient && attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, 800));
          continue;
        }
        throw new Error("Workspace is syncing or unreachable right now. Please try again.");
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
      if (slowTimerId) clearTimeout(slowTimerId);
    }
  }
}

function normalizeCard(card) {
  if (!card || typeof card !== "object") return null;
  return {
    ...card,
    id: card.id ? String(card.id) : "",
    type: String(card.type || "decision").toLowerCase(),
    title: String(card.title || "Untitled Card"),
    summary: String(card.summary || ""),
    reasoning: String(card.reasoning || ""),
    solution: String(card.solution || ""),
    people: Array.isArray(card.people) ? card.people.filter(Boolean) : [],
    project: card.project ? String(card.project) : "",
    card_date: card.card_date ? String(card.card_date) : "",
    status: String(card.status || "active").toLowerCase(),
    source_quote: String(card.source_quote || ""),
    source_document_title: String(card.source_document_title || ""),
    source_provider: String(card.source_provider || "manual"),
    source_url: card.source_url ? String(card.source_url) : "",
    event_timestamp: card.event_timestamp ? String(card.event_timestamp) : "",
    conflict_count: Number(card.conflict_count || 0),
    has_conflict: Boolean(card.has_conflict),
    similarityPct:
      card.similarity !== undefined && card.similarity !== null
        ? normalizeSimilarityPct(card.similarity)
        : null,
  };
}

function normalizeIngestResponse(data) {
  const obj = data && typeof data === "object" ? data : {};
  const cards = Array.isArray(obj.cards) ? obj.cards.map(normalizeCard).filter(Boolean) : [];
  const collisions = Array.isArray(obj.collisions)
    ? obj.collisions.map((c) => ({
        relation_type: String(c?.relation_type || "relates_to").toLowerCase(),
        explanation: String(c?.explanation || ""),
        source_card_id: c?.source_card_id ? String(c.source_card_id) : "",
        source_card_title: String(c?.source_card_title || ""),
        source_quote: String(c?.source_quote || ""),
        target_card_id: c?.target_card_id ? String(c.target_card_id) : "",
        target_card_title: String(c?.target_card_title || ""),
        target_quote: String(c?.target_quote || ""),
        similarityPct: normalizeSimilarityPct(c?.similarity),
      }))
    : [];

  return {
    document_id: String(obj.document_id || ""),
    title: String(obj.title || "Untitled Document"),
    chunks_created: Number(obj.chunks_created || 0),
    cards_created: Number(obj.cards_created ?? cards.length),
    cards,
    links_created: Number(obj.links_created || 0),
    collisions,
    duplicate_skipped: Boolean(obj.duplicate_skipped),
    message: String(obj.message || ""),
  };
}

export async function fetchStats() {
  const data = await request("/stats", {}, { retryOnTransient: true });
  const obj = data && typeof data === "object" ? data : {};
  return {
    documents: Number(obj.documents || 0),
    chunks: Number(obj.chunks || 0),
    memory_cards: Number(obj.memory_cards || 0),
    conflicts: Number(obj.conflicts || 0),
  };
}

export async function fetchDocuments({ source_provider } = {}) {
  const params = new URLSearchParams();
  const cleanProvider = cleanFilterValue(source_provider);
  if (cleanProvider) params.set("source_provider", cleanProvider);
  const qs = params.toString();
  const data = await request(`/documents${qs ? `?${qs}` : ""}`, {}, { retryOnTransient: true });
  const list = Array.isArray(data) ? data : Array.isArray(data?.documents) ? data.documents : [];
  return list.map((doc) => ({
    id: String(doc?.id || ""),
    title: String(doc?.title || "Untitled Document"),
    project: doc?.project ? String(doc.project) : "",
    source_type: String(doc?.source_type || "document"),
    source_provider: String(doc?.source_provider || "manual"),
    source_url: doc?.source_url ? String(doc.source_url) : "",
    uploaded_at: doc?.uploaded_at ? String(doc.uploaded_at) : "",
    chunk_count: Number(doc?.chunk_count || 0),
    card_count: Number(doc?.card_count || 0),
  }));
}

export async function fetchCards({ project, card_type, status, source_provider } = {}) {
  const params = new URLSearchParams();
  const cleanProject = cleanFilterValue(project);
  const cleanType = cleanFilterValue(card_type);
  const cleanStatus = cleanFilterValue(status);
  const cleanProvider = cleanFilterValue(source_provider);

  if (cleanProject) params.set("project", cleanProject);
  if (cleanType) params.set("card_type", cleanType);
  if (cleanStatus) params.set("status", cleanStatus);
  if (cleanProvider) params.set("source_provider", cleanProvider);

  const qs = params.toString();
  const data = await request(`/cards${qs ? `?${qs}` : ""}`, {}, { retryOnTransient: true });
  const list = Array.isArray(data) ? data : Array.isArray(data?.cards) ? data.cards : [];
  return list.map(normalizeCard).filter(Boolean);
}

export async function fetchTimeline(project, source_provider) {
  const params = new URLSearchParams();
  const cleanProject = cleanFilterValue(project);
  const cleanProvider = cleanFilterValue(source_provider);
  if (cleanProject) params.set("project", cleanProject);
  if (cleanProvider) params.set("source_provider", cleanProvider);
  const qs = params.toString();
  const data = await request(`/timeline${qs ? `?${qs}` : ""}`, {}, { retryOnTransient: true });
  const obj = data && typeof data === "object" ? data : {};
  return {
    events: Array.isArray(obj.events) ? obj.events : [],
    links: Array.isArray(obj.links) ? obj.links : [],
    counts: obj.counts && typeof obj.counts === "object" ? obj.counts : {},
  };
}

export async function askDejaVu({ question, session_id, project, source_provider }, callbacks = {}) {
  const cleanProject = cleanFilterValue(project);
  const cleanProvider = cleanFilterValue(source_provider);
  const data = await request(
    "/qa",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        question: String(question || "").trim(),
        session_id: String(session_id || "default"),
        ...(cleanProject ? { project: cleanProject } : {}),
        ...(cleanProvider ? { source_provider: cleanProvider } : {}),
      }),
    },
    callbacks
  );

  const obj = data && typeof data === "object" ? data : {};
  const citations = Array.isArray(obj.citations)
    ? obj.citations.map((c, idx) => ({
        ref: Number(c?.ref ?? idx + 1),
        doc_title: String(c?.doc_title || c?.document_title || "Untitled Document"),
        page: Number(c?.page || 1),
        quote: String(c?.quote || c?.source_quote || ""),
        source_type: String(c?.source_type || "document"),
        source_provider: String(c?.source_provider || "manual"),
        source_url: c?.source_url ? String(c.source_url) : "",
        similarityPct: normalizeSimilarityPct(c?.similarity),
        chunk_id: c?.chunk_id ? String(c.chunk_id) : "",
        full_text: String(c?.full_text || ""),
      }))
    : [];

  return {
    question: String(obj.question || question || ""),
    answer: String(obj.answer || ""),
    evidence_status: String(obj.evidence_status || obj.evidence_sufficiency || "insufficient").toLowerCase(),
    evidence_sufficiency: String(obj.evidence_sufficiency || obj.evidence_status || "insufficient").toLowerCase(),
    confidence_note: String(obj.confidence_note || ""),
    proactive_insight: String(obj.proactive_insight || ""),
    suggested_followups: Array.isArray(obj.suggested_followups)
      ? obj.suggested_followups.filter(Boolean).map(String)
      : [],
    resolved_query: obj.resolved_query ? String(obj.resolved_query) : "",
    session_id: obj.session_id ? String(obj.session_id) : String(session_id || ""),
    citations,
    conflicts_found: Array.isArray(obj.conflicts_found)
      ? obj.conflicts_found.filter(Boolean).map(String)
      : [],
    related_people: Array.isArray(obj.related_people)
      ? obj.related_people.filter(Boolean).map(String)
      : [],
  };
}

export async function scanRadar({ context_text, project, source_provider }, callbacks = {}) {
  const cleanProject = cleanFilterValue(project);
  const cleanProvider = cleanFilterValue(source_provider);
  const data = await request(
    "/radar",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        context_text: String(context_text || "").trim(),
        ...(cleanProject ? { project: cleanProject } : {}),
        ...(cleanProvider ? { source_provider: cleanProvider } : {}),
      }),
    },
    callbacks
  );

  const obj = data && typeof data === "object" ? data : {};
  return {
    risk_level: String(obj.risk_level || "low").toLowerCase(),
    summary: String(obj.summary || ""),
    alerts: Array.isArray(obj.alerts)
      ? obj.alerts.map((a) => ({
          severity: String(a?.severity || "context").toLowerCase(),
          evidence_basis: String(a?.evidence_basis || "confirmed_evidence").toLowerCase(),
          title: String(a?.title || "Related Context"),
          detail: String(a?.detail || ""),
          relevance_reason: String(a?.relevance_reason || ""),
          card_title: String(a?.card_title || ""),
          source_quote: String(a?.source_quote || ""),
        }))
      : [],
    precautions: Array.isArray(obj.precautions)
      ? obj.precautions.filter(Boolean).map(String)
      : [],
    knowledge_gap_note: String(obj.knowledge_gap_note || ""),
    experts_to_consult: Array.isArray(obj.experts_to_consult)
      ? obj.experts_to_consult.map((e) => ({
          name: String(e?.name || ""),
          reason: String(e?.reason || ""),
        }))
      : [],
    matched_cards: Array.isArray(obj.matched_cards)
      ? obj.matched_cards.map(normalizeCard).filter(Boolean)
      : [],
  };
}

export async function ingestFile({ file, title, project, source_type }, callbacks = {}) {
  const formData = new FormData();
  formData.append("file", file);
  const cleanTitle = String(title || "").trim();
  const cleanProject = cleanFilterValue(project);
  if (cleanTitle) formData.append("title", cleanTitle);
  if (cleanProject) formData.append("project", cleanProject);
  formData.append("source_type", String(source_type || "document"));

  const data = await request(
    "/ingest/file",
    {
      method: "POST",
      body: formData,
    },
    callbacks
  );
  return normalizeIngestResponse(data);
}

export async function ingestText({ title, project, source_type, text }, callbacks = {}) {
  const cleanProject = cleanFilterValue(project);
  const data = await request(
    "/ingest/text",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: String(title || "").trim(),
        ...(cleanProject ? { project: cleanProject } : {}),
        source_type: String(source_type || "meeting_notes"),
        text: String(text || "").trim(),
      }),
    },
    callbacks
  );
  return normalizeIngestResponse(data);
}

export async function fetchDevChunks({ document_id, limit = 100 } = {}) {
  const params = new URLSearchParams();
  const cleanDocId = cleanFilterValue(document_id);
  if (cleanDocId) params.set("document_id", cleanDocId);
  if (limit) params.set("limit", String(limit));
  const qs = params.toString();
  const data = await request(`/dev/chunks${qs ? `?${qs}` : ""}`, {}, { retryOnTransient: true });
  const list = Array.isArray(data) ? data : [];
  return list.map((ch) => ({
    id: String(ch?.id || ""),
    document_id: String(ch?.document_id || ""),
    document_title: String(ch?.document_title || "Untitled Document"),
    project: ch?.project ? String(ch.project) : "",
    source_type: String(ch?.source_type || "document"),
    page: Number(ch?.page || 1),
    text: String(ch?.text || ""),
    char_count: Number(ch?.char_count ?? String(ch?.text || "").length),
    has_embedding: Boolean(ch?.has_embedding),
    created_at: ch?.created_at ? String(ch.created_at) : "",
  }));
}

export function fetchDocumentChunks({ document_id, limit = 200 } = {}) {
  return fetchDevChunks({ document_id, limit });
}

// Connected Apps APIs (Direct API Key / Token)

export function fetchIntegrationsStatus() {
  return request("/integrations/status", {}, { retryOnTransient: true });
}

export function fetchIntegrationsOverview() {
  return fetchIntegrationsStatus();
}

export function connectProviderWithKey(provider, apiKey) {
  return request(`/integrations/${encodeURIComponent(provider)}/connect`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ api_key: String(apiKey || "").trim() }),
  });
}

export function disconnectProvider(provider) {
  return request(`/integrations/${encodeURIComponent(provider)}/disconnect`, { method: "POST" });
}

export function syncProviderNow(provider) {
  return request(`/integrations/${encodeURIComponent(provider)}/sync`, {
    method: "POST",
  });
}

export function fetchProviderAuthUrl(provider) {
  return request(`/integrations/${encodeURIComponent(provider)}/auth-url`, {}, { retryOnTransient: true });
}

export function fetchGmailAuthUrl() {
  return fetchProviderAuthUrl("gmail");
}

// Multi-turn Conversation Threads APIs

export async function fetchConversations(limit = 30) {
  const data = await request(`/conversations?limit=${limit}`, {}, { retryOnTransient: true });
  return Array.isArray(data) ? data : [];
}

export async function fetchConversationTurns(sessionId) {
  const data = await request(`/conversations/${encodeURIComponent(sessionId)}`, {}, { retryOnTransient: true });
  const list = Array.isArray(data) ? data : [];
  return list.map((turn) => ({
    question: String(turn?.question || ""),
    answer: String(turn?.answer || ""),
    evidence_status: String(turn?.evidence_status || "partial").toLowerCase(),
    evidence_sufficiency: String(turn?.evidence_sufficiency || turn?.evidence_status || "partial").toLowerCase(),
    confidence_note: String(turn?.confidence_note || ""),
    proactive_insight: String(turn?.proactive_insight || ""),
    suggested_followups: Array.isArray(turn?.suggested_followups) ? turn.suggested_followups : [],
    citations: Array.isArray(turn?.citations)
      ? turn.citations.map((c, idx) => ({
          ref: Number(c?.ref ?? idx + 1),
          doc_title: String(c?.doc_title || "Untitled Document"),
          page: Number(c?.page || 1),
          quote: String(c?.quote || ""),
          source_type: String(c?.source_type || "document"),
          source_provider: String(c?.source_provider || "manual"),
          source_url: c?.source_url ? String(c.source_url) : "",
          similarityPct: normalizeSimilarityPct(c?.similarity),
          chunk_id: c?.chunk_id ? String(c.chunk_id) : "",
          full_text: String(c?.full_text || ""),
        }))
      : [],
    conflicts_found: Array.isArray(turn?.conflicts_found) ? turn.conflicts_found : [],
    related_people: Array.isArray(turn?.related_people) ? turn.related_people : [],
  }));
}

export function deleteConversation(sessionId) {
  return request(`/conversations/${encodeURIComponent(sessionId)}`, { method: "DELETE" });
}

export function fetchSyncJobs(limit = 20) {
  return request(`/sync/jobs?limit=${limit}`, {}, { retryOnTransient: true });
}

export function fetchProviderRecords(provider, limit = 40) {
  return request(`/integrations/${encodeURIComponent(provider)}/records?limit=${limit}`);
}

export function fetchRadarAlerts(status = "all") {
  return request(`/alerts?status=${encodeURIComponent(status)}`, {}, { retryOnTransient: true });
}

export function updateRadarAlertStatus(alertId, status) {
  return request(`/alerts/${encodeURIComponent(alertId)}/status`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status }),
  });
}

export function fetchRelationshipGraph() {
  return request("/graph", {}, { retryOnTransient: true });
}
