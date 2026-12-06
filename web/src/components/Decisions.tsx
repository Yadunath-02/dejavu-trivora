"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import PageHeader from "./PageHeader";
import type { TeamData } from "./TeamApp";
import MessageList from "./MessageList";
import SourceBadge from "./SourceBadge";
import { fmtTime } from "@/lib/client";
import { fetchBackendAlerts, resolveBackendAlert, type BackendConflictAlert } from "@/lib/backend";

export default function Decisions({
  data,
  teamId,
  refresh,
  onAlertResolved,
}: {
  data: TeamData;
  teamId?: string;
  refresh: () => Promise<void>;
  onAlertResolved?: () => void;
}) {
  const [only, setOnly] = useState<"all" | "pinned">("all");
  const [backendConflicts, setBackendConflicts] = useState<BackendConflictAlert[]>([]);
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  const loadConflicts = useCallback(async () => {
    try {
      const res = await fetchBackendAlerts(teamId);
      setBackendConflicts((res.conflicts ?? []).filter((c) => c.status === "open"));
    } catch {
      // Backend may be offline
    }
  }, [teamId]);

  useEffect(() => {
    loadConflicts();
  }, [loadConflicts]);

  async function handleResolve(id: string) {
    setResolvingId(id);
    try {
      await resolveBackendAlert(id);
      setBackendConflicts((prev) => prev.filter((c) => c.id !== id));
      onAlertResolved?.();
    } catch {
      // Ignore transient errors cleanly
    } finally {
      setResolvingId(null);
    }
  }

  const list = useMemo(
    () =>
      data.messages
        .filter((m) => (only === "pinned" ? m.pinned : m.is_decision || m.pinned))
        .sort((a, b) => Number(b.pinned) - Number(a.pinned) || (b.sent_at ?? "").localeCompare(a.sent_at ?? "")),
    [data.messages, only]
  );
  const conflicts = data.topics.filter((t) => t.conflict);
  const sourceName = (id: string) => data.sources.find((s) => s.id === id)?.name ?? "";
  const sourceKind = (id: string) => data.sources.find((s) => s.id === id)?.kind ?? "";

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Decisions"
        actions={
          <div className="flex rounded-xl border border-[#E5E5EA] bg-[#FAFAFA] p-1 text-[13.5px] font-medium" role="group" aria-label="Show">
            {(["all", "pinned"] as const).map((o) => (
              <button
                key={o}
                onClick={() => setOnly(o)}
                aria-pressed={only === o}
                className={`rounded-lg px-3.5 py-1 capitalize transition ${only === o ? "bg-white font-semibold text-[#111111] shadow-xs" : "text-[#52525B] hover:text-[#111111]"}`}
              >
                {o}
              </button>
            ))}
          </div>
        }
      />
      <div className="grid min-h-0 w-full flex-1 gap-6 overflow-y-auto p-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 xl:order-2">
          <h2 className="mb-3 text-[16px] font-semibold text-[#111111]">Conflicts</h2>
          {!conflicts.length && !backendConflicts.length && (
            <p className="text-[14px] leading-[1.45] text-[#52525B]">
              No conflicting decisions. When two decisions pick different options for the same thing, they show here.
            </p>
          )}
          {(conflicts.length > 0 || backendConflicts.length > 0) && (
            <div className="mb-5 space-y-3">
              {conflicts.map((t) => (
                <div key={t.id} className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-[15px]">
                  <b className="text-rose-700">Conflict in {t.name}</b>{" "}
                  <span className="text-[14px] text-[#52525B]">({t.conflict!.slot})</span>
                  <div className="mt-2 space-y-1 text-[14px]">
                    {t.conflict!.values.map((v) => (
                      <div key={v.message_id} className="text-[#1C1C1E]">
                        <b className="text-[#111111]">{v.value}</b>{" "}
                        <span className="text-[#52525B]">
                          by {v.sender}, {fmtTime(v.sent_at)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
              {backendConflicts.map((c) => (
                <div key={c.id} className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-[15px]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <b className="text-amber-900 capitalize">{c.relation_type}</b>
                    <div className="flex items-center gap-1.5">
                      <SourceBadge kind={c.older_source || "manual"} size="sm" />
                      <span className="text-[13px] text-[#52525B]">vs</span>
                      <SourceBadge kind={c.newer_source || "manual"} size="sm" />
                    </div>
                  </div>
                  <div className="mt-2 text-[14.5px] text-[#111111]">
                    <b>{c.older_title || c.older_claim.slice(0, 70)}</b>{" "}
                    <span className="text-[#52525B]">vs</span>{" "}
                    <b>{c.newer_title || c.newer_claim.slice(0, 70)}</b>
                  </div>
                  {c.explanation && <p className="mt-1.5 text-[14px] leading-[1.6] text-[#1C1C1E]">{c.explanation}</p>}
                  <button
                    type="button"
                    onClick={() => handleResolve(c.id)}
                    disabled={resolvingId === c.id}
                    className="btn-ghost btn-sm mt-3"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    <span>{resolvingId === c.id ? "Resolving..." : "Resolve"}</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="min-w-0 xl:order-1">
          <MessageList msgs={list} sourceName={sourceName} sourceKind={sourceKind} refresh={refresh} empty="No decisions found yet." />
        </div>
      </div>
    </div>
  );
}
