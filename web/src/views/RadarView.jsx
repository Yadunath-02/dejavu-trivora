import { useState } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  FolderKanban,
  Info,
  Radar,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { scanRadar } from "../lib/api";

const SAMPLE_SCENARIOS = [
  {
    label: "Billing webhook retry queue",
    text: "We plan to add aggressive client-side retries on the billing webhook endpoint and cache idempotency tokens in a single shared Redis instance.",
  },
  {
    label: "Auth session migration",
    text: "We are proposing moving user sessions back from stateless JWTs into sticky Redis sessions to simplify token revocation.",
  },
];

const RISK_STYLES = {
  high: {
    badge: "bg-rose-50 text-rose-800 border-rose-200",
    banner: "border-rose-200 bg-rose-50/70",
    label: "HIGH RISK",
  },
  medium: {
    badge: "bg-amber-50 text-amber-900 border-amber-200",
    banner: "border-amber-200 bg-amber-50/70",
    label: "MEDIUM RISK",
  },
  low: {
    badge: "bg-emerald-50 text-emerald-800 border-emerald-200",
    banner: "border-emerald-200 bg-emerald-50/70",
    label: "LOW RISK",
  },
};

const ALERT_STYLES = {
  collision: {
    label: "Collision",
    cardCls: "border-zinc-200 border-l-4 border-l-rose-500 bg-white",
    badgeCls: "bg-rose-50 text-rose-800 border-rose-200",
    Icon: AlertOctagon,
    iconCls: "text-rose-600",
  },
  warning: {
    label: "Warning",
    cardCls: "border-zinc-200 border-l-4 border-l-amber-500 bg-white",
    badgeCls: "bg-amber-50 text-amber-900 border-amber-200",
    Icon: AlertTriangle,
    iconCls: "text-amber-600",
  },
  past_solution: {
    label: "Past Solution",
    cardCls: "border-zinc-200 border-l-4 border-l-emerald-500 bg-white",
    badgeCls: "bg-emerald-50 text-emerald-800 border-emerald-200",
    Icon: CheckCircle2,
    iconCls: "text-emerald-600",
  },
  context: {
    label: "Context",
    cardCls: "border-zinc-200 border-l-4 border-l-zinc-400 bg-white",
    badgeCls: "bg-zinc-100 text-zinc-700 border-zinc-200",
    Icon: Info,
    iconCls: "text-zinc-600",
  },
};

function getInitials(name) {
  const parts = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export default function RadarView({ projects }) {
  const [contextText, setContextText] = useState("");
  const [selectedProject, setSelectedProject] = useState("");
  const [loading, setLoading] = useState(false);
  const [wakingUp, setWakingUp] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  async function handleScan(textOverride) {
    const payloadText = String(textOverride ?? contextText).trim();
    if (!payloadText || loading) return;

    setError("");
    setLoading(true);
    setWakingUp(false);

    try {
      const data = await scanRadar(
        {
          context_text: payloadText,
          project: selectedProject || null,
        },
        { onSlow: () => setWakingUp(true) }
      );
      setResult(data);
    } catch (err) {
      setError(err.message || "Unable to complete memory scan.");
    } finally {
      setLoading(false);
      setWakingUp(false);
    }
  }

  const riskKey = String(result?.risk_level || "low").toLowerCase();
  const riskStyle = RISK_STYLES[riskKey] || RISK_STYLES.low;
  const alerts = result?.alerts || [];
  const experts = result?.experts_to_consult || [];

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-zinc-950">
          DejaVu Radar
        </h1>
        <p className="mt-1 text-sm text-zinc-600">
          Paste what you're planning to build, change, or debug—DejaVu checks past failures,
          decisions, and active conflicts before you repeat history.
        </p>
      </div>

      {/* Scanner Input Card */}
      <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-zinc-600">
              Example scenarios
            </span>
            {SAMPLE_SCENARIOS.map((sc) => (
              <button
                key={sc.label}
                type="button"
                onClick={() => setContextText(sc.text)}
                className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1 text-xs font-medium text-zinc-700 transition hover:border-[#E2A93B] hover:bg-white hover:text-zinc-950"
              >
                <Sparkles className="h-3 w-3 text-[#B8821D]" />
                {sc.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-zinc-300 bg-white px-3 py-2">
            <FolderKanban className="h-4 w-4 text-zinc-500" />
            <select
              aria-label="Filter Radar scan by project"
              value={selectedProject}
              onChange={(e) => setSelectedProject(e.target.value)}
              className="bg-transparent text-sm font-medium text-zinc-800 outline-none"
            >
              <option value="">All Projects</option>
              {projects.map((proj) => (
                <option key={proj} value={proj}>
                  {proj}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label
            htmlFor="radar-context-input"
            className="mb-1.5 block text-sm font-semibold text-zinc-800"
          >
            Planned Change or Investigation
          </label>
          <textarea
            id="radar-context-input"
            rows={5}
            value={contextText}
            onChange={(e) => setContextText(e.target.value)}
            placeholder="Describe a feature, architecture change, or bug you are about to work on..."
            className="w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-[15px] text-zinc-900 placeholder:text-zinc-400 focus:border-[#E2A93B] focus:outline-none focus:ring-2 focus:ring-[#E2A93B]/30"
          />
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            disabled={loading || !contextText.trim()}
            onClick={() => handleScan()}
            className="inline-flex items-center gap-2 rounded-lg bg-[#E2A93B] px-5 py-2.5 text-[15px] font-semibold text-zinc-950 shadow-xs transition-colors hover:bg-[#D1982A] active:bg-[#C28A20] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Radar className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            {loading ? "Scanning Memory..." : "Scan Memory"}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {loading && (
        <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
          <div className="flex items-center gap-2.5 text-sm font-medium text-zinc-700">
            <span className="h-2 w-2 animate-pulse rounded-full bg-[#E2A93B]" />
            {wakingUp
              ? "Waking up workspace..."
              : "Analyzing organizational memory..."}
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="h-28 animate-pulse rounded-xl bg-zinc-100" />
            <div className="h-28 animate-pulse rounded-xl bg-zinc-100" />
          </div>
        </div>
      )}

      {result && !loading && (
        <div className="space-y-6">
          {/* Risk Banner */}
          <div className={`rounded-xl border p-5 ${riskStyle.banner}`}>
            <div className="flex flex-wrap items-center gap-3">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${riskStyle.badge}`}
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                {riskStyle.label}
              </span>
              <span className="text-xs font-semibold text-zinc-600">
                Executive Assessment
              </span>
            </div>
            <p className="mt-3 text-[15px] leading-relaxed text-zinc-800">
              {result.summary}
            </p>
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            {/* Radar Alerts (2/3 width) */}
            <div className="space-y-3 lg:col-span-2">
              <h2 className="text-sm font-semibold tabular-nums text-zinc-800">
                Radar Alerts ({alerts.length})
              </h2>
              {alerts.length === 0 ? (
                <div className="rounded-xl border border-zinc-200 bg-white p-5 text-sm text-zinc-600 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
                  No direct collisions or prior warnings flagged for this context.
                </div>
              ) : (
                <div className="space-y-3">
                  {alerts.map((alert, idx) => {
                    const style = ALERT_STYLES[alert.severity] || ALERT_STYLES.context;
                    const Icon = style.Icon;
                    return (
                      <div
                        key={`${alert.title}-${idx}`}
                        className={`space-y-2.5 rounded-xl border p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition hover:border-zinc-300 ${style.cardCls}`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Icon className={`h-4 w-4 shrink-0 ${style.iconCls}`} />
                            <h3 className="text-[15px] font-semibold text-zinc-900">
                              {alert.title}
                            </h3>
                          </div>
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${style.badgeCls}`}
                          >
                            {style.label}
                          </span>
                        </div>

                        <p className="text-sm leading-relaxed text-zinc-700">
                          {alert.detail}
                        </p>

                        {alert.card_title && (
                          <div className="inline-flex items-center rounded-md border border-zinc-200 bg-zinc-100 px-2.5 py-1 text-xs font-medium text-zinc-700">
                            Linked memory: {alert.card_title}
                          </div>
                        )}

                        {alert.source_quote && (
                          <blockquote className="border-l-2 border-[#E2A93B] pl-3 text-xs leading-relaxed text-zinc-600">
                            "{alert.source_quote}"
                          </blockquote>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Who Knows Best (1/3 width) */}
            <div className="space-y-3">
              <h2 className="text-sm font-semibold text-zinc-800">
                Who Knows Best
              </h2>
              {experts.length === 0 ? (
                <div className="rounded-xl border border-zinc-200 bg-white p-5 text-sm text-zinc-500 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
                  No specific owners linked yet
                </div>
              ) : (
                <div className="space-y-2.5">
                  {experts.map((exp, idx) => (
                    <div
                      key={`${exp.name}-${idx}`}
                      className="rounded-xl border border-zinc-200 bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition hover:border-zinc-300"
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-7 w-7 items-center justify-center rounded-full border border-[#E2A93B]/40 bg-[#E2A93B]/20 text-xs font-bold text-zinc-950">
                          {getInitials(exp.name)}
                        </span>
                        <span className="text-sm font-semibold text-zinc-900">
                          {exp.name}
                        </span>
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-zinc-600">
                        {exp.reason}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
