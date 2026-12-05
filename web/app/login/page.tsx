"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  FileCheck2,
  BellOff,
  Moon,
  Sun,
  Monitor,
} from "lucide-react";
import DejaVuLogo from "@/components/brand/DejaVuLogo";
import { useTheme } from "@/components/theme/ThemeProvider";

export type LoginRole = "Founder" | "Operations" | "Finance";

const LOGIN_ROLES: LoginRole[] = ["Founder", "Operations", "Finance"];

const ROLE_TO_PERSPECTIVE: Record<LoginRole, string> = {
  Founder: "All Roles",
  Operations: "Engineering Lead",
  Finance: "Product Manager",
};

export default function LoginPage() {
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const [selectedRole, setSelectedRole] = useState<LoginRole>("Founder");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [forgotHint, setForgotHint] = useState(false);

  const cycleTheme = () => {
    const order = ["light", "dark", "system"] as const;
    const next = order[(order.indexOf(theme) + 1) % order.length];
    setTheme(next);
  };

  const completeSignIn = () => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem("dejavu-login-role", selectedRole);
      window.localStorage.setItem(
        "dejavu-user-role",
        ROLE_TO_PERSPECTIVE[selectedRole]
      );
    }
    router.push("/");
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    completeSignIn();
  };

  const ThemeIcon =
    theme === "light" ? Sun : theme === "dark" ? Moon : Monitor;

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-2 bg-[var(--dv-bg)] text-[var(--dv-text)]">
      {/* Left Side — Crisp Sign-In Panel */}
      <section className="flex flex-col justify-between bg-[var(--dv-surface)] p-6 md:p-8">
        {/* Top-Left Brand Mark */}
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => router.push("/")}
            className="inline-flex items-center text-left focus:outline-none"
          >
            <DejaVuLogo variant="horizontal" size={26} />
          </button>

          <button
            type="button"
            onClick={cycleTheme}
            aria-label={`Toggle theme (current: ${theme})`}
            title={`Theme: ${theme}`}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--dv-text-secondary)] transition hover:bg-[var(--dv-elevated)] hover:text-[var(--dv-text)]"
          >
            <ThemeIcon className="h-[18px] w-[18px]" />
          </button>
        </div>

        {/* Centered Sleek Login Form */}
        <main className="mx-auto flex w-full max-w-[360px] flex-col gap-6 py-8">
          <div className="flex flex-col gap-1">
            <h1 className="font-headline text-[28px] font-semibold leading-[34px] tracking-[-0.25px] text-[var(--dv-text)]">
              Welcome back
            </h1>
            <p className="text-[14px] leading-[21px] text-[var(--dv-text-secondary)]">
              Sign in to your company memory.
            </p>
          </div>

          {/* Two Clean Outline SSO Buttons */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={completeSignIn}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-[var(--dv-border)] bg-[var(--dv-surface)] px-4 py-2 text-[13px] font-medium text-[var(--dv-text)] transition hover:border-[var(--dv-accent)]"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-8.97Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.3 0 6.08-1.09 8.11-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.23 1.18-3.25 0-6-2.19-6.98-5.14H1.01v3.14C3.03 21.19 7.19 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.02 14.03c-.25-.74-.39-1.54-.39-2.36 0-.82.14-1.62.39-2.36V6.17H1.01C.37 7.45 0 8.89 0 10.37c0 1.48.37 2.92 1.01 4.2l4.01-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.79 0 3.4.62 4.67 1.83l3.5-3.5C18.07 1.19 15.3 0 12 0 7.19 0 3.03 2.81 1.01 6.83l4.01 3.14c.98-2.95 3.73-5.22 6.98-5.22Z"
                />
              </svg>
              <span>Google</span>
            </button>

            <button
              type="button"
              onClick={completeSignIn}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-[var(--dv-border)] bg-[var(--dv-surface)] px-4 py-2 text-[13px] font-medium text-[var(--dv-text)] transition hover:border-[var(--dv-accent)]"
            >
              <svg width="15" height="15" viewBox="0 0 21 21" aria-hidden="true">
                <rect x="1" y="1" width="9" height="9" fill="#F25022" />
                <rect x="11" y="1" width="9" height="9" fill="#7FBA00" />
                <rect x="1" y="11" width="9" height="9" fill="#00A4EF" />
                <rect x="11" y="11" width="9" height="9" fill="#FFB900" />
              </svg>
              <span>Microsoft</span>
            </button>
          </div>

          {/* Hairline Divider */}
          <div className="flex items-center gap-2">
            <div className="h-px flex-1 bg-[var(--dv-border)]" />
            <span className="text-[12px] font-medium text-[var(--dv-text-secondary)]">
              or continue with work email
            </span>
            <div className="h-px flex-1 bg-[var(--dv-border)]" />
          </div>

          {/* Email & Password Form */}
          <form onSubmit={handleFormSubmit} className="flex flex-col gap-4">
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium text-[var(--dv-text)]">
                Work email
              </span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="founder@company.com"
                className="w-full rounded-lg border border-[var(--dv-border)] bg-[var(--dv-surface)] px-4 py-2 text-[14px] text-[var(--dv-text)] placeholder:text-[var(--dv-text-secondary)] outline-none transition focus:border-[var(--dv-accent)] focus:ring-1 focus:ring-[var(--dv-accent)]"
              />
            </label>

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="login-password"
                  className="text-[12px] font-medium text-[var(--dv-text)]"
                >
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => setForgotHint((prev) => !prev)}
                  className="text-[12px] font-medium text-[var(--dv-accent)] hover:underline"
                >
                  Forgot?
                </button>
              </div>
              <input
                id="login-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full rounded-lg border border-[var(--dv-border)] bg-[var(--dv-surface)] px-4 py-2 text-[14px] text-[var(--dv-text)] placeholder:text-[var(--dv-text-secondary)] outline-none transition focus:border-[var(--dv-accent)] focus:ring-1 focus:ring-[var(--dv-accent)]"
              />
              {forgotHint && (
                <p className="text-[11px] text-[var(--dv-text-secondary)]">
                  Choose any role below or sign in with Google/Microsoft for instant workspace access.
                </p>
              )}
            </div>

            {/* Role Selector Pill Row */}
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="mr-1 text-[11px] font-semibold tracking-[0.3px] text-[var(--dv-text-secondary)]">
                Sign in as:
              </span>
              {LOGIN_ROLES.map((role) => {
                const active = selectedRole === role;
                return (
                  <button
                    key={role}
                    type="button"
                    onClick={() => setSelectedRole(role)}
                    className={`rounded-full px-3 py-1 text-[11px] font-semibold tracking-[0.2px] transition ${
                      active
                        ? "bg-[var(--dv-accent)] text-[var(--dv-accent-fg)]"
                        : "border border-[var(--dv-border)] bg-[var(--dv-surface-low)] text-[var(--dv-text-secondary)] hover:border-[var(--dv-accent)]/50 hover:text-[var(--dv-text)]"
                    }`}
                  >
                    {role}
                  </button>
                );
              })}
            </div>

            <button
              type="submit"
              className="mt-1 w-full rounded-lg bg-[var(--dv-accent)] px-4 py-2.5 text-[13px] font-medium text-[var(--dv-accent-fg)] transition hover:bg-[var(--dv-accent-secondary)]"
            >
              Sign in to DejaVu
            </button>
          </form>
        </main>

        {/* Quiet Bottom Footer */}
        <footer className="text-center">
          <span className="text-[13px] text-[var(--dv-text-secondary)]">
            Private to your organization · End-to-end encrypted
          </span>
        </footer>
      </section>

      {/* Right Side — Calm Brand Showcase */}
      <aside className="flex flex-col justify-between border-t border-[var(--dv-border)] bg-[var(--dv-bg)] p-6 md:p-8 lg:border-t-0 lg:border-l">
        <div className="hidden h-9 lg:block" />

        <div className="mx-auto flex w-full max-w-md flex-col items-center gap-8 py-8">
          {/* Centered Floating Minimalist Preview Card */}
          <article className="dv-overlay flex w-full flex-col gap-2.5 rounded-2xl border border-[var(--dv-border)] bg-[var(--dv-surface)] p-6">
            <div className="flex items-center justify-between">
              <span className="rounded-full bg-[var(--state-verified-bg)] px-2.5 py-1 text-[11px] font-semibold tracking-[0.2px] text-[var(--state-verified-fg)]">
                Past Solution
              </span>
            </div>
            <h2 className="text-[18px] font-semibold leading-6 text-[var(--dv-text)]">
              Quietly remembers what your team learned
            </h2>
            <p className="text-[14px] leading-[21px] text-[var(--dv-text-secondary)]">
              Helpful context from past projects appears right when you need it.
            </p>
          </article>

          {/* Calm Editorial Tagline */}
          <p className="text-center font-headline text-[22px] font-semibold leading-[28px] tracking-[-0.15px] text-[var(--dv-text)]">
            Memory that speaks up before you repeat history.
          </p>
        </div>

        {/* Subtle Trust Row */}
        <div className="flex flex-wrap items-center justify-center gap-4 text-[var(--dv-text-secondary)]">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold">
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>Role-Based Access</span>
          </span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold">
            <FileCheck2 className="h-3.5 w-3.5" />
            <span>Verified Sources</span>
          </span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold">
            <BellOff className="h-3.5 w-3.5" />
            <span>Zero Noise</span>
          </span>
        </div>
      </aside>
    </div>
  );
}
