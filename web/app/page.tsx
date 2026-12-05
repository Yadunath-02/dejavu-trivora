"use client";

import React, { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import {
  CheckCircle2,
  MessageSquare,
  Archive,
  Network,
  BarChart3,
  Plug,
} from "lucide-react";
import {
  getTimeline,
  type Citation,
  type MemoryCard,
  type TimelineEntry,
} from "@/lib/api";
import { MOCK_MEMORY_CARDS, MOCK_TIMELINE } from "@/lib/mockData";
import {
  INITIAL_ECHO_ALERTS,
  INITIAL_KNOWLEDGE_GAPS,
  type EchoPulseAlert,
  type KnowledgeGap,
  type UserRole,
  type WorkspacePreferences,
} from "@/lib/rolePerspective";
import { useHealthStatus } from "@/hooks/useHealthStatus";
import { useHotkeys } from "@/hooks/useHotkeys";
import Sidebar from "@/components/layout/Sidebar";
import TopBar from "@/components/layout/TopBar";
import WorkspaceView, {
  INITIAL_WORKSPACE_THREADS,
  type WorkspaceMessage,
  type WorkspaceThread,
} from "@/components/workspace/WorkspaceView";
import KnowledgeVaultView, {
  type VaultSubView,
} from "@/components/vault/KnowledgeVaultView";
import KnowledgeGraphView from "@/components/graph/KnowledgeGraphView";
import InsightsView from "@/components/insights/InsightsView";
import ConnectionsView from "@/components/ConnectionsView";
import AddKnowledgeDrawer from "@/components/shared/AddKnowledgeDrawer";
import CitationDrawer from "@/components/shared/CitationDrawer";
import CommandPalette, {
  type CommandTabId,
} from "@/components/shared/CommandPalette";
import SettingsDialog from "@/components/shared/SettingsDialog";

const PAGE_TITLES: Record<CommandTabId, string> = {
  workspace: "Workspace",
  vault: "Memory Vault",
  graph: "Knowledge Graph",
  insights: "Insights & Gaps",
  connections: "Connections",
};

const MOBILE_NAV: Array<{
  id: CommandTabId;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "workspace", shortLabel: "Workspace", icon: MessageSquare },
  { id: "vault", shortLabel: "Vault", icon: Archive },
  { id: "graph", shortLabel: "Graph", icon: Network },
  { id: "insights", shortLabel: "Insights", icon: BarChart3 },
  { id: "connections", shortLabel: "Apps", icon: Plug },
];

function subscribeStorage(cb: () => void) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("storage", cb);
  return () => window.removeEventListener("storage", cb);
}

function getLoginRoleSnapshot(): string {
  if (typeof window === "undefined") return "Founder";
  return window.localStorage.getItem("dejavu-login-role") || "Founder";
}

function getLoginRoleServer(): string {
  return "Founder";
}

function getAvatarForLoginRole(loginRole: string): string {
  if (loginRole === "Operations") return "OP";
  if (loginRole === "Finance") return "FI";
  return "EV";
}

let customThreadCounter = 0;

export default function HomePage() {
  const [activeTab, setActiveTab] = useState<CommandTabId>("workspace");
  const [, setVaultSubView] = useState<VaultSubView>("cards");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [addKnowledgeOpen, setAddKnowledgeOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pulseOpen, setPulseOpen] = useState(false);

  const loginRole = useSyncExternalStore(
    subscribeStorage,
    getLoginRoleSnapshot,
    getLoginRoleServer
  );
  const avatarLabel = getAvatarForLoginRole(loginRole);

  const [activeRole, setActiveRole] = useState<UserRole>("All Roles");
  const [mockMode, setMockMode] = useState(true);
  const [preferences, setPreferences] = useState<WorkspacePreferences>({
    autoScanOnIngest: true,
    compactCitations: false,
    notifyCollisions: true,
    notifyGaps: true,
  });

  const health = useHealthStatus(mockMode);

  const [cards, setCards] = useState<MemoryCard[]>(MOCK_MEMORY_CARDS);
  const [timelineEntries, setTimelineEntries] =
    useState<TimelineEntry[]>(MOCK_TIMELINE);
  const [gaps, setGaps] = useState<KnowledgeGap[]>(INITIAL_KNOWLEDGE_GAPS);
  const [alerts, setAlerts] = useState<EchoPulseAlert[]>(INITIAL_ECHO_ALERTS);
  const [readAlertIds, setReadAlertIds] = useState<string[]>([]);
  const [activeCitation, setActiveCitation] = useState<Citation | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [radarSeedQuery, setRadarSeedQuery] = useState<string | undefined>(
    undefined
  );

  const [threads, setThreads] = useState<WorkspaceThread[]>(
    INITIAL_WORKSPACE_THREADS
  );
  const [activeThreadId, setActiveThreadId] = useState<string>("rec-slowdown");

  const togglePalette = useCallback(
    () => setCommandPaletteOpen((open) => !open),
    []
  );
  const closePulse = useCallback(() => setPulseOpen(false), []);
  useHotkeys(togglePalette, closePulse);

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = setTimeout(() => setToastMessage(null), 3200);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  useEffect(() => {
    let cancelled = false;
    getTimeline(mockMode)
      .then((res) => {
        if (!cancelled && res.entries) {
          setTimelineEntries(res.entries);
        }
      })
      .catch(() => {
        // Explicit error shown in Memory Vault when Live API fails
      });
    return () => {
      cancelled = true;
    };
  }, [mockMode]);

  const handleNewChat = useCallback(() => {
    customThreadCounter += 1;
    const newId = `chat-new-${customThreadCounter}`;
    setThreads((prev) => {
      const cleaned = prev.filter((t) => !(t.id.startsWith("chat-new-") && t.messages.length === 0));
      return [
        ...cleaned.filter((t) => t.pinned),
        {
          id: newId,
          title: "New chat",
          messages: [],
          radarContext:
            "Project Beta: Slow /orders/summary API under peak traffic (2,340ms p99).",
        },
        ...cleaned.filter((t) => !t.pinned),
      ];
    });
    setActiveThreadId(newId);
    setRadarSeedQuery(undefined);
    setActiveTab("workspace");
  }, []);

  const handleSelectThread = useCallback((threadId: string) => {
    setActiveThreadId(threadId);
    setRadarSeedQuery(undefined);
    setActiveTab("workspace");
  }, []);

  const handleUpdateThreadMessages = useCallback(
    (
      threadId: string,
      nextMessages: WorkspaceMessage[],
      newTitleIfNew?: string
    ) => {
      setThreads((prev) =>
        prev.map((t) => {
          if (t.id !== threadId) return t;
          const updatedTitle =
            t.title === "New chat" && newTitleIfNew
              ? newTitleIfNew.slice(0, 38) + (newTitleIfNew.length > 38 ? "…" : "")
              : t.title;
          return {
            ...t,
            title: updatedTitle,
            messages: nextMessages,
          };
        })
      );
    },
    []
  );

  const handleCardsExtracted = useCallback((newCards: MemoryCard[]) => {
    setCards((prev) => {
      const existingIds = new Set(prev.map((c) => c.id));
      const unique = newCards.filter((c) => !existingIds.has(c.id));
      return [...unique, ...prev];
    });
  }, []);

  const handleIngestionComplete = useCallback(
    (docTitle: string, count: number) => {
      setAlerts((prev) => [
        {
          id: `pulse-ingest-${Date.now()}`,
          title: `Note saved: ${docTitle}`,
          detail: `Added ${count} verified record(s) to Memory Vault.`,
          severity: "reversal",
          timestamp: "Just now",
          targetTab: "vault",
          vaultSubView: "cards",
        },
        ...prev,
      ]);
    },
    []
  );

  const handleViewRadarInWorkspace = useCallback((query: string) => {
    setRadarSeedQuery(query);
    setActiveTab("workspace");
  }, []);

  const handleRequestDocumentation = useCallback((gapId: string) => {
    setGaps((prev) =>
      prev.map((g) => (g.id === gapId ? { ...g, status: "requested" } : g))
    );
    setToastMessage("Note assigned to owner");
  }, []);

  const handleInsufficientEvidence = useCallback(
    (question: string) => {
      setGaps((prev) => {
        const exists = prev.some(
          (g) => g.query.toLowerCase() === question.toLowerCase()
        );
        if (exists) return prev;
        return [
          {
            id: `gap-live-${prev.length + 1}`,
            query: question,
            missingInfo:
              "Query returned insufficient evidence during Workspace Q&A.",
            project: "Platform Core",
            askedCount: 1,
            lastAsked: "Just now",
            suggestedOwner: "Priya · Ops",
            status: "open",
          },
          ...prev,
        ];
      });
      if (preferences.notifyGaps) {
        setAlerts((prev) => {
          if (prev.some((a) => a.detail.includes(question))) return prev;
          return [
            {
              id: `pulse-gap-${Date.now()}`,
              title: "Unanswered Question Logged",
              detail: `No supporting note found for: "${question}"`,
              severity: "gap",
              timestamp: "Just now",
              targetTab: "insights",
            },
            ...prev,
          ];
        });
      }
    },
    [preferences.notifyGaps]
  );

  const handleSelectAlert = (alert: EchoPulseAlert) => {
    setReadAlertIds((prev) =>
      prev.includes(alert.id) ? prev : [...prev, alert.id]
    );
    setPulseOpen(false);
    if (alert.radarQuery) {
      handleViewRadarInWorkspace(alert.radarQuery);
      return;
    }
    if (alert.vaultSubView) {
      setVaultSubView(alert.vaultSubView);
    }
    setActiveTab(alert.targetTab);
  };

  const handleSwitchToMockMode = useCallback(() => {
    setMockMode(true);
    setToastMessage("Switched to Mock Mode");
  }, []);

  const visibleAlerts = alerts.filter((a) => {
    if (!preferences.notifyCollisions && a.severity === "collision") {
      return false;
    }
    if (!preferences.notifyGaps && a.severity === "gap") {
      return false;
    }
    return true;
  });

  return (
    <div className="flex min-h-screen flex-col bg-[var(--dv-bg)] text-[var(--dv-text)] lg:flex-row">
      {/* Desktop Left Sidebar */}
      <Sidebar
        activeTab={activeTab}
        collapsed={sidebarCollapsed}
        mockMode={mockMode}
        health={health}
        cardCount={cards.length}
        threads={threads.map((t) => ({
          id: t.id,
          title: t.title,
          pinned: t.pinned,
        }))}
        activeThreadId={activeThreadId}
        onSelectTab={setActiveTab}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        onSetMockMode={(mock) => {
          setMockMode(mock);
          showToast(mock ? "Mock mode enabled" : "Live API mode enabled");
        }}
        onOpenCommandPalette={() => setCommandPaletteOpen(true)}
        onNewChat={handleNewChat}
        onSelectThread={handleSelectThread}
      />

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col pb-20 lg:pb-0">
        <TopBar
          pageTitle={PAGE_TITLES[activeTab]}
          pulseOpen={pulseOpen}
          alerts={visibleAlerts}
          readAlertIds={readAlertIds}
          avatarLabel={avatarLabel}
          onTogglePulse={() => setPulseOpen((o) => !o)}
          onClosePulse={() => setPulseOpen(false)}
          onMarkAllAlertsRead={() =>
            setReadAlertIds(visibleAlerts.map((a) => a.id))
          }
          onSelectAlert={handleSelectAlert}
          onOpenSettings={() => setSettingsOpen(true)}
        />

        {activeTab === "workspace" && (
          <WorkspaceView
            mockMode={mockMode}
            threads={threads}
            activeThreadId={activeThreadId}
            radarSeedQuery={radarSeedQuery}
            onUpdateThreadMessages={handleUpdateThreadMessages}
            onInspectCitation={setActiveCitation}
            onOpenVaultEvolution={() => {
              setVaultSubView("evolution");
              setActiveTab("vault");
            }}
            onOpenAddKnowledge={() => setAddKnowledgeOpen(true)}
            onToast={showToast}
            onInsufficientEvidence={handleInsufficientEvidence}
            onSwitchToMockMode={handleSwitchToMockMode}
          />
        )}

        {activeTab === "vault" && (
          <KnowledgeVaultView
            mockMode={mockMode}
            cards={cards}
            onInspectCitation={setActiveCitation}
            onTimelineSync={setTimelineEntries}
            onSwitchToMockMode={handleSwitchToMockMode}
          />
        )}

        {activeTab === "graph" && <KnowledgeGraphView />}

        {activeTab === "insights" && (
          <InsightsView
            cards={cards}
            timelineEntries={timelineEntries}
            gaps={gaps}
            onRequestDocumentation={handleRequestDocumentation}
            onOpenVaultEvolution={() => {
              setVaultSubView("evolution");
              setActiveTab("vault");
            }}
            onInspectCitation={setActiveCitation}
          />
        )}

        {activeTab === "connections" && (
          <ConnectionsView mockMode={mockMode} onToast={showToast} />
        )}
      </div>

      {/* Mobile 5-Tab Bottom Navigation Bar */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-[var(--dv-border)] bg-[var(--dv-surface)] lg:hidden"
      >
        {MOBILE_NAV.map(({ id, shortLabel, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              aria-current={active ? "page" : undefined}
              onClick={() => setActiveTab(id)}
              className={`flex flex-col items-center justify-center gap-1 py-2 ${
                active
                  ? "text-[var(--dv-accent)]"
                  : "text-[var(--dv-text-secondary)]"
              }`}
            >
              <Icon className="h-4 w-4" />
              <span className="text-[11px] font-semibold tracking-[0.2px]">
                {shortLabel}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Global Slide-Over Drawers & Modals */}
      <AddKnowledgeDrawer
        open={addKnowledgeOpen}
        mockMode={mockMode}
        autoScanOnIngest={preferences.autoScanOnIngest}
        onClose={() => setAddKnowledgeOpen(false)}
        onToast={showToast}
        onCardsExtracted={handleCardsExtracted}
        onInspectCitation={setActiveCitation}
        onViewInWorkspace={handleViewRadarInWorkspace}
        onIngestionComplete={handleIngestionComplete}
      />

      <CommandPalette
        open={commandPaletteOpen}
        cards={cards}
        onClose={() => setCommandPaletteOpen(false)}
        onSelectTab={setActiveTab}
        onInspectCitation={setActiveCitation}
        onRunRadarQuery={handleViewRadarInWorkspace}
        onOpenAddKnowledge={() => setAddKnowledgeOpen(true)}
      />

      <CitationDrawer
        citation={activeCitation}
        mockMode={mockMode}
        onClose={() => setActiveCitation(null)}
        onToast={showToast}
      />

      <SettingsDialog
        open={settingsOpen}
        mockMode={mockMode}
        activeRole={activeRole}
        preferences={preferences}
        onClose={() => setSettingsOpen(false)}
        onSetMockMode={(mock) => {
          setMockMode(mock);
          showToast(mock ? "Mock mode enabled" : "Live API mode enabled");
        }}
        onChangeRole={(role) => {
          setActiveRole(role);
          showToast(`Role perspective: ${role}`);
        }}
        onUpdatePreferences={setPreferences}
      />

      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="dv-overlay fixed right-5 bottom-20 z-50 flex items-center gap-2 rounded-full border border-[var(--dv-border)] bg-[var(--dv-surface)] px-4 py-2 text-[12px] font-medium text-[var(--dv-text)] lg:bottom-5"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--state-verified)]" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
