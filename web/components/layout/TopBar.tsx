"use client";

import React, { useEffect, useRef } from "react";
import Link from "next/link";
import {
  Bell,
  Sun,
  Moon,
  Monitor,
  ShieldAlert,
  AlertTriangle,
  GitCommitHorizontal,
  HelpCircle,
  Settings,
  LogIn,
} from "lucide-react";
import {
  useTheme,
  type ThemePreference,
} from "@/components/theme/ThemeProvider";
import DejaVuLogo from "@/components/brand/DejaVuLogo";
import type { EchoPulseAlert } from "@/lib/rolePerspective";

interface TopBarProps {
  pageTitle: string;
  pulseOpen: boolean;
  alerts: EchoPulseAlert[];
  readAlertIds: string[];
  avatarLabel: string;
  onTogglePulse: () => void;
  onClosePulse: () => void;
  onMarkAllAlertsRead: () => void;
  onSelectAlert: (alert: EchoPulseAlert) => void;
  onOpenSettings: () => void;
}

function getAlertBadgeStyle(severity: EchoPulseAlert["severity"]) {
  switch (severity) {
    case "collision":
      return {
        icon: ShieldAlert,
        className:
          "bg-[var(--state-conflict-bg)] text-[var(--state-conflict-fg)]",
      };
    case "conflict":
      return {
        icon: AlertTriangle,
        className:
          "bg-[var(--state-caution-bg)] text-[var(--state-caution-fg)]",
      };
    case "reversal":
      return {
        icon: GitCommitHorizontal,
        className:
          "bg-[var(--state-verified-bg)] text-[var(--state-verified-fg)]",
      };
    case "gap":
      return {
        icon: HelpCircle,
        className:
          "bg-[var(--state-caution-bg)] text-[var(--state-caution-fg)]",
      };
  }
}

const THEME_CYCLE: ThemePreference[] = ["light", "dark", "system"];

export default function TopBar({
  pageTitle,
  pulseOpen,
  alerts,
  readAlertIds,
  avatarLabel,
  onTogglePulse,
  onClosePulse,
  onMarkAllAlertsRead,
  onSelectAlert,
  onOpenSettings,
}: TopBarProps) {
  const { theme, setTheme } = useTheme();
  const pulseRef = useRef<HTMLDivElement>(null);
  const avatarMenuRef = useRef<HTMLDivElement>(null);
  const [avatarMenuOpen, setAvatarMenuOpen] = React.useState(false);

  const unreadCount = alerts.filter((a) => !readAlertIds.includes(a.id)).length;

  useEffect(() => {
    if (!pulseOpen && !avatarMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (
        pulseOpen &&
        pulseRef.current &&
        !pulseRef.current.contains(e.target as Node)
      ) {
        onClosePulse();
      }
      if (
        avatarMenuOpen &&
        avatarMenuRef.current &&
        !avatarMenuRef.current.contains(e.target as Node)
      ) {
        setAvatarMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, [pulseOpen, avatarMenuOpen, onClosePulse]);

  const cycleTheme = () => {
    const idx = THEME_CYCLE.indexOf(theme);
    const next = THEME_CYCLE[(idx + 1) % THEME_CYCLE.length];
    setTheme(next);
  };

  const ThemeIcon =
    theme === "light" ? Moon : theme === "dark" ? Sun : Monitor;

  return (
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between gap-4 border-b border-[var(--dv-border)] bg-[var(--dv-bg)] px-4 md:px-6">
      {/* Left: Mobile Brand Mark + Page Title */}
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="lg:hidden">
          <DejaVuLogo variant="icon" size={24} />
        </span>
        <h1 className="truncate font-headline text-[22px] font-semibold leading-[28px] tracking-[-0.15px] text-[var(--dv-text)]">
          {pageTitle}
        </h1>
      </div>

      {/* Minimal Right Controls: Notification Bell, Theme Icon, Avatar */}
      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
        {/* Notifications Bell */}
        <div className="relative" ref={pulseRef}>
          <button
            type="button"
            onClick={onTogglePulse}
            aria-label="Notifications"
            title="Notifications"
            className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--dv-text-secondary)] transition hover:bg-[var(--dv-surface-container)] hover:text-[var(--dv-text)]"
          >
            <Bell className="h-[18px] w-[18px]" />
            {unreadCount > 0 && (
              <span className="absolute top-2 right-2 h-1.5 w-1.5 rounded-full bg-[var(--state-caution)]" />
            )}
          </button>

          {pulseOpen && (
            <div className="dv-overlay absolute right-0 z-40 mt-2 w-80 overflow-hidden rounded-xl border border-[var(--dv-border)] bg-[var(--dv-surface)] sm:w-96">
              <div className="flex items-center justify-between border-b border-[var(--dv-border)] px-4 py-3">
                <span className="text-[14px] font-semibold text-[var(--dv-text)]">
                  Notifications
                </span>
                <div className="flex items-center gap-3">
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={onMarkAllAlertsRead}
                      className="text-[12px] font-medium text-[var(--dv-accent)] hover:underline"
                    >
                      Mark all read
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onClosePulse}
                    className="text-[12px] text-[var(--dv-text-secondary)] hover:text-[var(--dv-text)]"
                  >
                    Close
                  </button>
                </div>
              </div>

              <div className="max-h-80 divide-y divide-[var(--dv-border-subtle)] overflow-y-auto p-1.5">
                {alerts.map((alert) => {
                  const isRead = readAlertIds.includes(alert.id);
                  const { icon: Icon, className } = getAlertBadgeStyle(
                    alert.severity
                  );
                  return (
                    <button
                      key={alert.id}
                      type="button"
                      onClick={() => onSelectAlert(alert)}
                      className={`flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left transition hover:bg-[var(--dv-surface-low)] ${
                        isRead ? "opacity-60" : ""
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${className}`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-[13px] font-medium text-[var(--dv-text)]">
                            {alert.title}
                          </p>
                          <span className="shrink-0 font-mono text-[11px] text-[var(--dv-text-muted)]">
                            {alert.timestamp}
                          </span>
                        </div>
                        <p className="mt-0.5 line-clamp-2 text-[12px] leading-relaxed text-[var(--dv-text-secondary)]">
                          {alert.detail}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Theme Icon */}
        <button
          type="button"
          onClick={cycleTheme}
          title={`Switch theme (current: ${theme})`}
          aria-label={`Switch theme, current: ${theme}`}
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--dv-text-secondary)] transition hover:bg-[var(--dv-surface-container)] hover:text-[var(--dv-text)]"
        >
          <ThemeIcon className="h-[18px] w-[18px]" />
        </button>

        {/* Avatar Dropdown -> Settings / Login */}
        <div className="relative" ref={avatarMenuRef}>
          <button
            type="button"
            onClick={() => setAvatarMenuOpen((prev) => !prev)}
            aria-label="Account & Settings"
            title="Account & Settings"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[var(--dv-secondary-container)] text-[12px] font-medium text-[var(--dv-on-secondary-container)] transition hover:opacity-90"
          >
            {avatarLabel}
          </button>

          {avatarMenuOpen && (
            <div className="dv-overlay absolute right-0 z-40 mt-2 w-48 overflow-hidden rounded-xl border border-[var(--dv-border)] bg-[var(--dv-surface)] p-1.5">
              <button
                type="button"
                onClick={() => {
                  setAvatarMenuOpen(false);
                  onOpenSettings();
                }}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[13px] font-medium text-[var(--dv-text)] transition hover:bg-[var(--dv-surface-low)]"
              >
                <Settings className="h-3.5 w-3.5 text-[var(--dv-text-secondary)]" />
                <span>Settings</span>
              </button>
              <Link
                href="/login"
                onClick={() => setAvatarMenuOpen(false)}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[13px] font-medium text-[var(--dv-text)] transition hover:bg-[var(--dv-surface-low)]"
              >
                <LogIn className="h-3.5 w-3.5 text-[var(--dv-text-secondary)]" />
                <span>Switch account</span>
              </Link>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
