import { useCallback, useEffect, useMemo, useState } from "react";
import { Menu } from "lucide-react";
import MemoryCardModal from "./components/MemoryCardModal";
import Sidebar, { DejaVuLogo } from "./components/Sidebar";
import {
  deleteConversation,
  fetchCards,
  fetchConversations,
  fetchConversationTurns,
  fetchDocuments,
  fetchStats,
  fetchTimeline,
} from "./lib/api";
import DevInspector from "./pages/DevInspector";
import AskView from "./views/AskView";
import ConnectedSourcesView from "./views/ConnectedSourcesView";
import KnowledgeHubView from "./views/KnowledgeHubView";
import RadarView from "./views/RadarView";
import TimelineVaultView from "./views/TimelineVaultView";

const SESSION_STORAGE_KEY = "dejavu_session_id";

function createFreshSessionId() {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `session-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function getOrCreateSessionId() {
  try {
    const existing = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (existing) return existing;
    const created = createFreshSessionId();
    window.sessionStorage.setItem(SESSION_STORAGE_KEY, created);
    return created;
  } catch {
    return createFreshSessionId();
  }
}

export default function App() {
  const isDevRoute =
    typeof window !== "undefined" &&
    window.location.pathname.replace(/\/+$/, "") === "/dev";

  if (isDevRoute) {
    return <DevInspector />;
  }

  return <MainWorkspace />;
}

function MainWorkspace() {
  const [activeTab, setActiveTab] = useState("ask");
  const [oauthBanner, setOauthBanner] = useState(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [stats, setStats] = useState(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const [statsError, setStatsError] = useState(false);

  const [documents, setDocuments] = useState([]);
  const [docsLoading, setDocsLoading] = useState(true);
  const [docsError, setDocsError] = useState(false);

  const [allCards, setAllCards] = useState([]);
  const [timelineLinks, setTimelineLinks] = useState([]);
  const [workspaceVersion, setWorkspaceVersion] = useState(0);

  const [selectedCard, setSelectedCard] = useState(null);
  const [selectedCardLinks, setSelectedCardLinks] = useState([]);

  const [qaSessionId, setQaSessionId] = useState(getOrCreateSessionId);
  const [qaHistory, setQaHistory] = useState([]);
  const [conversations, setConversations] = useState([]);

  const refreshConversationsList = useCallback(async () => {
    try {
      const list = await fetchConversations();
      setConversations(list);
    } catch {
      // Ignore sidebar refresh errors
    }
  }, []);

  const loadWorkspaceOverview = useCallback(async () => {
    setStatsLoading(true);
    setDocsLoading(true);
    setStatsError(false);
    setDocsError(false);

    try {
      const [statsRes, docsRes, cardsRes, tlRes, convRes] = await Promise.allSettled([
        fetchStats(),
        fetchDocuments(),
        fetchCards(),
        fetchTimeline(),
        fetchConversations(),
      ]);

      if (statsRes.status === "fulfilled") {
        setStats(statsRes.value);
      } else {
        setStatsError(true);
      }

      if (docsRes.status === "fulfilled") {
        setDocuments(docsRes.value);
      } else {
        setDocsError(true);
      }

      if (cardsRes.status === "fulfilled") {
        setAllCards(cardsRes.value);
      }

      if (tlRes.status === "fulfilled") {
        setTimelineLinks(tlRes.value?.links || []);
      }

      if (convRes.status === "fulfilled") {
        setConversations(convRes.value);
      }

      setWorkspaceVersion((v) => v + 1);
    } finally {
      setStatsLoading(false);
      setDocsLoading(false);
    }
  }, []);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const tab = params.get("tab");
      const connectedProvider = params.get("connected");
      const gmailConnected = params.get("gmail_connected");
      const oauthError = params.get("oauth_error") || params.get("gmail_error");
      const oauthProvider = params.get("oauth_provider");
      const oauthStatus = params.get("oauth_status");

      if (tab === "sources" || connectedProvider || gmailConnected === "1" || oauthError) {
        setActiveTab("sources");
      }
      if (connectedProvider) {
        setOauthBanner({
          provider: connectedProvider,
          status: "connected",
          account: "",
          message: "",
        });
        window.history.replaceState({}, document.title, window.location.pathname);
      } else if (gmailConnected === "1") {
        setOauthBanner({
          provider: "gmail",
          status: "connected",
          account: "",
          message: "",
        });
        window.history.replaceState({}, document.title, window.location.pathname);
      } else if (oauthError) {
        setOauthBanner({
          provider: "google",
          status: "error",
          account: "",
          message: oauthError,
        });
        window.history.replaceState({}, document.title, window.location.pathname);
      } else if (oauthProvider && oauthStatus) {
        setOauthBanner({
          provider: oauthProvider,
          status: oauthStatus,
          account: params.get("account") || "",
          message: params.get("oauth_message") || "",
        });
        window.history.replaceState({}, document.title, window.location.pathname);
      }
    } catch {
      // Ignore query parsing errors
    }
    loadWorkspaceOverview();
  }, [loadWorkspaceOverview]);

  const projects = useMemo(() => {
    const set = new Set();
    for (const d of documents) {
      if (d?.project && String(d.project).trim()) {
        set.add(String(d.project).trim());
      }
    }
    for (const c of allCards) {
      if (c?.project && String(c.project).trim()) {
        set.add(String(c.project).trim());
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [documents, allCards]);

  function handleOpenCard(card, explicitLinks) {
    setSelectedCard(card);
    setSelectedCardLinks(Array.isArray(explicitLinks) ? explicitLinks : timelineLinks);
  }

  function handleClearChat() {
    setQaHistory([]);
    try {
      const nextId = createFreshSessionId();
      window.sessionStorage.setItem(SESSION_STORAGE_KEY, nextId);
      setQaSessionId(nextId);
    } catch {
      // Ignore storage errors
    }
    setActiveTab("ask");
  }

  async function handleSelectConversation(targetSessionId) {
    try {
      const turns = await fetchConversationTurns(targetSessionId);
      setQaSessionId(targetSessionId);
      window.sessionStorage.setItem(SESSION_STORAGE_KEY, targetSessionId);
      setQaHistory(turns);
      setActiveTab("ask");
    } catch {
      // Ignore restore errors
    }
  }

  async function handleDeleteConversation(targetSessionId) {
    try {
      await deleteConversation(targetSessionId);
      setConversations((prev) => prev.filter((c) => c.session_id !== targetSessionId));
      if (targetSessionId === qaSessionId) {
        handleClearChat();
      }
    } catch {
      // Ignore delete errors
    }
  }

  return (
    <div className="flex min-h-screen overflow-x-hidden bg-zinc-50 text-zinc-900">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        stats={stats}
        statsLoading={statsLoading}
        statsError={statsError}
        onRefreshStats={loadWorkspaceOverview}
        conversations={conversations}
        activeSessionId={qaSessionId}
        onNewChat={handleClearChat}
        onSelectConversation={handleSelectConversation}
        onDeleteConversation={handleDeleteConversation}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile Header */}
        <header className="sticky top-0 z-10 flex items-center justify-between border-b border-zinc-200 bg-white/95 px-4 py-3 backdrop-blur-md lg:hidden">
          <div className="flex items-center gap-2.5">
            <DejaVuLogo className="h-7 w-7" />
            <span className="text-[15px] font-bold text-zinc-950">DejaVu</span>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Open navigation menu"
            className="rounded-lg border border-zinc-300 bg-white p-2 text-zinc-800 hover:bg-zinc-50"
          >
            <Menu className="h-4 w-4" />
          </button>
        </header>

        {/* Main Workspace Canvas */}
        <main className="flex-1 px-6 py-7 sm:px-8 sm:py-8">
          {activeTab === "hub" && (
            <KnowledgeHubView
              stats={stats}
              projects={projects}
              cards={allCards}
              documents={documents}
              docsLoading={docsLoading}
              docsError={docsError}
              onRefreshWorkspace={loadWorkspaceOverview}
              onSelectCard={(card) => handleOpenCard(card)}
            />
          )}
          {activeTab === "ask" && (
            <AskView
              projects={projects}
              cards={allCards}
              documents={documents}
              sessionId={qaSessionId}
              history={qaHistory}
              setHistory={setQaHistory}
              onClearChat={handleClearChat}
              onConversationUpdated={refreshConversationsList}
              onRefreshWorkspace={loadWorkspaceOverview}
              onGoToHub={() => setActiveTab("hub")}
            />
          )}
          {activeTab === "radar" && (
            <RadarView
              projects={projects}
              cards={allCards}
              onSelectCard={(card) => handleOpenCard(card)}
              onGoToHub={() => setActiveTab("hub")}
            />
          )}
          {activeTab === "timeline" && (
            <TimelineVaultView
              projects={projects}
              workspaceVersion={workspaceVersion}
              onSelectCard={handleOpenCard}
            />
          )}
          {activeTab === "sources" && (
            <ConnectedSourcesView
              oauthBanner={oauthBanner}
              onDismissOauthBanner={() => setOauthBanner(null)}
              onRefreshWorkspace={loadWorkspaceOverview}
            />
          )}
        </main>
      </div>

      <MemoryCardModal
        card={selectedCard}
        links={selectedCardLinks}
        onClose={() => setSelectedCard(null)}
      />
    </div>
  );
}
