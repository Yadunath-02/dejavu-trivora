import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  Calendar,
  CheckCircle2,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FolderGit2,
  Info,
  KeyRound,
  Mail,
  MessageSquare,
  RefreshCw,
  Users,
  X,
} from "lucide-react";
import {
  connectProviderWithKey,
  disconnectProvider,
  fetchIntegrationsStatus,
  fetchProviderAuthUrl,
  syncProviderNow,
} from "../lib/api";

const GOOGLE_PROVIDERS = new Set(["gmail", "google_drive", "google_calendar"]);

const TOKEN_PLACEHOLDERS = {
  github: "ghp_... (GitHub Personal Access Token)",
  slack: "xoxb-... (Slack Bot OAuth Token)",
  microsoft_teams: "Paste Microsoft Graph Access Token...",
};

const CONNECTOR_SECTIONS = [
  {
    id: "google",
    title: "Google Workspace",
    items: [
      {
        provider: "gmail",
        name: "Gmail",
        description: "Capture decisions and context from email threads.",
        Icon: Mail,
        iconBg: "bg-rose-50 border-rose-200 text-rose-700",
      },
      {
        provider: "google_drive",
        name: "Google Drive",
        description: "Index shared RFCs, docs, and project files.",
        Icon: FileSpreadsheet,
        iconBg: "bg-amber-50 border-amber-200 text-amber-800",
      },
      {
        provider: "google_calendar",
        name: "Google Calendar",
        description: "Link meetings and owners to project timelines.",
        Icon: Calendar,
        iconBg: "bg-sky-50 border-sky-200 text-sky-700",
      },
    ],
  },
  {
    id: "engineering",
    title: "Engineering & Team Tools",
    items: [
      {
        provider: "github",
        name: "GitHub",
        description: "Track PR discussions, issues, and architecture docs.",
        Icon: FolderGit2,
        iconBg: "bg-zinc-900 border-zinc-800 text-white",
      },
      {
        provider: "slack",
        name: "Slack",
        description: "Surface key decisions from team channels.",
        Icon: MessageSquare,
        iconBg: "bg-purple-50 border-purple-200 text-purple-700",
      },
      {
        provider: "microsoft_teams",
        name: "Microsoft Teams",
        description: "Sync channel updates and meeting notes.",
        Icon: Users,
        iconBg: "bg-indigo-50 border-indigo-200 text-indigo-700",
      },
    ],
  },
];

function attachLightDismissFallback(dialogEl, onClose) {
  if (!dialogEl || "closedBy" in HTMLDialogElement.prototype) return () => {};
  const handler = (event) => {
    if (event.target !== dialogEl) return;
    const rect = dialogEl.getBoundingClientRect();
    const inside =
      rect.top <= event.clientY &&
      event.clientY <= rect.top + rect.height &&
      rect.left <= event.clientX &&
      event.clientX <= rect.left + rect.width;
    if (!inside) onClose();
  };
  dialogEl.addEventListener("click", handler);
  return () => dialogEl.removeEventListener("click", handler);
}

export default function ConnectedSourcesView({ oauthBanner, onDismissOauthBanner, onRefreshWorkspace }) {
  const [statusData, setStatusData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null); // { tone: "success" | "info" | "error", text: string }
  const [busyProvider, setBusyProvider] = useState("");
  const [startingGoogleOAuth, setStartingGoogleOAuth] = useState(false);

  // Direct API Key Modal State
  const connectDialogRef = useRef(null);
  const connectTitleId = useId();
  const [modalApp, setModalApp] = useState(null);
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [showApiKey, setShowApiKey] = useState(false);
  const [modalError, setModalError] = useState("");
  const [savingKey, setSavingKey] = useState(false);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchIntegrationsStatus();
      setStatusData(res);
    } catch (err) {
      setToast({ tone: "error", text: err.message || "Unable to load connected apps status." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    const dlg = connectDialogRef.current;
    if (!dlg) return;
    if (modalApp) {
      if (!dlg.open) dlg.showModal();
    } else if (dlg.open) {
      dlg.close();
    }
    return attachLightDismissFallback(dlg, () => setModalApp(null));
  }, [modalApp]);

  function openConnectModal(appMeta) {
    setApiKeyInput("");
    setShowApiKey(false);
    setModalError("");
    setModalApp(appMeta);
  }

  async function handleSaveKeySubmit(e) {
    e.preventDefault();
    if (!modalApp) return;
    const trimmed = apiKeyInput.trim();
    if (!trimmed || trimmed.length < 4) {
      setModalError("Enter a valid API Key or Access Token (at least 4 characters).");
      return;
    }

    setSavingKey(true);
    setModalError("");
    try {
      const res = await connectProviderWithKey(modalApp.provider, trimmed);
      setToast({
        tone: "success",
        text: `${modalApp.name} connected cleanly (${res.masked_key}).`,
      });
      setModalApp(null);
      setApiKeyInput("");
      await loadStatus();
    } catch (err) {
      setModalError(err.message || "Failed to save API key.");
    } finally {
      setSavingKey(false);
    }
  }

  async function handleDisconnect(appMeta) {
    setToast(null);
    setBusyProvider(appMeta.provider);
    try {
      await disconnectProvider(appMeta.provider);
      setToast({ tone: "info", text: `${appMeta.name} disconnected and saved key removed.` });
      await loadStatus();
    } catch (err) {
      setToast({ tone: "error", text: err.message || `Could not disconnect ${appMeta.name}.` });
    } finally {
      setBusyProvider("");
    }
  }

  async function handleGoogleOAuthConnect(provider) {
    setStartingGoogleOAuth(true);
    setModalError("");
    try {
      const res = await fetchProviderAuthUrl(provider);
      if (res?.auth_url) {
        window.location.assign(res.auth_url);
      }
    } catch (err) {
      setModalError(err.message || "Unable to start Google sign-in right now.");
      setStartingGoogleOAuth(false);
    }
  }

  async function handleSyncNow(appMeta) {
    setToast(null);
    setBusyProvider(appMeta.provider);
    try {
      const res = await syncProviderNow(appMeta.provider);
      const syncedCount = res.synced_threads ?? res.items_ingested ?? 0;
      const linksCount = res.links_created ?? 0;
      const conflictsCount = res.conflicts_found ?? res.conflicts_detected ?? 0;
      setToast({
        tone: "success",
        text: `${appMeta.name} synced: ${syncedCount} ${appMeta.provider === "gmail" ? "threads" : "items"}, ${
          res.cards_created || 0
        } cards, ${linksCount} links${conflictsCount ? ` (${conflictsCount} conflict${conflictsCount > 1 ? "s" : ""})` : ""}.`,
      });
      await loadStatus();
      await onRefreshWorkspace?.();
    } catch (err) {
      setToast({ tone: "error", text: err.message || `Sync failed for ${appMeta.name}.` });
    } finally {
      setBusyProvider("");
    }
  }

  const connectorsByKey = {};
  for (const conn of statusData?.connectors || []) {
    connectorsByKey[conn.provider] = conn;
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Clean Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-bold tracking-tight text-zinc-950">Connected Apps</h1>
          <p className="mt-1 text-[14px] text-zinc-600">
            Connect your workspace tools so DejaVu automatically captures decisions, meetings, and threads.
          </p>
        </div>

        <button
          type="button"
          onClick={loadStatus}
          disabled={loading}
          aria-label="Refresh connected apps"
          title="Refresh connected apps"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-700 transition hover:bg-zinc-50 hover:text-zinc-950 disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
        </button>
      </div>

      {/* Google OAuth Callback Banner */}
      {oauthBanner && (
        <div
          role={oauthBanner.status === "error" ? "alert" : "status"}
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-[14px] ${
            oauthBanner.status === "connected"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-rose-200 bg-rose-50 text-rose-900"
          }`}
        >
          <span>
            {oauthBanner.status === "connected"
              ? `${String(oauthBanner.provider || "Google").replace("_", " ")} connected via Google OAuth. Click Sync now to import records.`
              : `Google OAuth error: ${oauthBanner.message || "Authorization failed."}`}
          </span>
          <button
            type="button"
            onClick={onDismissOauthBanner}
            aria-label="Dismiss OAuth notice"
            className="rounded p-1 hover:bg-black/5"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Friendly Status Toast */}
      {toast && (
        <div
          role={toast.tone === "error" ? "alert" : "status"}
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-[14px] ${
            toast.tone === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : toast.tone === "error"
              ? "border-rose-200 bg-rose-50 text-rose-900"
              : "border-zinc-200 bg-white text-zinc-800 shadow-2xs"
          }`}
        >
          <div className="flex items-center gap-2.5">
            {toast.tone === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <Info className="h-4 w-4 shrink-0 text-[#B8821D]" />
            )}
            <span>{toast.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss message"
            className="rounded p-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Compact Single-Row KPI Stat Tiles */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="flex items-center justify-between rounded-xl border border-zinc-200 bg-white px-4 py-3">
          <span className="text-[13px] font-medium text-zinc-600">Connected Apps</span>
          <span className="text-[18px] font-bold tabular-nums text-zinc-950">
            {statusData ? `${statusData.connected_count} / ${statusData.total_connectors}` : "0 / 6"}
          </span>
        </div>
        <div className="flex items-center justify-between rounded-xl border border-zinc-200 bg-white px-4 py-3">
          <span className="text-[13px] font-medium text-zinc-600">Synced Records</span>
          <span className="text-[18px] font-bold tabular-nums text-zinc-950">
            {statusData ? statusData.synced_records : 0}
          </span>
        </div>
        <div className="flex items-center justify-between rounded-xl border border-zinc-200 bg-white px-4 py-3">
          <span className="text-[13px] font-medium text-zinc-600">Active Alerts</span>
          <span className="text-[18px] font-bold tabular-nums text-zinc-950">
            {statusData ? statusData.open_alerts : 0}
          </span>
        </div>
      </div>

      {/* Gemini Apps-Style Sectioned 3-Column Connector Grids */}
      {CONNECTOR_SECTIONS.map((section) => (
        <section key={section.id} className="space-y-3">
          <h2 className="text-[14px] font-semibold tracking-tight text-zinc-900">{section.title}</h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {section.items.map((item) => {
              const live = connectorsByKey[item.provider];
              const isConnected = Boolean(live?.connected);
              const maskedKey = live?.masked_key || "";
              const isBusy = busyProvider === item.provider;
              const Icon = item.Icon;

              return (
                <article
                  key={item.provider}
                  className="flex flex-col justify-between rounded-xl border border-zinc-200 bg-white p-5 transition hover:border-zinc-300"
                >
                  <div>
                    {/* Top Row: Icon + App Name | Toggle Switch */}
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <div
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${item.iconBg}`}
                        >
                          <Icon className="h-4 w-4" />
                        </div>
                        <h3 className="truncate text-[15px] font-semibold text-zinc-950">{item.name}</h3>
                      </div>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={isConnected}
                        aria-label={`Toggle ${item.name} connection`}
                        disabled={isBusy}
                        onClick={() => (isConnected ? handleDisconnect(item) : openConnectModal(item))}
                        className={`relative inline-flex h-6 w-10 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E2A93B] disabled:opacity-50 ${
                          isConnected
                            ? "border-[#E2A93B] bg-[#E2A93B]"
                            : "border-zinc-300 bg-zinc-200"
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                            isConnected ? "translate-x-5" : "translate-x-0.5"
                          }`}
                        />
                      </button>
                    </div>

                    {/* Middle: Concise 1-2 line description */}
                    <p className="mt-3 text-sm leading-relaxed text-zinc-600">{item.description}</p>
                  </div>

                  {/* Bottom Row: Subtle status/masked key + Connect / Sync now */}
                  <div className="mt-5 flex items-center justify-between gap-2 border-t border-zinc-100 pt-3">
                    {isConnected ? (
                      <>
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                            Connected
                          </span>
                          {maskedKey && (
                            <span className="truncate font-mono text-[11px] text-zinc-500">{maskedKey}</span>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleSyncNow(item)}
                          className="shrink-0 rounded-lg bg-[#E2A93B] px-3 py-1.5 text-[12px] font-semibold text-zinc-950 transition hover:bg-[#d59a2c] disabled:opacity-50"
                        >
                          {isBusy ? "Syncing..." : "Sync now"}
                        </button>
                      </>
                    ) : (
                      <>
                        <span className="text-[12px] font-medium text-zinc-400">Not connected</span>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => openConnectModal(item)}
                          className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-[12px] font-semibold text-zinc-800 transition hover:border-[#E2A93B] hover:bg-zinc-50 disabled:opacity-50"
                        >
                          Connect
                        </button>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ))}

      {/* Native <dialog> Direct API Key / Access Token Modal */}
      <dialog
        ref={connectDialogRef}
        closedby="any"
        aria-labelledby={connectTitleId}
        className="m-auto w-full max-w-md rounded-xl border border-zinc-200 bg-white p-6 text-zinc-900 shadow-xl"
      >
        {modalApp && (
          <form onSubmit={handleSaveKeySubmit} className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E2A93B]/40 bg-[#E2A93B]/15 text-[#B8821D]">
                  <KeyRound className="h-4 w-4" />
                </div>
                <div>
                  <h1 id={connectTitleId} className="text-[17px] font-bold text-zinc-950">
                    Connect {modalApp.name}
                  </h1>
                  <p className="text-[12px] text-zinc-500">{modalApp.description}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalApp(null)}
                aria-label="Close connection dialog"
                className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {(GOOGLE_PROVIDERS.has(modalApp.provider) || modalApp.provider === "github") && (
              <div className="space-y-3">
                <button
                  type="button"
                  disabled={startingGoogleOAuth}
                  onClick={() => handleGoogleOAuthConnect(modalApp.provider)}
                  className="flex w-full items-center justify-center gap-2.5 rounded-lg bg-[#E2A93B] px-4 py-2.5 text-[14px] font-semibold text-zinc-950 shadow-2xs transition hover:bg-[#d59a2c] disabled:opacity-50"
                >
                  {modalApp.provider === "github" ? (
                    <FolderGit2 className="h-4 w-4" />
                  ) : (
                    <Mail className="h-4 w-4" />
                  )}
                  {startingGoogleOAuth
                    ? `Redirecting to ${modalApp.provider === "github" ? "GitHub" : "Google"}...`
                    : `Continue with ${modalApp.provider === "github" ? "GitHub" : "Google"}`}
                </button>
                <div className="relative flex items-center py-1">
                  <div className="grow border-t border-zinc-200" />
                  <span className="mx-3 shrink text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                    or paste an access token
                  </span>
                  <div className="grow border-t border-zinc-200" />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="api-key-input" className="mb-1.5 block text-[13px] font-semibold text-zinc-800">
                API Key / Access Token
              </label>
              <div className="relative">
                <input
                  id="api-key-input"
                  name="api_key"
                  type={showApiKey ? "text" : "password"}
                  autoFocus
                  required
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck="false"
                  value={apiKeyInput}
                  onChange={(e) => {
                    setApiKeyInput(e.target.value);
                    if (modalError) setModalError("");
                  }}
                  placeholder={TOKEN_PLACEHOLDERS[modalApp.provider] || "Paste API key or access token..."}
                  className="w-full rounded-lg border border-zinc-300 bg-white py-2.5 pl-3.5 pr-10 text-[15px] text-zinc-900 placeholder:text-zinc-400 focus:border-[#E2A93B] focus:outline-none focus:ring-2 focus:ring-[#E2A93B]/25"
                />
                <button
                  type="button"
                  onClick={() => setShowApiKey((v) => !v)}
                  aria-pressed={showApiKey}
                  aria-label={showApiKey ? "Hide API key" : "Show API key"}
                  className="absolute inset-y-0 right-2 flex items-center rounded px-1.5 text-zinc-500 hover:text-zinc-900"
                >
                  {showApiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {modalError && (
                <p role="alert" className="mt-1.5 text-[12px] font-medium text-rose-700">
                  {modalError}
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalApp(null)}
                className="rounded-lg border border-zinc-200 bg-white px-4 py-2 text-[14px] font-medium text-zinc-700 hover:bg-zinc-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingKey}
                className="rounded-lg bg-[#E2A93B] px-4 py-2 text-[14px] font-semibold text-zinc-950 transition hover:bg-[#d59a2c] disabled:opacity-50"
              >
                {savingKey ? "Connecting..." : "Save & Connect"}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </div>
  );
}
