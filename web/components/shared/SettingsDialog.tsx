"use client";

import React, { useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  X,
  Sun,
  Moon,
  Monitor,
  Database,
  Radio,
  Bell,
  Sliders,
  UserCheck,
} from "lucide-react";
import {
  useTheme,
  type ThemePreference,
} from "@/components/theme/ThemeProvider";
import {
  USER_ROLES,
  type UserRole,
  type WorkspacePreferences,
} from "@/lib/rolePerspective";

interface SettingsDialogProps {
  open: boolean;
  mockMode: boolean;
  activeRole: UserRole;
  preferences: WorkspacePreferences;
  onClose: () => void;
  onSetMockMode: (mock: boolean) => void;
  onChangeRole: (role: UserRole) => void;
  onUpdatePreferences: (next: WorkspacePreferences) => void;
}

const THEME_OPTIONS: Array<{
  id: ThemePreference;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "light", label: "Light", icon: Sun },
  { id: "dark", label: "Dark", icon: Moon },
  { id: "system", label: "System", icon: Monitor },
];

export default function SettingsDialog({
  open,
  mockMode,
  activeRole,
  preferences,
  onClose,
  onSetMockMode,
  onChangeRole,
  onUpdatePreferences,
}: SettingsDialogProps) {
  const { theme, setTheme } = useTheme();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="settings-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4"
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-label="Workspace Settings"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.16 }}
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-[var(--dv-border)] bg-[var(--dv-surface)] dv-card"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--dv-border-subtle)] px-5 py-4">
              <div className="flex items-center gap-2.5">
                <Sliders className="h-4 w-4 text-[var(--dv-accent)]" />
                <div>
                  <h2 className="text-sm font-semibold text-[var(--dv-text)]">
                    Workspace &amp; System Settings
                  </h2>
                  <p className="text-[11px] text-[var(--dv-text-secondary)]">
                    Company Memory Workspace
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-[var(--dv-border)] bg-[var(--dv-bg)] p-1.5 text-[var(--dv-text-secondary)] transition hover:bg-[var(--dv-elevated)] hover:text-[var(--dv-text)]"
                aria-label="Close settings"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-[75vh] space-y-5 overflow-y-auto p-5 text-xs">
              {/* Theme */}
              <div className="space-y-2">
                <label className="block font-semibold uppercase tracking-wider text-[11px] text-[var(--dv-text-muted)]">
                  Appearance Theme
                </label>
                <div className="grid grid-cols-3 gap-2 rounded-lg border border-[var(--dv-border)] bg-[var(--dv-bg)] p-1">
                  {THEME_OPTIONS.map(({ id, label, icon: Icon }) => {
                    const active = theme === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setTheme(id)}
                        className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition ${
                          active
                            ? "bg-[var(--dv-accent)] font-semibold text-[var(--dv-accent-fg)]"
                            : "text-[var(--dv-text-secondary)] hover:bg-[var(--dv-elevated)] hover:text-[var(--dv-text)]"
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Role Perspective */}
              <div className="space-y-2">
                <label className="flex items-center gap-1.5 font-semibold uppercase tracking-wider text-[11px] text-[var(--dv-text-muted)]">
                  <UserCheck className="h-3.5 w-3.5 text-[var(--dv-accent)]" />
                  Default Role Perspective
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {USER_ROLES.map((role) => {
                    const active = activeRole === role;
                    return (
                      <button
                        key={role}
                        type="button"
                        onClick={() => onChangeRole(role)}
                        className={`rounded-lg border px-3 py-2 text-left font-medium transition ${
                          active
                            ? "border-[var(--dv-accent)]/55 bg-[var(--dv-elevated)] text-[var(--dv-text)]"
                            : "border-[var(--dv-border-subtle)] bg-[var(--dv-bg)] text-[var(--dv-text-secondary)] hover:border-[var(--dv-border)] hover:text-[var(--dv-text)]"
                        }`}
                      >
                        {role}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* API Mode */}
              <div className="space-y-2">
                <label className="block font-semibold uppercase tracking-wider text-[11px] text-[var(--dv-text-muted)]">
                  Backend Connection Mode
                </label>
                <div className="grid grid-cols-2 gap-2 rounded-lg border border-[var(--dv-border)] bg-[var(--dv-bg)] p-1">
                  <button
                    type="button"
                    onClick={() => onSetMockMode(true)}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-2 font-medium transition ${
                      mockMode
                        ? "bg-[var(--dv-elevated)] text-[var(--dv-text)]"
                        : "text-[var(--dv-text-secondary)] hover:text-[var(--dv-text)]"
                    }`}
                  >
                    <Database className="h-3.5 w-3.5" />
                    Demo Mode (Offline)
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetMockMode(false)}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-2 font-medium transition ${
                      !mockMode
                        ? "bg-[var(--dv-elevated)] text-[var(--dv-text)]"
                        : "text-[var(--dv-text-secondary)] hover:text-[var(--dv-text)]"
                    }`}
                  >
                    <Radio className="h-3.5 w-3.5" />
                    Live API
                  </button>
                </div>
              </div>

              {/* Workspace & Notification Preferences */}
              <div className="space-y-2.5">
                <span className="flex items-center gap-1.5 font-semibold uppercase tracking-wider text-[11px] text-[var(--dv-text-muted)]">
                  <Bell className="h-3.5 w-3.5 text-[var(--dv-accent)]" />
                  Workspace &amp; Notification Preferences
                </span>

                {(
                  [
                    {
                      key: "autoScanOnIngest",
                      label: "Auto-run Echo Radar on document ingestion",
                    },
                    {
                      key: "compactCitations",
                      label: "Compact citation badges in Workspace Q&A",
                    },
                    {
                      key: "notifyCollisions",
                      label: "Alert when Memory Collisions are detected",
                    },
                    {
                      key: "notifyGaps",
                      label: "Alert on recurring Insufficient Evidence gaps",
                    },
                  ] as const
                ).map(({ key, label }) => (
                  <label
                    key={key}
                    className="flex cursor-pointer items-center justify-between rounded-lg border border-[var(--dv-border-subtle)] bg-[var(--dv-bg)] px-3 py-2.5"
                  >
                    <span className="text-[var(--dv-text)]">{label}</span>
                    <input
                      type="checkbox"
                      checked={preferences[key]}
                      onChange={(e) =>
                        onUpdatePreferences({
                          ...preferences,
                          [key]: e.target.checked,
                        })
                      }
                      className="h-4 w-4 accent-[var(--dv-accent)]"
                    />
                  </label>
                ))}
              </div>
            </div>

            <div className="border-t border-[var(--dv-border-subtle)] px-5 py-3 text-right">
              <button
                type="button"
                onClick={onClose}
                className="rounded-full bg-[var(--dv-accent)] px-5 py-1.5 text-xs font-semibold text-[var(--dv-accent-fg)] transition hover:opacity-90"
              >
                Done
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
