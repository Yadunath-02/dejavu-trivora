"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Calendar,
  CheckCircle2,
  FolderOpen,
  GitBranch,
  Hash,
  KeyRound,
  Loader2,
  Mail,
  MessageSquare,
  RefreshCw,
  Video,
} from "lucide-react";
import {
  connectIntegration,
  disconnectIntegration,
  getIntegrationsStatus,
  syncIntegration,
  type IntegrationConnector,
} from "@/lib/api";

interface ConnectionsViewProps {
  mockMode: boolean;
  onToast?: (message: string) => void;
}

interface AppMetadata {
  provider: string;
  displayName: string;
  section: "google" | "engineering";
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}

const APP_CATALOG: AppMetadata[] = [
  {
    provider: "gmail",
    displayName: "Gmail",
    section: "google",
    description: "Ingest decision threads, incident postmortems, and approvals.",
    icon: Mail,
  },
  {
    provider: "google_drive",
    displayName: "Google Drive",
    section: "google",
    description: "Sync RFCs, architecture specs, and shared team docs.",
    icon: FolderOpen,
  },
  {
    provider: "google_meet",
    displayName: "Google Meet",
    section: "google",
    description: "Capture meeting transcripts and action items automatically.",
    icon: Video,
  },
  {
    provider: "google_calendar",
    displayName: "Google Calendar",
    section: "google",
    description: "Index architecture syncs, release reviews, and milestone notes.",
    icon: Calendar,
  },
  {
    provider: "github",
    displayName: "GitHub",
    section: "engineering",
    description: "Track pull requests, ADRs, and post-incident fixes.",
    icon: GitBranch,
  },
  {
    provider: "slack",
    displayName: "Slack",
    section: "engineering",
    description: "Sync #eng-incidents, #architecture, and key thread decisions.",
    icon: Hash,
  },
  {
    provider: "microsoft_teams",
    displayName: "Microsoft Teams",
    section: "engineering",
    description: "Capture channel discussions and compliance policy updates.",
    icon: MessageSquare,
  },
];

const INITIAL_MOCK_CONNECTORS: IntegrationConnector[] = [
  {
    provider: "gmail",
    display_name: "Gmail",
    category: "Google Workspace",
    connected: true,
    status: "connected",
    masked_key: "demo•••••gmail",
    synced_records: 2,
    last_synced_at: "Today, 09:40",
  },
  {
    provider: "google_drive",
    display_name: "Google Drive",
    category: "Google Workspace",
    connected: true,
    status: "connected",
    masked_key: "demo•••••drive",
    synced_records: 1,
    last_synced_at: "Today, 09:42",
  },
  {
    provider: "google_meet",
    display_name: "Google Meet",
    category: "Google Workspace",
    connected: false,
    status: "disconnected",
    masked_key: null,
    synced_records: 0,
    last_synced_at: null,
  },
  {
    provider: "google_calendar",
    display_name: "Google Calendar",
    category: "Google Workspace",
    connected: false,
    status: "disconnected",
    masked_key: null,
    synced_records: 0,
    last_synced_at: null,
  },
  {
    provider: "github",
    display_name: "GitHub",
    category: "Engineering & Team Tools",
    connected: true,
    status: "connected",
    masked_key: "ghp_•••••312a",
    synced_records: 1,
    last_synced_at: "Yesterday",
  },
  {
    provider: "slack",
    display_name: "Slack",
    category: "Engineering & Team Tools",
    connected: false,
    status: "disconnected",
    masked_key: null,
    synced_records: 0,
    last_synced_at: null,
  },
  {
    provider: "microsoft_teams",
    display_name: "Microsoft Teams",
    category: "Engineering & Team Tools",
    connected: false,
    status: "disconnected",
    masked_key: null,
    synced_records: 0,
    last_synced_at: null,
  },
];

export default function ConnectionsView({
  mockMode,
  onToast,
}: ConnectionsViewProps) {
  const [connectors, setConnectors] = useState<IntegrationConnector[]>(
    INITIAL_MOCK_CONNECTORS
  );
  const [openAlerts, setOpenAlerts] = useState<number>(2);
  const [refreshing, setRefreshing] = useState(false);
  const [busyProvider, setBusyProvider] = useState<string | null>(null);
  const [editingProvider, setEditingProvider] = useState<string | null>(null);
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadStatus = useCallback(
    async (showSpinner = false) => {
      if (showSpinner) setRefreshing(true);
      setErrorMsg(null);

      if (mockMode) {
        if (showSpinner) {
          setTimeout(() => {
            setRefreshing(false);
            onToast?.("Connections refreshed");
          }, 220);
        }
        return;
      }

      try {
        const res = await getIntegrationsStatus();
        if (Array.isArray(res.connectors) && res.connectors.length > 0) {
          setConnectors(res.connectors);
        }
        setOpenAlerts(res.open_alerts ?? 0);
        if (showSpinner) onToast?.("Connections refreshed");
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Unable to reach backend connectors API"
        );
      } finally {
        setRefreshing(false);
      }
    },
    [mockMode, onToast]
  );

  useEffect(() => {
    void loadStatus(false);
  }, [loadStatus]);

  const connectedCount = connectors.filter((c) => c.connected).length;
  const totalSynced = connectors.reduce(
    (sum, c) => sum + (c.synced_records || 0),
    0
  );

  const handleConnectClick = async (provider: string, displayName: string) => {
    if (mockMode) {
      setConnectors((prev) =>
        prev.map((c) =>
          c.provider === provider
            ? {
                ...c,
                connected: true,
                status: "connected",
                masked_key: `demo•••••${provider.slice(0, 4)}`,
                synced_records: c.synced_records > 0 ? c.synced_records : 1,
                last_synced_at: "Just now",
              }
            : c
        )
      );
      onToast?.(`${displayName} connected (Mock)`);
      return;
    }

    setEditingProvider(provider);
    setApiKeyInput("");
    setErrorMsg(null);
  };

  const handleSubmitConnect = async (
    e: React.FormEvent,
    provider: string,
    displayName: string
  ) => {
    e.preventDefault();
    const key = apiKeyInput.trim();
    if (!key) return;

    setBusyProvider(provider);
    setErrorMsg(null);
    try {
      await connectIntegration(provider, key);
      setEditingProvider(null);
      setApiKeyInput("");
      await loadStatus(false);
      onToast?.(`${displayName} connected`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : `Failed to connect ${displayName}`
      );
    } finally {
      setBusyProvider(null);
    }
  };

  const handleDisconnect = async (provider: string, displayName: string) => {
    if (mockMode) {
      setConnectors((prev) =>
        prev.map((c) =>
          c.provider === provider
            ? {
                ...c,
                connected: false,
                status: "disconnected",
                masked_key: null,
              }
            : c
        )
      );
      onToast?.(`${displayName} disconnected`);
      return;
    }

    setBusyProvider(provider);
    setErrorMsg(null);
    try {
      await disconnectIntegration(provider);
      await loadStatus(false);
      onToast?.(`${displayName} disconnected`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : `Failed to disconnect ${displayName}`
      );
    } finally {
      setBusyProvider(null);
    }
  };

  const handleSync = async (provider: string, displayName: string) => {
    if (mockMode) {
      setConnectors((prev) =>
        prev.map((c) =>
          c.provider === provider
            ? {
                ...c,
                synced_records: (c.synced_records || 0) + 1,
                last_synced_at: "Just now",
              }
            : c
        )
      );
      onToast?.(`Synced ${displayName}`);
      return;
    }

    setBusyProvider(provider);
    setErrorMsg(null);
    try {
      await syncIntegration(provider);
      await loadStatus(false);
      onToast?.(`Synced ${displayName}`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : `Failed to sync ${displayName}`
      );
    } finally {
      setBusyProvider(null);
    }
  };

  const renderSection = (
    title: string,
    subtitle: string,
    sectionKey: "google" | "engineering"
  ) => {
    const apps = APP_CATALOG.filter((a) => a.section === sectionKey);

    return (
      <section className="flex flex-col gap-3">
        <div className="flex flex-col gap-0.5">
          <h2 className="font-headline text-[18px] font-semibold leading-snug text-[var(--dv-text)]">
            {title}
          </h2>
          <p className="text-[12px] text-[var(--dv-text-secondary)]">
            {subtitle}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {apps.map((app) => {
            const state = connectors.find((c) => c.provider === app.provider);
            const connected = state?.connected ?? false;
            const isBusy = busyProvider === app.provider;
            const isEditing = editingProvider === app.provider;
            const Icon = app.icon;

            return (
              <div
                key={app.provider}
                className="dv-card flex flex-col justify-between gap-4 rounded-xl border border-[var(--dv-border)] bg-[var(--dv-surface)] p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--dv-border)] bg-[var(--dv-elevated)] text-[var(--dv-text)]">
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <div className="flex items-center gap-2">
                        <span className="text-[14px] font-semibold text-[var(--dv-text)]">
                          {app.displayName}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            connected
                              ? "bg-[var(--state-verified-bg)] text-[var(--state-verified-fg)]"
                              : "bg-[var(--dv-elevated)] text-[var(--dv-text-secondary)]"
                          }`}
                        >
                          {connected && (
                            <CheckCircle2 className="h-3 w-3 shrink-0" />
                          )}
                          {connected ? "Connected" : "Disconnected"}
                        </span>
                      </div>
                      <p className="text-[12px] leading-relaxed text-[var(--dv-text-secondary)]">
                        {app.description}
                      </p>
                    </div>
                  </div>
                </div>

                {isEditing && !connected && (
                  <form
                    onSubmit={(e) =>
                      handleSubmitConnect(e, app.provider, app.displayName)
                    }
                    className="flex flex-col gap-2 rounded-lg border border-[var(--dv-border)] bg-[var(--dv-surface-low)] p-2.5"
                  >
                    <div className="flex items-center gap-2">
                      <KeyRound className="h-3.5 w-3.5 shrink-0 text-[var(--dv-text-secondary)]" />
                      <input
                        type="password"
                        value={apiKeyInput}
                        onChange={(e) => setApiKeyInput(e.target.value)}
                        placeholder={`Enter ${app.displayName} API key or token`}
                        autoFocus
                        className="w-full bg-transparent text-[12px] text-[var(--dv-text)] placeholder:text-[var(--dv-text-muted)] focus:outline-none"
                      />
                    </div>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingProvider(null);
                          setApiKeyInput("");
                        }}
                        className="rounded-lg border border-[var(--dv-border)] px-2.5 py-1 text-[11px] font-medium text-[var(--dv-text-secondary)] transition hover:bg-[var(--dv-hover)]"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={isBusy || !apiKeyInput.trim()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--dv-accent)] px-3 py-1 text-[11px] font-medium text-[var(--dv-accent-fg)] transition disabled:opacity-50"
                      >
                        {isBusy && (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        )}
                        Save & Connect
                      </button>
                    </div>
                  </form>
                )}

                <div className="flex items-center justify-between gap-2 border-t border-[var(--dv-border-subtle)] pt-3">
                  <div className="flex items-center gap-3 text-[11px] text-[var(--dv-text-secondary)]">
                    <span className="tabular-nums">
                      {state?.synced_records ?? 0} synced
                    </span>
                    {state?.last_synced_at && (
                      <span className="text-[var(--dv-text-muted)]">
                        · {state.last_synced_at}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {connected && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          handleSync(app.provider, app.displayName)
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--dv-border)] bg-[var(--dv-surface)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--dv-text)] transition hover:bg-[var(--dv-hover)] disabled:opacity-50"
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" />
                        )}
                        Sync
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        connected
                          ? handleDisconnect(app.provider, app.displayName)
                          : handleConnectClick(app.provider, app.displayName)
                      }
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-medium transition disabled:opacity-50 ${
                        connected
                          ? "border border-[var(--dv-border)] bg-[var(--dv-elevated)] text-[var(--dv-text-secondary)] hover:bg-[var(--dv-hover)] hover:text-[var(--dv-text)]"
                          : "bg-[var(--dv-accent)] text-[var(--dv-accent-fg)] hover:opacity-90"
                      }`}
                    >
                      {isBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      {connected ? "Disconnect" : "Connect"}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    );
  };

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-7 p-4 md:p-6">
      {/* Header + Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <h1 className="font-headline text-[22px] font-semibold leading-tight text-[var(--dv-text)]">
            Connected Apps
          </h1>
          <p className="text-[13px] text-[var(--dv-text-secondary)]">
            Manage live workspace connectors feeding organizational memory.
          </p>
        </div>

        <button
          type="button"
          onClick={() => loadStatus(true)}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--dv-border)] bg-[var(--dv-surface)] px-3 py-1.5 text-[12px] font-medium text-[var(--dv-text)] transition hover:bg-[var(--dv-hover)] disabled:opacity-50"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
          />
          Refresh
        </button>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-[var(--dv-border)] bg-[var(--state-conflict-bg)] px-4 py-3 text-[12px] text-[var(--state-conflict-fg)]">
          {errorMsg}
        </div>
      )}

      {/* 3 Summary Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="dv-card flex flex-col gap-1 rounded-xl border border-[var(--dv-border)] bg-[var(--dv-surface)] p-4">
          <span className="text-[11px] font-semibold tracking-[0.2px] text-[var(--state-verified)]">
            Connected Apps
          </span>
          <span className="font-headline text-[28px] font-semibold leading-[34px] tabular-nums text-[var(--dv-text)]">
            {connectedCount}
            <span className="ml-1 text-[15px] font-normal text-[var(--dv-text-muted)]">
              / {APP_CATALOG.length}
            </span>
          </span>
        </div>

        <div className="dv-card flex flex-col gap-1 rounded-xl border border-[var(--dv-border)] bg-[var(--dv-surface)] p-4">
          <span className="text-[11px] font-semibold tracking-[0.2px] text-[var(--dv-text-secondary)]">
            Synced Records
          </span>
          <span className="font-headline text-[28px] font-semibold leading-[34px] tabular-nums text-[var(--dv-text)]">
            {totalSynced}
          </span>
        </div>

        <div className="dv-card flex flex-col gap-1 rounded-xl border border-[var(--dv-border)] bg-[var(--dv-surface)] p-4">
          <span className="text-[11px] font-semibold tracking-[0.2px] text-[var(--state-caution)]">
            Active Alerts
          </span>
          <span className="font-headline text-[28px] font-semibold leading-[34px] tabular-nums text-[var(--dv-text)]">
            {openAlerts}
          </span>
        </div>
      </section>

      {renderSection(
        "Google Workspace",
        "Connect Gmail, Drive, Meet, and Calendar to index decisions and discussions.",
        "google"
      )}

      {renderSection(
        "Engineering & Team Tools",
        "Connect GitHub, Slack, and Microsoft Teams for code and incident context.",
        "engineering"
      )}
    </main>
  );
}
