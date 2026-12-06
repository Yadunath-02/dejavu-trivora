"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Eye, EyeOff, MoreHorizontal, Search, X } from "lucide-react";
import PageHeader from "./PageHeader";
import { BrandLogo } from "./BrandIcons";
import type { ImportResult, TeamData } from "./TeamApp";
import { api, fmtTime } from "@/lib/client";
import { supabaseBrowser } from "@/lib/supabase";
import {
  connectBackendWithKey,
  disconnectBackendProvider,
  fetchBackendAuthUrl,
  fetchBackendIntegrationsStatus,
  toggleGoogleWorkspaceApp,
  type BackendConnector,
  type BackendGoogleWorkspaceSummary,
} from "@/lib/backend";

type Conn = {
  id: string;
  platform: string;
  config: Record<string, string>;
  status: string;
  last_synced_at: string | null;
  updated_at: string;
};

type TopConnectorDef = {
  id: "google_workspace" | "github" | "slack" | "microsoft_teams";
  name: string;
  subtitle: string;
  authMode: "google_workspace" | "github" | "token";
  tokenLabel?: string;
  tokenPlaceholder?: string;
  extraFields?: { key: string; label: string; placeholder: string }[];
};

const TOP_CONNECTORS: TopConnectorDef[] = [
  {
    id: "google_workspace",
    name: "Google Workspace",
    subtitle: "Gmail, Drive, and Calendar",
    authMode: "google_workspace",
  },
  {
    id: "github",
    name: "GitHub",
    subtitle: "Repositories, PRs, and issues",
    authMode: "github",
    tokenLabel: "Personal access token",
    tokenPlaceholder: "ghp_...",
    extraFields: [{ key: "repos", label: "Repositories (optional)", placeholder: "org/repo1, org/repo2" }],
  },
  {
    id: "slack",
    name: "Slack",
    subtitle: "Channels and team threads",
    authMode: "token",
    tokenLabel: "Bot user OAuth token",
    tokenPlaceholder: "xoxb-...",
    extraFields: [{ key: "channels", label: "Channel IDs (optional)", placeholder: "C01234567" }],
  },
  {
    id: "microsoft_teams",
    name: "Microsoft Teams",
    subtitle: "Channels and meeting notes",
    authMode: "token",
    tokenLabel: "Graph API access token",
    tokenPlaceholder: "eyJ...",
    extraFields: [{ key: "teamId", label: "Team ID (optional)", placeholder: "00000000-0000-..." }],
  },
];

const GOOGLE_APPS = [
  { id: "gmail", name: "Gmail", subtitle: "Emails and threads" },
  { id: "google_drive", name: "Google Drive", subtitle: "Docs, sheets, and files" },
  { id: "google_calendar", name: "Google Calendar", subtitle: "Events and agendas" },
] as const;

export default function Connectors({
  data,
  teamId,
  userId,
  onOpenAlerts,
}: {
  data: TeamData;
  teamId: string;
  userId: string;
  onImported?: (r: ImportResult) => void;
  onOpenAlerts?: () => void;
}) {
  const [mine, setMine] = useState<Record<string, Conn>>({});
  const [backendConns, setBackendConns] = useState<Record<string, BackendConnector>>({});
  const [gwSummary, setGwSummary] = useState<BackendGoogleWorkspaceSummary | null>(null);
  const [optimisticApps, setOptimisticApps] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState("");
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);

  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [modalConnector, setModalConnector] = useState<TopConnectorDef | null>(null);
  const [busyProvider, setBusyProvider] = useState<string | null>(null);

  const load = useCallback(async () => {
    const sb = supabaseBrowser();
    const [{ data: c }, backendRes] = await Promise.all([
      sb.from("connectors").select("*").eq("team_id", teamId).eq("user_id", userId),
      fetchBackendIntegrationsStatus().catch(() => null),
    ]);
    setMine(Object.fromEntries((c ?? []).map((x: Conn) => [x.platform, x])));
    if (backendRes?.connectors) {
      setBackendConns(Object.fromEntries(backendRes.connectors.map((b) => [b.provider, b])));
      setOptimisticApps({});
    }
    if (backendRes?.google_workspace) {
      setGwSummary(backendRes.google_workspace);
    }
  }, [teamId, userId]);

  useEffect(() => {
    load();
  }, [load]);

  // Poll backend status every 15 seconds so background sync counts and live statuses update automatically
  useEffect(() => {
    const id = setInterval(() => {
      load();
    }, 15000);
    return () => clearInterval(id);
  }, [load]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const connected = params.get("connected");
      const oauthErr = params.get("oauth_error");
      if (connected) {
        setToast({
          ok: true,
          text: `${connected === "google_workspace" ? "Google Workspace" : connected.replace("_", " ")} connected. Auto-syncing in background.`,
        });
        if (connected === "google_workspace" || connected === "gmail" || connected === "google_drive" || connected === "google_calendar") {
          setWorkspaceOpen(true);
        }
        params.delete("connected");
        const clean = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ""}`;
        window.history.replaceState({}, "", clean);
        load();
      } else if (oauthErr) {
        setToast({ ok: false, text: oauthErr });
        params.delete("oauth_error");
        const clean = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ""}`;
        window.history.replaceState({}, "", clean);
      }
    }
  }, [load]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(id);
  }, [toast]);

  const isGwConnected = Boolean(
    gwSummary?.connected ||
      backendConns.gmail?.connected ||
      backendConns.google_drive?.connected ||
      backendConns.google_calendar?.connected ||
      mine.gmail?.config?.masked ||
      mine.google_drive?.config?.masked ||
      mine.google_calendar?.config?.masked
  );

  function isTopConnected(id: TopConnectorDef["id"]) {
    if (id === "google_workspace") return isGwConnected;
    return Boolean(backendConns[id]?.connected || mine[id]?.config?.masked);
  }

  function isAppEnabled(appId: string) {
    if (appId in optimisticApps) return optimisticApps[appId];
    return Boolean(backendConns[appId]?.connected || mine[appId]?.config?.masked);
  }

  const connectedCount = TOP_CONNECTORS.filter((c) => isTopConnected(c.id)).length;
  const providerKinds = new Set(["gmail", "google_drive", "google_calendar", "github", "slack", "microsoft_teams"]);
  const kindOf = new Map(data.sources.map((s) => [s.id, s.kind]));
  const localSynced = data.messages.filter((m) => providerKinds.has(kindOf.get(m.source_id) ?? "")).length;
  const backendSynced = Object.values(backendConns).reduce((acc, c) => acc + (c.synced_records || 0), 0);
  const totalSynced = Math.max(localSynced, backendSynced);

  const filteredConnectors = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return TOP_CONNECTORS;
    return TOP_CONNECTORS.filter(
      (c) => c.name.toLowerCase().includes(q) || c.subtitle.toLowerCase().includes(q)
    );
  }, [search]);

  async function handleOAuthStart(provider: string) {
    setBusyProvider(provider);
    try {
      const redirectAfter = typeof window !== "undefined" ? `${window.location.origin}${window.location.pathname}` : undefined;
      const { auth_url } = await fetchBackendAuthUrl(provider, redirectAfter);
      window.location.href = auth_url;
    } catch (e) {
      setToast({ ok: false, text: (e as Error).message });
      setBusyProvider(null);
    }
  }

  async function handleToggleGoogleApp(appId: string, appName: string) {
    const next = !isAppEnabled(appId);
    setOptimisticApps((prev) => ({ ...prev, [appId]: next }));
    setBusyProvider(appId);
    try {
      const redirectAfter = typeof window !== "undefined" ? `${window.location.origin}${window.location.pathname}` : undefined;
      const res = await toggleGoogleWorkspaceApp(appId, next, redirectAfter);
      if (res.requires_auth && res.auth_url) {
        window.location.href = res.auth_url;
        return;
      }
      setToast({
        ok: true,
        text: next ? `${appName} enabled — syncing in background.` : `${appName} paused.`,
      });
      await load();
    } catch (e) {
      setOptimisticApps((prev) => ({ ...prev, [appId]: !next }));
      setToast({ ok: false, text: (e as Error).message });
    } finally {
      setBusyProvider(null);
    }
  }

  async function handleDisconnect(provider: string, label: string) {
    setBusyProvider(provider);
    try {
      await disconnectBackendProvider(provider).catch(() => {});
      if (provider === "google_workspace") {
        await Promise.all(
          GOOGLE_APPS.map((a) => api("/api/connectors/disconnect", { teamId, provider: a.id }).catch(() => {}))
        );
      } else {
        await api("/api/connectors/disconnect", { teamId, provider }).catch(() => {});
      }
      setToast({ ok: true, text: `${label} disconnected.` });
      await load();
    } catch (e) {
      setToast({ ok: false, text: (e as Error).message });
    } finally {
      setBusyProvider(null);
    }
  }

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Connectors"
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="hidden items-center gap-1.5 sm:flex">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-xs font-medium text-zinc-700">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                {connectedCount} / {TOP_CONNECTORS.length} Connected
              </span>
              <span className="inline-flex items-center rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-xs font-medium text-zinc-700 tabular-nums">
                {totalSynced} Synced
              </span>
              <button
                type="button"
                onClick={onOpenAlerts}
                className="inline-flex items-center rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:border-zinc-300 hover:bg-zinc-100 tabular-nums"
              >
                {data.alerts.length} Alerts
              </button>
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search connectors..."
                className="input w-52 pl-9 text-sm sm:w-60"
              />
            </div>
          </div>
        }
      />

      <div className="min-h-0 flex-1 overflow-y-auto p-6">
        <div className="mx-auto w-full max-w-5xl">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {filteredConnectors.map((c) => {
              const connected = isTopConnected(c.id);
              const isSyncing =
                c.id === "google_workspace" ? Boolean(gwSummary?.syncing) : Boolean(backendConns[c.id]?.syncing);
              const lastSyncedAt =
                c.id === "google_workspace" ? gwSummary?.last_synced_at : backendConns[c.id]?.last_synced_at;
              const accountLabel =
                c.id === "google_workspace"
                  ? gwSummary?.account_email || backendConns.gmail?.account_email
                  : backendConns[c.id]?.account_email || backendConns[c.id]?.masked_key || mine[c.id]?.config?.masked;

              return (
                <article
                  key={c.id}
                  onClick={() => {
                    if (c.id === "google_workspace") setWorkspaceOpen(true);
                    else setModalConnector(c);
                  }}
                  className="card flex cursor-pointer flex-col p-5 transition-all hover:border-zinc-300 hover:shadow-sm"
                >
                  {/* Top Row */}
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 flex-1 items-center gap-3.5">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-200/80 bg-zinc-50/70">
                        <BrandLogo provider={c.id} size={28} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h3 className="text-base font-semibold text-slate-900">{c.name}</h3>
                        <p className="mt-0.5 truncate text-sm text-slate-500">
                          {connected && accountLabel ? accountLabel : c.subtitle}
                        </p>
                      </div>
                    </div>

                    <div
                      className="flex shrink-0 items-center gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {connected ? (
                        <>
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                            <Check className="h-3.5 w-3.5" />
                            Connected
                          </span>
                          <button
                            type="button"
                            aria-label={`${c.name} settings`}
                            onClick={() => {
                              if (c.id === "google_workspace") setWorkspaceOpen(true);
                              else setModalConnector(c);
                            }}
                            className="grid h-8 w-8 place-items-center rounded-lg border border-zinc-200 bg-white text-slate-600 hover:bg-zinc-50 hover:text-zinc-950"
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            if (c.id === "google_workspace") setWorkspaceOpen(true);
                            else setModalConnector(c);
                          }}
                          className="btn-primary btn-sm"
                        >
                          Connect
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Bottom Row (connected apps only) */}
                  {connected && (
                    <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        {isSyncing ? (
                          <>
                            <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
                            <span className="text-emerald-700">Syncing...</span>
                          </>
                        ) : (
                          <>
                            <span className="h-2 w-2 rounded-full bg-emerald-500" />
                            <span>Auto-sync active</span>
                          </>
                        )}
                      </span>
                      <span>
                        {lastSyncedAt ? `Last synced ${fmtTime(lastSyncedAt)}` : "Up to date"}
                      </span>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      </div>

      {/* Unified Google Workspace Modal with Per-App ON/OFF Toggles */}
      {workspaceOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/40 p-4 backdrop-blur-[1px]"
          onClick={() => setWorkspaceOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-zinc-100 p-5">
              <div className="flex items-center gap-3.5">
                <BrandLogo provider="google_workspace" size={42} />
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-semibold text-zinc-950">Google Workspace</h2>
                    {isGwConnected && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                        <Check className="h-3.5 w-3.5" /> Connected
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-sm text-slate-600">
                    {gwSummary?.account_email || backendConns.gmail?.account_email || "Gmail, Drive, and Calendar"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setWorkspaceOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-zinc-100 hover:text-zinc-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3.5 p-6">
              {GOOGLE_APPS.map((app) => {
                const appConn = backendConns[app.id];
                const appOn = isAppEnabled(app.id);
                const appSyncing = Boolean(appConn?.syncing);
                const toggling = busyProvider === app.id;
                return (
                  <div
                    key={app.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200/80 bg-zinc-50/50 px-4 py-3.5"
                  >
                    <div className="flex items-center gap-3.5">
                      <div className="grid h-10 w-10 place-items-center rounded-lg border border-zinc-200 bg-white">
                        <BrandLogo provider={app.id} size={24} />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-[15px] font-medium text-zinc-950">{app.name}</span>
                          {appOn && appSyncing && (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                              Syncing...
                            </span>
                          )}
                        </div>
                        <p className="text-[13px] text-slate-600">
                          {appOn
                            ? appConn?.synced_records
                              ? `${appConn.synced_records} synced`
                              : "Auto-sync on"
                            : app.subtitle}
                          {appOn && appConn?.last_synced_at ? ` · ${fmtTime(appConn.last_synced_at)}` : ""}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={appOn}
                      aria-label={`Toggle ${app.name}`}
                      disabled={toggling || busyProvider === "google_workspace"}
                      onClick={() => handleToggleGoogleApp(app.id, app.name)}
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-zinc-900/20 disabled:opacity-50 ${
                        appOn ? "bg-emerald-500" : "bg-zinc-300"
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
                          appOn ? "translate-x-5" : "translate-x-0"
                        }`}
                      />
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-zinc-100 px-5 py-4">
              {isGwConnected ? (
                <>
                  <button
                    type="button"
                    disabled={busyProvider !== null}
                    onClick={() => handleDisconnect("google_workspace", "Google Workspace")}
                    className="text-xs font-medium text-rose-600 hover:text-rose-700 disabled:opacity-50"
                  >
                    {busyProvider === "google_workspace" ? "Disconnecting…" : "Disconnect"}
                  </button>
                  <span className="inline-flex items-center gap-1.5 text-xs text-zinc-500">
                    <span
                      className={`h-2 w-2 rounded-full bg-emerald-500 ${gwSummary?.syncing ? "animate-pulse" : ""}`}
                    />
                    {gwSummary?.syncing ? "Syncing..." : "Auto-sync on"}
                  </span>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setWorkspaceOpen(false)}
                    className="btn-ghost h-9 px-3 text-xs"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={busyProvider !== null}
                    onClick={() => handleOAuthStart("google_workspace")}
                    className="btn-primary h-9 px-4 text-xs"
                  >
                    {busyProvider === "google_workspace" ? "Redirecting…" : "Continue with Google"}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Token / OAuth Modal for GitHub, Slack, Microsoft Teams */}
      {modalConnector && (
        <ConnectorConfigModal
          connector={modalConnector}
          connected={isTopConnected(modalConnector.id)}
          existingConfig={mine[modalConnector.id]?.config}
          maskedKey={backendConns[modalConnector.id]?.masked_key || mine[modalConnector.id]?.config?.masked}
          teamId={teamId}
          onClose={() => setModalConnector(null)}
          onOAuth={() => handleOAuthStart(modalConnector.id)}
          onDisconnect={async () => {
            await handleDisconnect(modalConnector.id, modalConnector.name);
            setModalConnector(null);
          }}
          onSaved={async () => {
            setModalConnector(null);
            setToast({ ok: true, text: `${modalConnector.name} connected — syncing in background.` });
            await load();
          }}
        />
      )}

      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 max-w-sm rounded-xl border bg-white px-4 py-3 text-sm shadow-lg ${
            toast.ok ? "border-emerald-200 text-emerald-800" : "border-rose-200 text-rose-700"
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}

function ConnectorConfigModal({
  connector,
  connected,
  existingConfig,
  maskedKey,
  teamId,
  onClose,
  onOAuth,
  onDisconnect,
  onSaved,
}: {
  connector: TopConnectorDef;
  connected: boolean;
  existingConfig?: Record<string, string>;
  maskedKey?: string;
  teamId: string;
  onClose: () => void;
  onOAuth: () => void;
  onDisconnect: () => Promise<void>;
  onSaved: () => Promise<void>;
}) {
  const [token, setToken] = useState("");
  const [show, setShow] = useState(false);
  const [showTokenForm, setShowTokenForm] = useState(connector.authMode === "token" || connected);
  const [settings, setSettings] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const f of connector.extraFields ?? []) {
      init[f.key] = existingConfig?.[f.key] ?? "";
    }
    return init;
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      if (token.trim()) {
        await connectBackendWithKey(connector.id, token.trim());
      }
      await api("/api/connectors/connect", {
        teamId,
        provider: connector.id,
        key: token.trim(),
        settings,
      }).catch(() => {});
      await onSaved();
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/40 p-4 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-zinc-100 p-5">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl border border-zinc-200 bg-zinc-50">
              <BrandLogo provider={connector.id} size={26} />
            </div>
            <div>
              <h2 className="text-base font-semibold text-zinc-950">Connect {connector.name}</h2>
              <p className="text-xs text-zinc-500">{connector.subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {connector.authMode === "github" && !connected && (
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={onOAuth}
                className="btn-primary h-10 w-full justify-center text-sm"
              >
                Continue with GitHub
              </button>
              <button
                type="button"
                onClick={() => setShowTokenForm((v) => !v)}
                className="w-full text-center text-xs font-medium text-zinc-500 hover:text-zinc-800"
              >
                {showTokenForm ? "Hide token input" : "Use a personal access token"}
              </button>
            </div>
          )}

          {showTokenForm && (
            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div>
                <label className="label">{connector.tokenLabel || "API Key / Access Token"}</label>
                <div className="relative">
                  <input
                    type={show ? "text" : "password"}
                    value={token}
                    onChange={(e) => {
                      setToken(e.target.value);
                      setErr("");
                    }}
                    placeholder={connected && maskedKey ? maskedKey : connector.tokenPlaceholder}
                    className="input pr-10 font-mono text-sm"
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <button
                    type="button"
                    onClick={() => setShow((v) => !v)}
                    aria-label={show ? "Hide token" : "Show token"}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700"
                  >
                    {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {(connector.extraFields ?? []).map((f) => (
                <div key={f.key}>
                  <label className="label">{f.label}</label>
                  <input
                    value={settings[f.key] ?? ""}
                    onChange={(e) => setSettings({ ...settings, [f.key]: e.target.value })}
                    placeholder={f.placeholder}
                    className="input text-sm"
                    autoComplete="off"
                  />
                </div>
              ))}

              {err && (
                <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {err}
                </p>
              )}

              <div className="flex items-center justify-between gap-2 pt-2">
                {connected ? (
                  <button
                    type="button"
                    onClick={onDisconnect}
                    disabled={busy}
                    className="text-xs font-medium text-rose-600 hover:text-rose-700"
                  >
                    Disconnect
                  </button>
                ) : (
                  <button type="button" onClick={onClose} className="btn-ghost h-9 px-3 text-xs">
                    Cancel
                  </button>
                )}
                <button
                  type="submit"
                  disabled={busy || (!token.trim() && !connected)}
                  className="btn-primary h-9 px-4 text-xs"
                >
                  {busy ? "Saving…" : "Save & Connect"}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
