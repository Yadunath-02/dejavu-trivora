function getBackendUrl(): string {
  const configured = (process.env.NEXT_PUBLIC_BACKEND_URL || "").trim();
  if (configured) return configured.replace(/\/+$/, "");
  if (
    typeof window !== "undefined" &&
    window.location.hostname !== "localhost" &&
    window.location.hostname !== "127.0.0.1"
  ) {
    return "/svc/api";
  }
  return "http://127.0.0.1:8000";
}

export interface BackendConnector {
  provider: string;
  display_name: string;
  category: string;
  connected: boolean;
  status: string;
  masked_key?: string;
  account_email?: string;
  oauth_configured?: boolean;
  synced_records?: number;
  last_synced_at?: string | null;
  syncing?: boolean;
  name?: string;
  description?: string;
  config?: {
    base_url?: string;
    domain?: string;
    email?: string;
    extra?: string;
  };
}

export interface BackendGoogleWorkspaceSummary {
  provider: "google_workspace";
  display_name: string;
  connected: boolean;
  account_email?: string;
  masked_key?: string;
  oauth_configured?: boolean;
  synced_records?: number;
  last_synced_at?: string | null;
  syncing?: boolean;
  apps: BackendConnector[];
}

export interface BackendIntegrationsStatus {
  connected_count: number;
  total_connectors: number;
  synced_records: number;
  open_alerts: number;
  connectors: BackendConnector[];
  google_workspace?: BackendGoogleWorkspaceSummary;
}

export interface BackendSyncItem {
  title: string;
  source_type: string;
  project?: string;
  content: string;
  source_url?: string;
}

export interface BackendSyncResult {
  provider: string;
  display_name: string;
  status: string;
  synced_threads?: number;
  items_ingested?: number;
  cards_created?: number;
  links_created?: number;
  conflicts_found?: number;
  synced_records?: number;
  items?: BackendSyncItem[];
}

export interface BackendCitation {
  ref: number;
  doc_title: string;
  page?: number | null;
  quote: string;
  source_type?: string;
  similarity?: number;
  source_provider?: string | null;
  source_url?: string | null;
  sender?: string | null;
  date?: string | null;
}

export interface BackendChatResponse {
  question: string;
  answer: string;
  evidence_status?: string;
  evidence_sufficiency?: string;
  confidence_note?: string;
  proactive_insight?: string;
  suggested_followups?: string[];
  suggestions?: string[];
  citations: BackendCitation[];
  conflicts_found?: string[];
  related_people?: string[];
  session_id?: string | null;
}

export interface BackendChatSessionSummary {
  id: string;
  team_id: string;
  title: string;
  created_at: string;
  updated_at: string;
  message_count: number;
}

export interface BackendStoredMessage {
  role: "user" | "assistant";
  content: string;
  citations?: BackendCitation[];
  mode?: string | null;
  why?: string | null;
  timestamp?: string;
}

export interface BackendChatSessionDetail {
  id: string;
  team_id: string;
  title: string;
  created_at: string;
  updated_at: string;
  messages: BackendStoredMessage[];
}

export interface BackendStats {
  documents: number;
  chunks: number;
  memory_cards: number;
  conflicts: number;
}

export interface BackendMemoryCard {
  id: string;
  type: string;
  title: string;
  summary: string;
  reasoning?: string | null;
  solution?: string | null;
  people?: string[] | null;
  project?: string | null;
  card_date?: string | null;
  status?: string | null;
  source_quote?: string | null;
  source_provider?: string | null;
  source_url?: string | null;
  conflict_count?: number;
  has_conflict?: boolean;
}

export interface BackendKnowledgeCard extends BackendMemoryCard {
  record_type: "Decision" | "Problem" | "Solution" | "Action Item" | string;
  content: string;
  project: string;
  date: string;
  source_type: string;
  source_ref: string;
}

export interface BackendIngestFileResult {
  document_id: string;
  title: string;
  chunks_created: number;
  cards_created: number;
  decisions_created?: number;
  conflicts_detected?: number;
  repeats_detected?: number;
  message?: string;
}

export interface BackendConflictAlert {
  id: string;
  kind: "conflict";
  team_id?: string;
  relation_type: string;
  older_card_id?: string;
  older_claim: string;
  older_title?: string;
  older_source: string;
  older_date?: string;
  newer_card_id?: string;
  newer_claim: string;
  newer_title?: string;
  newer_source: string;
  newer_date?: string;
  explanation?: string;
  similarity?: number;
  status: "open" | "resolved";
  created_at?: string;
}

export interface BackendRepeatAlert {
  id: string;
  kind: "repeat";
  team_id?: string;
  new_title: string;
  new_excerpt: string;
  new_source: string;
  new_author: string;
  new_date?: string;
  original_title: string;
  original_excerpt: string;
  original_source: string;
  original_author: string;
  original_date?: string;
  similarity?: number;
  status: "open" | "resolved";
  created_at?: string;
}

export interface BackendAlertsPayload {
  conflicts: BackendConflictAlert[];
  repeats: BackendRepeatAlert[];
  open_count: number;
}

export interface BackendTimelineLink {
  id: string;
  source_card: string;
  source_title?: string;
  source_provider_a?: string;
  target_card: string;
  target_title?: string;
  source_provider_b?: string;
  relation_type: string;
  explanation?: string;
  created_at?: string;
}

export interface BackendTimeline {
  events: unknown[];
  links: BackendTimelineLink[];
  counts: Record<string, number>;
}

async function backendJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${getBackendUrl()}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || data.error || `Backend error ${res.status}`);
  }
  return data as T;
}

export function fetchBackendIntegrationsStatus(): Promise<BackendIntegrationsStatus> {
  return backendJson<BackendIntegrationsStatus>("/integrations/status");
}

export function fetchBackendAuthUrl(provider: string, redirectAfter?: string): Promise<{ auth_url: string }> {
  const qs = redirectAfter ? `?redirect_after=${encodeURIComponent(redirectAfter)}` : "";
  return backendJson<{ auth_url: string }>(`/integrations/${encodeURIComponent(provider)}/auth-url${qs}`);
}

export function connectBackendWithKey(provider: string, apiKey: string): Promise<{ provider: string; display_name: string; connected: boolean; masked_key: string }> {
  return backendJson(`/integrations/${encodeURIComponent(provider)}/connect`, {
    method: "POST",
    body: JSON.stringify({ api_key: apiKey }),
  });
}

export function configureBackendConnector(payload: {
  team_id?: string;
  connector_id: string;
  name?: string;
  description?: string;
  config: {
    api_token?: string;
    base_url?: string;
    domain?: string;
    email?: string;
    extra?: string;
  };
}): Promise<{
  provider: string;
  display_name: string;
  connected: boolean;
  masked_key: string;
  account_email?: string;
}> {
  return backendJson("/integrations/configure", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function deleteBackendConnector(connectorId: string): Promise<{ provider: string; connected: boolean; deleted?: boolean }> {
  return backendJson(`/integrations/${encodeURIComponent(connectorId)}`, {
    method: "DELETE",
  });
}

export function disconnectBackendProvider(provider: string): Promise<{ provider: string; connected: boolean; masked_key: string }> {
  return backendJson(`/integrations/${encodeURIComponent(provider)}/disconnect`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function syncBackendProvider(provider: string): Promise<BackendSyncResult> {
  return backendJson(`/integrations/${encodeURIComponent(provider)}/sync`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function toggleGoogleWorkspaceApp(
  appName: string,
  enabled: boolean,
  redirectAfter?: string
): Promise<{
  provider: string;
  enabled: boolean;
  connected: boolean;
  requires_auth: boolean;
  auth_url?: string;
}> {
  return backendJson(`/integrations/google_workspace/toggle/${encodeURIComponent(appName)}`, {
    method: "POST",
    body: JSON.stringify({ enabled, redirect_after: redirectAfter }),
  });
}

export function askBackendChat(payload: {
  question: string;
  session_id?: string;
  team_id?: string;
  project?: string;
  history?: Array<{ role: "user" | "assistant"; content: string }>;
}): Promise<BackendChatResponse> {
  return backendJson<BackendChatResponse>("/chat", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function fetchChatSessions(teamId?: string): Promise<BackendChatSessionSummary[]> {
  const qs = teamId ? `?team_id=${encodeURIComponent(teamId)}` : "";
  return backendJson<BackendChatSessionSummary[]>(`/chat/sessions${qs}`);
}

export function createChatSession(teamId?: string, title?: string): Promise<BackendChatSessionDetail> {
  return backendJson<BackendChatSessionDetail>("/chat/sessions", {
    method: "POST",
    body: JSON.stringify({ team_id: teamId, title }),
  });
}

export function fetchChatSession(sessionId: string): Promise<BackendChatSessionDetail> {
  return backendJson<BackendChatSessionDetail>(`/chat/sessions/${encodeURIComponent(sessionId)}`);
}

export function appendChatSessionMessages(
  sessionId: string,
  messages: BackendStoredMessage[],
  teamId?: string,
  autoTitleFrom?: string
): Promise<BackendChatSessionDetail> {
  return backendJson<BackendChatSessionDetail>(`/chat/sessions/${encodeURIComponent(sessionId)}/messages`, {
    method: "POST",
    body: JSON.stringify({ messages, team_id: teamId, auto_title_from: autoTitleFrom }),
  });
}

export function deleteChatSession(sessionId: string): Promise<{ deleted: boolean; id: string }> {
  return backendJson<{ deleted: boolean; id: string }>(`/chat/sessions/${encodeURIComponent(sessionId)}`, {
    method: "DELETE",
  });
}

export function fetchBackendStats(): Promise<BackendStats> {
  return backendJson<BackendStats>("/stats");
}

export function fetchBackendCards(): Promise<BackendMemoryCard[]> {
  return backendJson<BackendMemoryCard[]>("/cards");
}

export function fetchBackendTimeline(): Promise<BackendTimeline> {
  return backendJson<BackendTimeline>("/timeline");
}

export function fetchKnowledgeCards(teamId?: string): Promise<BackendKnowledgeCard[]> {
  const qs = teamId ? `?team_id=${encodeURIComponent(teamId)}` : "";
  return backendJson<BackendKnowledgeCard[]>(`/knowledge/cards${qs}`);
}

export async function uploadFileToBackend(
  file: File,
  opts: { teamId?: string; title?: string; project?: string; sourceLabel?: string }
): Promise<BackendIngestFileResult> {
  const form = new FormData();
  form.set("file", file);
  if (opts.teamId) form.set("team_id", opts.teamId);
  if (opts.title) form.set("title", opts.title);
  if (opts.project) form.set("project", opts.project);
  if (opts.sourceLabel) form.set("source_label", opts.sourceLabel);

  const res = await fetch(`${getBackendUrl()}/ingest/file`, {
    method: "POST",
    body: form,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || data.error || `Backend upload error ${res.status}`);
  }
  return data as BackendIngestFileResult;
}

export function fetchBackendAlerts(teamId?: string): Promise<BackendAlertsPayload> {
  const qs = teamId ? `?team_id=${encodeURIComponent(teamId)}` : "";
  return backendJson<BackendAlertsPayload>(`/alerts${qs}`);
}

export function resolveBackendAlert(alertId: string): Promise<{ id: string; status: string }> {
  return backendJson<{ id: string; status: string }>(`/alerts/${encodeURIComponent(alertId)}/resolve`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function scanTextForBackendAlerts(payload: {
  team_id?: string;
  title?: string;
  text: string;
  source_type?: string;
  source_provider?: string;
}): Promise<{ cards_created: number; conflicts_detected: number; repeats_detected: number }> {
  return backendJson("/alerts/scan-text", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}
