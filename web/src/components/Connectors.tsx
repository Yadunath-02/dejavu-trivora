"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Check,
  Eye,
  EyeOff,
  MoreHorizontal,
  Plus,
  Search,
  X,
} from "lucide-react";
import { BrandLogo } from "./BrandIcons";
import type { TeamData } from "./TeamApp";
import { api, fmtTime } from "@/lib/client";
import { supabaseBrowser } from "@/lib/supabase";
import {
  configureBackendConnector,
  deleteBackendConnector,
  fetchBackendAuthUrl,
  fetchBackendIntegrationsStatus,
  syncBackendProvider,
  toggleGoogleWorkspaceApp,
  type BackendConnector,
  type BackendGoogleWorkspaceSummary,
} from "@/lib/backend";
import { CONNECTOR_CATALOG, type CatalogConnector } from "@/lib/connectors-catalog";

type Conn = {
  id: string;
  platform: string;
  config: Record<string, string>;
  status: string;
  last_synced_at: string | null;
  updated_at: string;
};

type ConfigFormPayload = {
  api_token?: string;
  base_url?: string;
  domain?: string;
  email?: string;
  extra?: string;
};

export default function Connectors({
  data,
  teamId,
  userId,
}: {
  data: TeamData;
  teamId: string;
  userId: string;
}) {
  const [mine, setMine] = useState<Record<string, Conn>>({});
  const [backendConns, setBackendConns] = useState<Record<string, BackendConnector>>({});
  const [gwSummary, setGwSummary] = useState<BackendGoogleWorkspaceSummary | null>(null);
  const [optimisticApps, setOptimisticApps] = useState<Record<string, boolean>>({});

  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [customOpen, setCustomOpen] = useState(false);
  const [showInlineSetup, setShowInlineSetup] = useState(false);
  const [busyProvider, setBusyProvider] = useState<string | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);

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

  useEffect(() => {
    const id = setInterval(() => {
      load();
    }, 15000);
    return () => clearInterval(id);
  }, [load]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const connected = params.get("connected");
    const oauthErr = params.get("oauth_error");
    if (connected) {
      setToast({
        ok: true,
        text: `${connected === "google_workspace" ? "Google Workspace" : connected.replace("_", " ")} connected.`,
      });
      if (
        connected === "google_workspace" ||
        connected === "gmail" ||
        connected === "google_drive" ||
        connected === "google_calendar"
      ) {
        setSelectedId("google_workspace");
      } else if (connected === "github") {
        setSelectedId("github");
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
  }, [load]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(id);
  }, [toast]);

  // Close quick menu when clicking outside
  useEffect(() => {
    if (!menuOpenId) return;
    const onDocClick = () => setMenuOpenId(null);
    window.addEventListener("click", onDocClick);
    return () => window.removeEventListener("click", onDocClick);
  }, [menuOpenId]);

  const gwAppMap = useMemo(
    () => Object.fromEntries((gwSummary?.apps ?? []).map((app) => [app.provider, app])),
    [gwSummary]
  );

  const isGwConnected = Boolean(
    gwSummary?.connected ||
      backendConns.gmail?.connected ||
      backendConns.google_drive?.connected ||
      backendConns.google_calendar?.connected ||
      mine.gmail?.config?.masked ||
      mine.google_drive?.config?.masked ||
      mine.google_calendar?.config?.masked
  );

  const isGithubConnected = Boolean(backendConns.github?.connected || mine.github?.config?.masked);

  const isAppEnabled = useCallback(
    (appId: string) => {
      if (appId in optimisticApps) return optimisticApps[appId];
      if (appId === "google_docs" || appId === "google_sheets" || appId === "google_slides") {
        const driveOn =
          "google_drive" in optimisticApps
            ? optimisticApps.google_drive
            : Boolean(backendConns.google_drive?.connected || gwAppMap.google_drive?.connected || mine.google_drive?.config?.masked);
        if (!driveOn) return false;
        if (appId in gwAppMap) return Boolean(gwAppMap[appId].connected);
        const sbSetting = mine.google_drive?.config?.[appId];
        if (sbSetting === "false") return false;
        return true;
      }
      if (appId in gwAppMap) return Boolean(gwAppMap[appId].connected);
      return Boolean(backendConns[appId]?.connected || mine[appId]?.config?.masked);
    },
    [optimisticApps, gwAppMap, backendConns, mine]
  );

  const allCatalogEntries = useMemo<CatalogConnector[]>(() => {
    const customMapped: CatalogConnector[] = Object.values(backendConns)
      .filter((b) => b.provider.startsWith("custom_") && b.connected)
      .map((b) => {
        const cname = b.name || b.display_name || "Custom Connector";
        return {
          id: b.provider,
          name: cname,
          category: "Custom MCP / API",
          description: b.description || "Custom MCP server or read-only API endpoint.",
          iconKey: "custom",
          mode: "configurable",
          authType: "api_token",
          signInLabel: "Custom Endpoint / API Key",
          capabilities: [
            `Query records and context exposed by ${cname}`,
            "Include custom endpoint data in Ask DejaVu answers",
          ],
          readOnlyScopes: ["custom:read"],
          envVars: [],
          inputLabel: "Bearer Token (optional)",
          inputPlaceholder: "sk-...",
          extraFields: [
            { key: "base_url", label: "Endpoint URL", placeholder: "https://mcp.company.internal/sse", required: true },
          ],
        };
      });
    return [...CONNECTOR_CATALOG, ...customMapped];
  }, [backendConns]);

  const isItemInstalled = useCallback(
    (item: CatalogConnector) => {
      if (item.id === "google_workspace") return isGwConnected;
      if (item.id === "github") return isGithubConnected;
      return Boolean(backendConns[item.id]?.connected);
    },
    [isGwConnected, isGithubConnected, backendConns]
  );

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allCatalogEntries;
    return allCatalogEntries.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q)
    );
  }, [allCatalogEntries, search]);

  const installedItems = useMemo(
    () => filteredItems.filter((c) => isItemInstalled(c)),
    [filteredItems, isItemInstalled]
  );

  const availableItems = useMemo(
    () => filteredItems.filter((c) => !isItemInstalled(c)),
    [filteredItems, isItemInstalled]
  );

  const selectedConnector = useMemo(
    () => allCatalogEntries.find((c) => c.id === selectedId) ?? null,
    [allCatalogEntries, selectedId]
  );

  const providerKinds = new Set(["gmail", "google_drive", "google_calendar", "github", "slack", "microsoft_teams"]);
  const kindOf = new Map(data.sources.map((s) => [s.id, s.kind]));
  const localSynced = data.messages.filter((m) => providerKinds.has(kindOf.get(m.source_id) ?? "")).length;
  const gwSyncedCount = gwSummary?.synced_records || localSynced;

  async function handleOAuthStart(provider: string) {
    setBusyProvider(provider);
    try {
      const redirectAfter =
        typeof window !== "undefined" ? `${window.location.origin}${window.location.pathname}` : undefined;
      const { auth_url } = await fetchBackendAuthUrl(provider, redirectAfter);
      window.location.href = auth_url;
    } catch (e) {
      setToast({ ok: false, text: (e as Error).message });
      setBusyProvider(null);
    }
  }

  async function handleToggleGoogleApp(appId: string, appName: string) {
    const next = !isAppEnabled(appId);
    const updates: Record<string, boolean> = { [appId]: next };
    if (appId === "google_drive") {
      updates.google_docs = next;
      updates.google_sheets = next;
      updates.google_slides = next;
    }
    setOptimisticApps((prev) => ({ ...prev, ...updates }));
    setBusyProvider(appId);
    try {
      const redirectAfter =
        typeof window !== "undefined" ? `${window.location.origin}${window.location.pathname}` : undefined;
      const res = await toggleGoogleWorkspaceApp(appId, next, redirectAfter);
      if (res.requires_auth && res.auth_url) {
        window.location.href = res.auth_url;
        return;
      }
      if (appId === "google_docs" || appId === "google_sheets" || appId === "google_slides") {
        await api("/api/connectors/connect", {
          teamId,
          provider: "google_drive",
          settings: { [appId]: next ? "true" : "false" },
        }).catch(() => {});
      }
      setToast({
        ok: true,
        text: next ? `${appName} enabled.` : `${appName} paused.`,
      });
      await load();
    } catch (e) {
      const rollback: Record<string, boolean> = { [appId]: !next };
      if (appId === "google_drive") {
        rollback.google_docs = !next;
        rollback.google_sheets = !next;
        rollback.google_slides = !next;
      }
      setOptimisticApps((prev) => ({ ...prev, ...rollback }));
      setToast({ ok: false, text: (e as Error).message });
    } finally {
      setBusyProvider(null);
    }
  }

  async function handleSyncNow(id: string, name: string) {
    setSyncingId(id);
    setMenuOpenId(null);
    try {
      await syncBackendProvider(id);
      setToast({ ok: true, text: `${name} synced.` });
      await load();
    } catch (e) {
      setToast({ ok: false, text: (e as Error).message });
    } finally {
      setSyncingId(null);
    }
  }

  async function handleDisconnect(item: CatalogConnector) {
    setMenuOpenId(null);
    setBusyProvider(item.id);
    try {
      await deleteBackendConnector(item.id);
      if (item.mode === "live_oauth") {
        if (item.id === "google_workspace") {
          await Promise.all(
            ["gmail", "google_drive", "google_calendar"].map((sub) =>
              api("/api/connectors/disconnect", { teamId, provider: sub }).catch(() => {})
            )
          );
        } else {
          await api("/api/connectors/disconnect", { teamId, provider: item.id }).catch(() => {});
        }
      }
      if (item.id.startsWith("custom_") && selectedId === item.id) {
        setSelectedId(null);
      }
      await load();
      setToast({ ok: true, text: `${item.name} disconnected.` });
    } catch (e) {
      setToast({ ok: false, text: (e as Error).message });
    } finally {
      setBusyProvider(null);
    }
  }

  return (
    <div className="min-h-full bg-white text-[#111111]">
      {selectedConnector ? (
        <ConnectorDetailView
          key={selectedConnector.id}
          connector={selectedConnector}
          installed={isItemInstalled(selectedConnector)}
          accountEmail={
            selectedConnector.id === "google_workspace"
              ? gwSummary?.account_email || backendConns.gmail?.account_email
              : selectedConnector.id === "github"
                ? backendConns.github?.account_email || backendConns.github?.masked_key || mine.github?.config?.masked
                : backendConns[selectedConnector.id]?.account_email ||
                  backendConns[selectedConnector.id]?.masked_key
          }
          savedConfig={backendConns[selectedConnector.id]?.config}
          syncCount={
            selectedConnector.id === "google_workspace"
              ? gwSyncedCount
              : selectedConnector.id === "github"
                ? backendConns.github?.synced_records || 0
                : undefined
          }
          lastSyncedAt={
            selectedConnector.id === "google_workspace"
              ? gwSummary?.last_synced_at
              : selectedConnector.id === "github"
                ? backendConns.github?.last_synced_at
                : undefined
          }
          isSyncing={
            syncingId === selectedConnector.id ||
            (selectedConnector.id === "google_workspace"
              ? Boolean(gwSummary?.syncing)
              : Boolean(backendConns[selectedConnector.id]?.syncing))
          }
          busy={busyProvider !== null}
          showInlineSetup={showInlineSetup}
          isAppEnabled={isAppEnabled}
          onBack={() => {
            setSelectedId(null);
            setShowInlineSetup(false);
          }}
          onConnect={() => {
            if (selectedConnector.id === "google_workspace" || selectedConnector.id === "github") {
              void handleOAuthStart(selectedConnector.id);
            } else {
              setShowInlineSetup((v) => !v);
            }
          }}
          onToggleInlineSetup={() => setShowInlineSetup((v) => !v)}
          onDisconnect={() => void handleDisconnect(selectedConnector)}
          onToggleSubApp={(appId, appName) => void handleToggleGoogleApp(appId, appName)}
          onSyncNow={() => void handleSyncNow(selectedConnector.id, selectedConnector.name)}
          onSaveConfig={async (cfg) => {
            setBusyProvider(selectedConnector.id);
            try {
              await configureBackendConnector({
                team_id: teamId,
                connector_id: selectedConnector.id,
                name: selectedConnector.name,
                description: selectedConnector.description,
                config: cfg,
              });
              if (selectedConnector.id === "github" && cfg.api_token) {
                await api("/api/connectors/connect", {
                  teamId,
                  provider: "github",
                  key: cfg.api_token,
                  settings: {},
                }).catch(() => {});
              }
              setShowInlineSetup(false);
              setToast({ ok: true, text: `${selectedConnector.name} connected.` });
              await load();
            } catch (e) {
              setToast({ ok: false, text: (e as Error).message });
            } finally {
              setBusyProvider(null);
            }
          }}
        />
      ) : (
        <div className="mx-auto max-w-4xl px-6 py-8">
          {/* Header Row */}
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-[28px] font-semibold tracking-[-0.02em] text-[#111111]">Connectors</h1>
              <p className="mt-1 text-[15px] leading-[1.45] text-[#52525B]">Connect your tools to get more done</p>
            </div>

            <div className="flex items-center gap-2.5">
              <div className="relative flex-1 sm:flex-initial">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#52525B]" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search"
                  aria-label="Search connectors"
                  className="h-10 w-full rounded-full border border-[#E5E5EA] bg-[#FAFAFA] pl-10 pr-4 text-[14px] text-[#111111] placeholder:text-[#52525B] transition focus:border-[#111111]/40 focus:bg-white focus:outline-none sm:w-60"
                />
              </div>
              <button
                type="button"
                onClick={() => setCustomOpen(true)}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-[#E5E5EA] bg-[#FAFAFA] px-4 text-[14px] font-medium text-[#111111] transition hover:bg-neutral-100"
              >
                <Plus className="h-4 w-4" />
                Custom
              </button>
            </div>
          </div>

          {/* Section 1: Installed */}
          <section className="mt-9">
            <h2 className="mb-3 text-[14.5px] font-semibold text-[#52525B]">Installed ({installedItems.length})</h2>
            {installedItems.length === 0 ? (
              <p className="py-3 text-[14px] text-[#52525B]">No installed connectors match your filter.</p>
            ) : (
              <div className="grid grid-cols-1 gap-x-8 gap-y-2 md:grid-cols-2">
                {installedItems.map((item) => {
                  const menuOpen = menuOpenId === item.id;
                  return (
                    <div
                      key={item.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        setShowInlineSetup(false);
                        setSelectedId(item.id);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setShowInlineSetup(false);
                          setSelectedId(item.id);
                        }
                      }}
                      className="relative flex cursor-pointer items-center gap-4 rounded-2xl px-3.5 py-3.5 transition hover:bg-neutral-100/80"
                    >
                      <div className="grid h-11 w-11 shrink-0 place-items-center">
                        <BrandLogo provider={item.iconKey} size={40} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-[16px] font-semibold text-[#111111]">{item.name}</div>
                        <p className="mt-0.5 truncate text-[13.5px] leading-[1.45] text-[#52525B]">{item.description}</p>
                      </div>

                      <div
                        className="relative shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          aria-label={`${item.name} actions`}
                          onClick={() => setMenuOpenId(menuOpen ? null : item.id)}
                          className="grid h-8 w-8 place-items-center rounded-full text-[#52525B] transition hover:bg-neutral-200/70 hover:text-[#111111]"
                        >
                          <MoreHorizontal className="h-4 w-4" />
                        </button>

                        {menuOpen && (
                          <div className="absolute right-0 top-9 z-30 w-44 rounded-2xl border border-[#E5E5EA] bg-white py-1.5 text-[13.5px] font-medium shadow-lg">
                            <button
                              type="button"
                              onClick={() => {
                                setMenuOpenId(null);
                                setShowInlineSetup(false);
                                setSelectedId(item.id);
                              }}
                              className="block w-full px-4 py-2 text-left text-[#111111] transition hover:bg-zinc-50"
                            >
                              View details
                            </button>
                            {item.mode === "live_oauth" && (
                              <button
                                type="button"
                                onClick={() => void handleSyncNow(item.id, item.name)}
                                className="block w-full px-4 py-2 text-left text-[#111111] transition hover:bg-zinc-50"
                              >
                                Sync now
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleDisconnect(item)}
                              className="block w-full px-4 py-2 text-left text-rose-600 transition hover:bg-rose-50"
                            >
                              Disconnect
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Section 2: All */}
          <section className="mt-10">
            <h2 className="mb-3 text-[14.5px] font-semibold text-[#52525B]">All ({availableItems.length})</h2>
            {availableItems.length === 0 ? (
              <p className="py-3 text-[14px] text-[#52525B]">No other connectors match your search.</p>
            ) : (
              <div className="grid grid-cols-1 gap-x-8 gap-y-2 md:grid-cols-2">
                {availableItems.map((item) => (
                  <div
                    key={item.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      setShowInlineSetup(false);
                      setSelectedId(item.id);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setShowInlineSetup(false);
                        setSelectedId(item.id);
                      }
                    }}
                    className="flex cursor-pointer items-center gap-4 rounded-2xl px-3.5 py-3.5 transition hover:bg-neutral-100/80"
                  >
                    <div className="grid h-11 w-11 shrink-0 place-items-center">
                      <BrandLogo provider={item.iconKey} size={40} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[16px] font-semibold text-[#111111]">{item.name}</div>
                      <p className="mt-0.5 truncate text-[13.5px] leading-[1.45] text-[#52525B]">{item.description}</p>
                    </div>
                    <button
                      type="button"
                      aria-label={`Open ${item.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowInlineSetup(false);
                        setSelectedId(item.id);
                      }}
                      className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#52525B] transition hover:bg-neutral-200/70 hover:text-[#111111]"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Minimal + Custom Connector Modal */}
      {customOpen && (
        <CustomConnectorModal
          onClose={() => setCustomOpen(false)}
          onAdd={async (item) => {
            setBusyProvider("custom");
            try {
              await configureBackendConnector({
                team_id: teamId,
                connector_id: item.id,
                name: item.name,
                description: item.description,
                config: {
                  base_url: item.baseUrl,
                  api_token: item.apiToken || undefined,
                },
              });
              setCustomOpen(false);
              await load();
              setToast({ ok: true, text: `${item.name} added.` });
            } catch (e) {
              setToast({ ok: false, text: (e as Error).message });
            } finally {
              setBusyProvider(null);
            }
          }}
        />
      )}

      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 rounded-full border bg-white px-4 py-2 text-[13px] font-medium shadow-md ${
            toast.ok ? "border-[#E5E5EA] text-[#111111]" : "border-rose-200 text-rose-700"
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}

function ConnectorDetailView({
  connector,
  installed,
  accountEmail,
  savedConfig,
  syncCount,
  lastSyncedAt,
  isSyncing,
  busy,
  showInlineSetup,
  isAppEnabled,
  onBack,
  onConnect,
  onToggleInlineSetup,
  onDisconnect,
  onToggleSubApp,
  onSyncNow,
  onSaveConfig,
}: {
  connector: CatalogConnector;
  installed: boolean;
  accountEmail?: string | null;
  savedConfig?: BackendConnector["config"];
  syncCount?: number;
  lastSyncedAt?: string | null;
  isSyncing?: boolean;
  busy: boolean;
  showInlineSetup: boolean;
  isAppEnabled: (appId: string) => boolean;
  onBack: () => void;
  onConnect: () => void;
  onToggleInlineSetup: () => void;
  onDisconnect: () => void;
  onToggleSubApp: (appId: string, appName: string) => void;
  onSyncNow: () => void;
  onSaveConfig: (config: ConfigFormPayload) => Promise<void>;
}) {
  const [tokenVal, setTokenVal] = useState("");
  const [extraVals, setExtraVals] = useState<Record<string, string>>({
    base_url: savedConfig?.base_url ?? "",
    domain: savedConfig?.domain ?? "",
    email: savedConfig?.email ?? "",
    extra: savedConfig?.extra ?? "",
  });
  const [showSecret, setShowSecret] = useState(false);

  const canSave =
    Boolean(tokenVal.trim()) ||
    Boolean(connector.id.startsWith("custom_") && extraVals.base_url?.trim());

  return (
    <div className="mx-auto max-w-4xl px-6 py-8">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 rounded-full bg-neutral-100 px-4 py-2 text-[14px] font-medium text-[#111111] transition hover:bg-neutral-200/80"
      >
        <ArrowLeft className="h-4 w-4" />
        Connectors
      </button>

      <div className="mx-auto mt-8 max-w-2xl space-y-8">
        {/* 1. Hero Row */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-3">
            <div className="inline-flex">
              <BrandLogo provider={connector.iconKey} size={52} />
            </div>
            <div>
              <h1 className="text-[26px] font-semibold tracking-[-0.02em] text-[#111111]">{connector.name}</h1>
              <p className="mt-1.5 max-w-lg text-[15px] leading-[1.6] text-[#52525B]">
                {connector.description}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:pt-1">
            {installed ? (
              <button
                type="button"
                disabled={busy}
                onClick={onDisconnect}
                className="rounded-full border border-[#E5E5EA] bg-white px-5 py-2.5 text-[14px] font-medium text-[#111111] transition hover:bg-neutral-100 disabled:opacity-50"
              >
                Disconnect
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={onConnect}
                className="rounded-full bg-[#111111] px-5 py-2.5 text-[14px] font-medium text-white transition hover:bg-neutral-800 disabled:opacity-50"
              >
                {busy ? "Connecting…" : "Connect"}
              </button>
            )}
          </div>
        </div>

        {/* Inline token / configuration drawerless setup for configurable apps or GitHub PAT */}
        {(showInlineSetup || (!installed && connector.id === "github")) && (
          <div className="space-y-3 rounded-2xl border border-[#E5E5EA] bg-[#FAFAFA] p-4">
            {connector.id === "github" && !showInlineSetup ? (
              <button
                type="button"
                onClick={onToggleInlineSetup}
                className="text-[13.5px] font-medium text-[#52525B] hover:text-[#111111]"
              >
                Use a personal access token instead →
              </button>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!canSave) return;
                  void onSaveConfig({
                    api_token: tokenVal.trim() || undefined,
                    base_url: extraVals.base_url?.trim() || undefined,
                    domain: extraVals.domain?.trim() || undefined,
                    email: extraVals.email?.trim() || undefined,
                    extra: extraVals.extra?.trim() || undefined,
                  }).then(() => setTokenVal(""));
                }}
                className="space-y-3"
              >
                <div className="flex items-center justify-between">
                  <label className="text-[13.5px] font-semibold text-[#111111]">
                    {connector.inputLabel || "API Token / OAuth Client ID"}
                  </label>
                  <button
                    type="button"
                    onClick={onToggleInlineSetup}
                    className="text-[13.5px] font-medium text-[#52525B] hover:text-[#111111]"
                  >
                    Close
                  </button>
                </div>

                {connector.extraFields && connector.extraFields.length > 0 && (
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {connector.extraFields.map((field) => (
                      <div key={field.key} className={connector.extraFields?.length === 1 ? "sm:col-span-2" : ""}>
                        <label className="mb-1 block text-[12.5px] font-medium text-[#52525B]">
                          {field.label}
                        </label>
                        <input
                          value={extraVals[field.key] ?? ""}
                          onChange={(e) => setExtraVals((prev) => ({ ...prev, [field.key]: e.target.value }))}
                          placeholder={field.placeholder}
                          required={field.required}
                          className="w-full rounded-xl border border-[#E5E5EA] bg-white px-3.5 py-2 text-[13.5px] text-[#111111] focus:border-[#111111] focus:outline-none"
                        />
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <input
                      type={showSecret ? "text" : "password"}
                      value={tokenVal}
                      onChange={(e) => setTokenVal(e.target.value)}
                      placeholder={connector.inputPlaceholder || "Enter credential..."}
                      className="w-full rounded-xl border border-[#E5E5EA] bg-white py-2.5 pl-3.5 pr-10 font-mono text-[13.5px] text-[#111111] focus:border-[#111111] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowSecret((v) => !v)}
                      aria-label={showSecret ? "Hide credential" : "Show credential"}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#52525B] hover:text-[#111111]"
                    >
                      {showSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  <button
                    type="submit"
                    disabled={!canSave || busy}
                    className="rounded-xl bg-[#111111] px-4 py-2.5 text-[13.5px] font-medium text-white hover:bg-neutral-800 disabled:opacity-45"
                  >
                    Save Configuration
                  </button>
                </div>
                {connector.envVars.length > 0 && (
                  <p className="text-[12.5px] text-[#52525B]">
                    Backend `.env` keys: {connector.envVars.join(", ")}
                  </p>
                )}
              </form>
            )}
          </div>
        )}

        {/* 2. Capabilities Section */}
        <section className="space-y-3">
          <h2 className="text-[16px] font-semibold text-[#111111]">Using {connector.name}, DejaVu can:</h2>
          <ul className="space-y-2.5">
            {connector.capabilities.map((cap, idx) => (
              <li key={idx} className="flex items-start gap-2.5 text-[15px] leading-[1.6] text-[#1C1C1E]">
                <Check className="mt-1 h-4 w-4 shrink-0 text-[#111111]" />
                <span>{cap}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* 3. Apps List (Multi-App Suites like Google Workspace) */}
        {connector.subApps && connector.subApps.length > 0 && (
          <section className="space-y-4">
            <h2 className="text-[15px] font-semibold text-[#52525B]">Apps</h2>
            <div className="space-y-4">
              {connector.subApps.map((app) => {
                const toggleId = app.toggleProviderId;
                const enabled = isAppEnabled(toggleId);
                return (
                  <div key={app.id} className="flex items-center justify-between gap-4 py-1">
                    <div className="flex min-w-0 items-center gap-3.5">
                      <div className="grid h-10 w-10 shrink-0 place-items-center">
                        <BrandLogo provider={app.iconKey} size={32} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[15.5px] font-semibold text-[#111111]">{app.name}</div>
                        <p className="truncate text-[13.5px] leading-[1.45] text-[#52525B]">{app.description}</p>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={enabled}
                      aria-label={`Toggle ${app.name}`}
                      disabled={busy}
                      onClick={() => onToggleSubApp(toggleId, app.name)}
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none disabled:opacity-50 ${
                        enabled ? "bg-[#111111]" : "bg-slate-200"
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition duration-200 ${
                          enabled ? "translate-x-5" : "translate-x-0"
                        }`}
                      />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* 4. Information Table */}
        <section>
          <h2 className="mb-3 text-[15px] font-semibold text-[#52525B]">Information</h2>
          <dl className="divide-y divide-[#E5E5EA] border-t border-[#E5E5EA]">
            <div className="flex justify-between py-3 text-[14px]">
              <dt className="text-[#52525B]">Categories</dt>
              <dd className="font-medium text-[#111111]">{connector.category}</dd>
            </div>
            <div className="flex justify-between py-3 text-[14px]">
              <dt className="text-[#52525B]">Sign in</dt>
              <dd className="font-medium text-[#111111]">{connector.signInLabel}</dd>
            </div>
            {installed && accountEmail && (
              <div className="flex justify-between py-3 text-[14px]">
                <dt className="text-[#52525B]">Connected account</dt>
                <dd className="font-medium text-[#111111]">{accountEmail}</dd>
              </div>
            )}
            {installed && connector.mode === "live_oauth" && (
              <div className="flex items-center justify-between gap-4 py-3 text-[14px]">
                <dt className="text-[#52525B]">Sync status</dt>
                <dd className="flex items-center gap-2.5 text-right font-medium tabular-nums text-[#111111]">
                  <span>
                    {typeof syncCount === "number" ? `${syncCount} items synced` : "Connected"}
                    {lastSyncedAt ? ` · Last synced ${fmtTime(lastSyncedAt)}` : ""}
                  </span>
                  <button
                    type="button"
                    disabled={isSyncing}
                    onClick={onSyncNow}
                    className="text-[13.5px] font-medium text-[#52525B] underline underline-offset-2 hover:text-[#111111] disabled:opacity-50"
                  >
                    {isSyncing ? "Syncing…" : "Sync now"}
                  </button>
                </dd>
              </div>
            )}
          </dl>
        </section>
      </div>
    </div>
  );
}

function CustomConnectorModal({
  onClose,
  onAdd,
}: {
  onClose: () => void;
  onAdd: (item: { id: string; name: string; description: string; baseUrl: string; apiToken: string }) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [apiToken, setApiToken] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !baseUrl.trim() || submitting) return;
    setSubmitting(true);
    try {
      await onAdd({
        id: `custom_${Date.now()}`,
        name: name.trim(),
        description: description.trim() || "Custom MCP server or read-only API connector.",
        baseUrl: baseUrl.trim(),
        apiToken: apiToken.trim(),
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-[#E5E5EA] bg-white p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-[17px] font-semibold text-[#111111]">Add Custom Connector</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-full p-1.5 text-[#52525B] hover:bg-zinc-100 hover:text-[#111111]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-1 text-[13.5px] leading-[1.45] text-[#52525B]">
          Register a custom MCP server URL or read-only API integration.
        </p>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          <div>
            <label className="mb-1.5 block text-[13.5px] font-semibold text-[#111111]">Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Internal Docs MCP"
              className="w-full rounded-xl border border-[#E5E5EA] px-3.5 py-2.5 text-[14.5px] focus:border-[#111111] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-[13.5px] font-semibold text-[#111111]">Description</label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Engineering handbooks and RFC index"
              className="w-full rounded-xl border border-[#E5E5EA] px-3.5 py-2.5 text-[14.5px] focus:border-[#111111] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-[13.5px] font-semibold text-[#111111]">Endpoint URL</label>
            <input
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://mcp.company.internal/sse"
              className="w-full rounded-xl border border-[#E5E5EA] px-3.5 py-2.5 font-mono text-[13.5px] focus:border-[#111111] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-[13.5px] font-semibold text-[#111111]">API Token (optional)</label>
            <input
              type="password"
              value={apiToken}
              onChange={(e) => setApiToken(e.target.value)}
              placeholder="Optional Bearer token"
              className="w-full rounded-xl border border-[#E5E5EA] px-3.5 py-2.5 font-mono text-[13.5px] focus:border-[#111111] focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full border border-[#E5E5EA] px-4 py-2 text-[13.5px] font-medium text-[#52525B] hover:text-[#111111]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!name.trim() || !baseUrl.trim() || submitting}
              className="rounded-full bg-[#111111] px-4 py-2 text-[13.5px] font-medium text-white hover:bg-neutral-800 disabled:opacity-45"
            >
              {submitting ? "Adding…" : "Add Connector"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
