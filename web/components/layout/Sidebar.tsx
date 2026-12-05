"use client";

import React from "react";
import {
  MessageSquare,
  Archive,
  Network,
  BarChart3,
  Plug,
  Search,
  PanelLeftClose,
  PanelLeftOpen,
  SquarePen,
  Pin,
} from "lucide-react";
import type { HealthResponse } from "@/lib/api";
import DejaVuLogo from "@/components/brand/DejaVuLogo";
import type { CommandTabId } from "@/components/shared/CommandPalette";

export interface WorkspaceThreadSummary {
  id: string;
  title: string;
  pinned?: boolean;
}

interface SidebarProps {
  activeTab: CommandTabId;
  collapsed: boolean;
  mockMode: boolean;
  health: HealthResponse;
  cardCount: number;
  threads: WorkspaceThreadSummary[];
  activeThreadId: string;
  onSelectTab: (tab: CommandTabId) => void;
  onToggleCollapse: () => void;
  onSetMockMode: (mock: boolean) => void;
  onOpenCommandPalette: () => void;
  onNewChat: () => void;
  onSelectThread: (threadId: string) => void;
}

const NAV_ITEMS: Array<{
  id: CommandTabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "workspace", label: "Workspace", icon: MessageSquare },
  { id: "vault", label: "Memory Vault", icon: Archive },
  { id: "graph", label: "Knowledge Graph", icon: Network },
  { id: "insights", label: "Insights & Gaps", icon: BarChart3 },
  { id: "connections", label: "Connections", icon: Plug },
];

export default function Sidebar({
  activeTab,
  collapsed,
  mockMode,
  health,
  cardCount,
  threads,
  activeThreadId,
  onSelectTab,
  onToggleCollapse,
  onSetMockMode,
  onOpenCommandPalette,
  onNewChat,
  onSelectThread,
}: SidebarProps) {
  const statusDotColor =
    mockMode || health.status === "ok"
      ? "bg-[var(--state-verified)]"
      : health.status === "degraded"
      ? "bg-[var(--state-caution)]"
      : "bg-[var(--state-conflict)]";

  const pinnedThreads = threads.filter((t) => t.pinned);
  const recentThreads = threads.filter((t) => !t.pinned);

  return (
    <aside
      id="app-sidebar"
      className={`sticky top-0 hidden h-screen shrink-0 flex-col border-r border-[var(--dv-border)] bg-[var(--dv-sidebar)] transition-[width] duration-150 lg:flex ${
        collapsed ? "w-[72px]" : "w-60"
      }`}
    >
      {/* Top Brand Header: DejaVu Logo ONLY + Search + Collapse */}
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-[var(--dv-border)] px-3.5">
        {collapsed ? (
          <button
            type="button"
            onClick={() => onSelectTab("workspace")}
            className="mx-auto flex items-center justify-center focus:outline-none"
            aria-label="DejaVu Workspace"
          >
            <DejaVuLogo variant="icon" size={24} />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onSelectTab("workspace")}
            className="flex items-center text-left focus:outline-none"
          >
            <DejaVuLogo variant="horizontal" size={24} />
          </button>
        )}

        {!collapsed && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onOpenCommandPalette}
              aria-label="Search chats"
              title="Search (Cmd/Ctrl+K)"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--dv-text-secondary)] transition hover:bg-[var(--dv-elevated)] hover:text-[var(--dv-text)]"
            >
              <Search className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--dv-text-secondary)] transition hover:bg-[var(--dv-elevated)] hover:text-[var(--dv-text)]"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      {collapsed && (
        <div className="flex flex-col items-center gap-1 border-b border-[var(--dv-border)] py-2">
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label="Expand sidebar"
            title="Expand sidebar"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--dv-text-secondary)] transition hover:bg-[var(--dv-elevated)] hover:text-[var(--dv-text)]"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onOpenCommandPalette}
            aria-label="Search chats"
            title="Search (Cmd/Ctrl+K)"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--dv-text-secondary)] transition hover:bg-[var(--dv-elevated)] hover:text-[var(--dv-text)]"
          >
            <Search className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* 4 Primary Navigation Tabs */}
      <nav
        aria-label="Primary navigation"
        className="flex flex-col gap-1 px-3 py-3"
      >
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              aria-current={active ? "page" : undefined}
              onClick={() => onSelectTab(id)}
              title={collapsed ? label : undefined}
              className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition ${
                collapsed ? "justify-center" : "text-left"
              } ${
                active
                  ? "bg-[var(--dv-accent)] text-[var(--dv-accent-fg)]"
                  : "text-[var(--dv-text-secondary)] hover:bg-[var(--dv-hover)] hover:text-[var(--dv-text)]"
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {!collapsed && <span className="truncate">{label}</span>}
            </button>
          );
        })}
      </nav>

      {/* ChatGPT/Gemini-Style Chat History Section */}
      {!collapsed ? (
        <div className="flex flex-1 flex-col gap-4 overflow-y-auto border-t border-[var(--dv-border)] px-3 py-3">
          <button
            type="button"
            onClick={onNewChat}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium text-[var(--dv-text)] transition hover:bg-[var(--dv-hover)]"
          >
            <SquarePen className="h-4 w-4 shrink-0 text-[var(--dv-text-secondary)]" />
            <span>New chat</span>
          </button>

          {pinnedThreads.length > 0 && (
            <div className="flex flex-col gap-0.5">
              <span className="px-2.5 pb-1 text-[11px] font-semibold tracking-[0.3px] text-[var(--dv-text-secondary)]">
                Pinned
              </span>
              {pinnedThreads.map((thread) => {
                const isSelected =
                  activeTab === "workspace" && activeThreadId === thread.id;
                return (
                  <button
                    key={thread.id}
                    type="button"
                    onClick={() => onSelectThread(thread.id)}
                    className={`flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] transition ${
                      isSelected
                        ? "bg-[var(--dv-hover)] font-medium text-[var(--dv-text)]"
                        : "text-[var(--dv-text-secondary)] hover:bg-[var(--dv-hover)] hover:text-[var(--dv-text)]"
                    }`}
                  >
                    <Pin className="h-3.5 w-3.5 shrink-0 opacity-70" />
                    <span className="truncate">{thread.title}</span>
                  </button>
                );
              })}
            </div>
          )}

          {recentThreads.length > 0 && (
            <div className="flex flex-col gap-0.5">
              <span className="px-2.5 pb-1 text-[11px] font-semibold tracking-[0.3px] text-[var(--dv-text-secondary)]">
                Recents
              </span>
              {recentThreads.map((thread) => {
                const isSelected =
                  activeTab === "workspace" && activeThreadId === thread.id;
                return (
                  <button
                    key={thread.id}
                    type="button"
                    onClick={() => onSelectThread(thread.id)}
                    className={`flex w-full items-center rounded-xl px-2.5 py-1.5 text-left text-[12.5px] transition ${
                      isSelected
                        ? "bg-[var(--dv-hover)] font-medium text-[var(--dv-text)]"
                        : "text-[var(--dv-text-secondary)] hover:bg-[var(--dv-hover)] hover:text-[var(--dv-text)]"
                    }`}
                  >
                    <span className="truncate">{thread.title}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center border-t border-[var(--dv-border)] py-3">
          <button
            type="button"
            onClick={onNewChat}
            title="New chat"
            aria-label="New chat"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--dv-text)] transition hover:bg-[var(--dv-hover)]"
          >
            <SquarePen className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Footer: Verified Record Count + Compact Mock / Live API Toggle */}
      <div className="shrink-0 border-t border-[var(--dv-border)] px-3 py-3">
        {collapsed ? (
          <button
            type="button"
            onClick={() => onSetMockMode(!mockMode)}
            title={
              mockMode
                ? "Mock mode active — click for Live API"
                : "Live API mode — click for Mock"
            }
            className="mx-auto flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--dv-border)] bg-[var(--dv-surface)]"
          >
            <span className={`h-2 w-2 rounded-full ${statusDotColor}`} />
          </button>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <span
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDotColor}`}
                title={mockMode ? "Mock Mode" : `Live API (${health.status})`}
              />
              <span className="truncate text-[12px] text-[var(--dv-text-secondary)]">
                {cardCount} verified records
              </span>
            </div>

            <div
              role="group"
              aria-label="API Mode"
              className="inline-flex shrink-0 items-center rounded-full border border-[var(--dv-border)] bg-[var(--dv-surface)] p-0.5"
            >
              <button
                type="button"
                onClick={() => onSetMockMode(true)}
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold transition ${
                  mockMode
                    ? "bg-[var(--dv-accent)] text-[var(--dv-accent-fg)]"
                    : "text-[var(--dv-text-secondary)] hover:text-[var(--dv-text)]"
                }`}
              >
                Mock
              </button>
              <button
                type="button"
                onClick={() => onSetMockMode(false)}
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold transition ${
                  !mockMode
                    ? "bg-[var(--dv-accent)] text-[var(--dv-accent-fg)]"
                    : "text-[var(--dv-text-secondary)] hover:text-[var(--dv-text)]"
                }`}
              >
                Live
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
