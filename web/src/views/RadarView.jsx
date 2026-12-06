import { useEffect, useMemo, useState } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  Bell,
  CheckCircle2,
  Compass,
  FolderKanban,
  Info,
  Radar,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { fetchRadarAlerts, scanRadar, updateRadarAlertStatus } from "../lib/api";
import SourceBadge, { SOURCE_FILTER_OPTIONS } from "../components/SourceBadge";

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

const BASIS_BADGES = {
  confirmed_evidence: {
    label: "Confirmed Historical Evidence",
    cls: "bg-zinc-100 text-zinc-800 border-zinc-200",
  },
  inferred_risk: {
    label: "Potential Risk (AI-Inferred)",
    cls: "bg-amber-50 text-amber-900 border-amber-200",
  },
  ai_recommendation: {
    label: "AI Recommendation",
    cls: "bg-zinc-100 text-zinc-700 border-zinc-200",
  },
};

function buildDynamicScenarios(cards) {
  if (!Array.isArray(cards) || cards.length === 0) return [];
  const prompts = [];
  const seen = new Set();

  for (const card of cards) {
    if (prompts.length >= 2) break;
    const topic = card.title;
    if (!topic || seen.has(topic)) continue;
    seen.add(topic);
    prompts.push({
      label: card.project ? `${card.project}: ${card.type}` : card.type,
      text: `We are planning a change related to "${topic}". What past decisions, incidents, or constraints should we watch out for before implementing it?`,
    });
  }
  return prompts;
}

function getInitials(name) {
  const parts = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export default function RadarView({ projects, cards, onSelectCard, onGoToHub }) {
  const [contextText, setContextText] = useState("");
  const [selectedProject, setSelectedProject] = useState("");
  const [selectedSource, setSelectedSource] = useState("all");
  const [proactiveAlerts, setProactiveAlerts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [wakingUp, setWakingUp] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  useEffect(() => {
    fetchRadarAlerts("open")
      .then((res) => setProactiveAlerts(res?.alerts || []))
      .catch(() => {});
  }, []);

  async function handleDismissOrReview(alertId, nextStatus) {
    try {
      await updateRadarAlertStatus(alertId, nextStatus);
      setProactiveAlerts((prev) => prev.filter((a) => a.id !== alertId));
    } catch {
      // Ignore transient errors
    }
  }

  const dynamicPrompts = useMemo(() => buildDynamicScenarios(cards), [cards]);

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
          source_provider: selectedSource !== "all" ? selectedSource : null,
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
  const precautions = result?.precautions || [];
  const experts = result?.experts_to_consult || [];
  const matchedCards = result?.matched_cards || [];

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-zinc-950">
          DejaVu Radar
        </h1>
        <p className="mt-1 text-sm text-zinc-600">
          Describe a proposed change, RFC, bug, or technical plan—DejaVu discovers relevant forgotten decisions, past solutions, and potential conflicts before you proceed.
        </p>
      </div>

      {/* Scanner Input Card */}
      {proactiveAlerts.length > 0 && (
        <section className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/50 p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-950">
            <Bell className="h-4 w-4 text-[#B8821D]" />
            Proactive Sync Discoveries ({proactiveAlerts.length} open)
          </div>
          <div className="space-y-2.5">
            {proactiveAlerts.map((alert) => (
              <div
                key={alert.id}
                className="flex flex-col justify-between gap-3 rounded-lg border border-zinc-200 bg-white p-3.5 sm:flex-row sm:items-start"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold uppercase text-rose-800">
                      {alert.trigger_type?.replace(/_/g, " ") || "Alert"}
                    </span>
                    {alert.source_provider && <SourceBadge provider={alert.source_provider} />}
                  </div>
                  <div className="text-sm font-semibold text-zinc-950">{alert.title}</div>
                  <p className="text-xs text-zinc-600">{alert.summary}</p>
                  {alert.evidence_quote && (
                    <p className="border-l-2 border-[#E2A93B] pl-2.5 text-xs italic text-zinc-600">
                      "{alert.evidence_quote}"
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleDismissOrReview(alert.id, "reviewed")}
                    className="rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-xs font-medium text-zinc-800 hover:bg-zinc-100"
                  >
                    Mark Reviewed
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDismissOrReview(alert.id, "dismissed")}
                    className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-600 hover:bg-zinc-50"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {dynamicPrompts.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-zinc-600">
                Scan from your knowledge base
              </span>
              {dynamicPrompts.map((sc) => (
                <button
                  key={sc.label}
                  type="button"
                  onClick={() => setContextText(sc.text)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1 text-xs font-medium capitalize text-zinc-700 transition hover:border-[#E2A93B] hover:bg-white hover:text-zinc-950"
                >
                  <Sparkles className="h-3 w-3 text-[#B8821D]" />
                  {sc.label}
                </button>
              ))}
            </div>
          ) : (
            <div className="text-xs text-zinc-500">
              No memory cards indexed yet.{" "}
              {onGoToHub && (
                <button
                  type="button"
                  onClick={onGoToHub}
                  className="font-semibold text-[#B8821D] hover:underline"
                >
                  Upload documents in Knowledge Hub
                </button>
              )}{" "}
              to enable historical discovery.
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 rounded-lg border border-zinc-300 bg-white px-3 py-2">
              <select
                aria-label="Filter Radar scan by source platform"
                value={selectedSource}
                onChange={(e) => setSelectedSource(e.target.value)}
                className="bg-transparent text-sm font-medium text-zinc-800 outline-none"
              >
                {SOURCE_FILTER_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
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
        </div>

        <div>
          <label
            htmlFor="radar-context-input"
            className="mb-1.5 block text-sm font-semibold text-zinc-800"
          >
            Planned Activity, Proposal, or Technical Investigation
          </label>
          <textarea
            id="radar-context-input"
            rows={5}
            value={contextText}
            onChange={(e) => setContextText(e.target.value)}
            placeholder="Describe the feature, caching strategy, schema change, policy update, or bug you are evaluating..."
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
              : "Discovering relevant organizational history, past lessons, and risks..."}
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
            {result.knowledge_gap_note && (
              <div className="mt-3 flex items-start gap-2 rounded-lg border border-zinc-200 bg-white/80 px-3.5 py-2.5 text-xs text-zinc-600">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-500" />
                <span>
                  <strong>Coverage Note:</strong> {result.knowledge_gap_note}
                </span>
              </div>
            )}
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            {/* Left 2/3: Historical Discoveries, Evidence & Precautions */}
            <div className="space-y-5 lg:col-span-2">
              <div className="space-y-3">
                <h2 className="flex items-center gap-2 text-sm font-semibold tabular-nums text-zinc-800">
                  <Compass className="h-4 w-4 text-[#B8821D]" />
                  Discovered Organizational Context ({alerts.length})
                </h2>

                {alerts.length === 0 ? (
                  <div className="rounded-xl border border-zinc-200 bg-white p-5 text-sm text-zinc-600 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
                    No direct historical collisions, incidents, or prior solutions were matched for this activity.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {alerts.map((alert, idx) => {
                      const style = ALERT_STYLES[alert.severity] || ALERT_STYLES.context;
                      const basis = BASIS_BADGES[alert.evidence_basis] || BASIS_BADGES.confirmed_evidence;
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
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${basis.cls}`}
                              >
                                {basis.label}
                              </span>
                              <span
                                className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${style.badgeCls}`}
                              >
                                {style.label}
                              </span>
                            </div>
                          </div>

                          <p className="text-sm leading-relaxed text-zinc-700">
                            {alert.detail}
                          </p>

                          {alert.relevance_reason && (
                            <div className="rounded-lg border border-zinc-200/80 bg-zinc-50 px-3 py-2 text-xs text-zinc-700">
                              <span className="font-semibold text-zinc-900">Why this matters: </span>
                              {alert.relevance_reason}
                            </div>
                          )}

                          {alert.card_title && (
                            <div className="inline-flex items-center rounded-md border border-zinc-200 bg-zinc-100 px-2.5 py-1 text-xs font-medium text-zinc-700">
                              Source record: {alert.card_title}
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

              {/* AI-Generated Precautions */}
              {precautions.length > 0 && (
                <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
                      <ShieldCheck className="h-4 w-4 text-[#B8821D]" />
                      Recommended Precautions
                    </h2>
                    <span className="rounded-full border border-zinc-200 bg-zinc-100 px-2.5 py-0.5 text-[11px] font-medium text-zinc-700">
                      AI Recommendations
                    </span>
                  </div>
                  <ul className="space-y-2 text-sm text-zinc-700">
                    {precautions.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#E2A93B]" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {/* Right 1/3: Who Knows Best & Matched Records */}
            <div className="space-y-5">
              <div className="space-y-3">
                <h2 className="text-sm font-semibold text-zinc-800">
                  Who Knows Best
                </h2>
                {experts.length === 0 ? (
                  <div className="rounded-xl border border-zinc-200 bg-white p-5 text-sm text-zinc-500 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
                    No specific owners linked to the matched records yet.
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

              {matchedCards.length > 0 && (
                <div className="space-y-2.5">
                  <h2 className="text-sm font-semibold tabular-nums text-zinc-800">
                    Matched Memory Records ({matchedCards.length})
                  </h2>
                  <div className="space-y-2">
                    {matchedCards.map((mc) => (
                      <button
                        key={mc.id}
                        type="button"
                        onClick={() => onSelectCard && onSelectCard(mc)}
                        className="w-full rounded-xl border border-zinc-200 bg-white p-3.5 text-left shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition hover:border-zinc-300 hover:bg-zinc-50"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="rounded-full border border-zinc-200 bg-zinc-100 px-2 py-0.5 font-medium capitalize text-zinc-700">
                            {mc.type}
                          </span>
                          {mc.similarityPct !== null && (
                            <span className="font-medium tabular-nums text-zinc-500">
                              {mc.similarityPct}% match
                            </span>
                          )}
                        </div>
                        <div className="mt-1.5 text-sm font-semibold text-zinc-900">
                          {mc.title}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
