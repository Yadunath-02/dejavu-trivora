"use client";
import { useCallback, useEffect, useState } from "react";
import PageHeader from "./PageHeader";
import { api, fmtTime } from "@/lib/client";
import { supabaseBrowser } from "@/lib/supabase";
import type { Commit } from "@/lib/types";

// Audit trail: every change is a "commit" (who, when, what). Revert undoes a commit like `git revert`:
// it creates a new commit, so a revert can itself be reverted.
export default function History({ teamId, refresh }: { teamId: string; refresh: () => Promise<void> }) {
  const [commits, setCommits] = useState<Commit[]>([]);
  const [busy, setBusy] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabaseBrowser().from("commits").select("*").eq("team_id", teamId).order("at", { ascending: false }).limit(200);
    if (error) setMsg({ ok: false, text: error.message }); else setCommits((data ?? []) as Commit[]);
  }, [teamId]);
  useEffect(() => { load(); }, [load]);

  async function revert(c: Commit) {
    if (!confirm(`Revert "${c.label}"? This adds a new commit that undoes it.`)) return;
    setBusy(c.txid); setMsg(null);
    const { data, error } = await supabaseBrowser().rpc("revert_commit", { p_txid: c.txid });
    if (error) setMsg({ ok: false, text: error.message });
    else {
      setMsg({ ok: true, text: `Reverted ${data} change${data === 1 ? "" : "s"}.` });
      await api("/api/topics/rebuild", { teamId }).catch(() => {});
      await Promise.all([load(), refresh()]);
    }
    setBusy(null);
  }

  return (
    <div className="flex h-full flex-col">
      <PageHeader title="History" />
      <div className="min-h-0 flex-1 overflow-y-auto p-6">
      {msg && <p className={`mb-4 text-sm font-medium ${msg.ok ? "text-emerald-700" : "text-rose-700"}`}>{msg.text}</p>}
      <ol className="relative space-y-2 border-l border-line pl-6">
        {commits.map((c) => (
          <li key={c.txid} className="relative py-2.5">
            <span className={`absolute -left-[29px] top-4 h-2.5 w-2.5 rounded-full ${c.label.startsWith("Revert") ? "bg-warn" : "bg-accent"}`} />
            <div className="flex items-start gap-4">
              <div className="min-w-0 flex-1">
                <div className="text-[15px] font-medium text-zinc-900">{c.label}</div>
                <div className="mt-0.5 text-[13px] text-slate-600">
                  {c.actor_name ?? "system"}, {fmtTime(c.at)}, {c.changes} row{c.changes === 1 ? "" : "s"} <span className="ml-1 font-mono text-slate-600">#{c.txid}</span>
                </div>
              </div>
              {c.revertible && (
                <button className="btn-ghost btn-sm" disabled={busy !== null} onClick={() => revert(c)}>
                  {busy === c.txid ? "Reverting…" : "Revert"}
                </button>
              )}
            </div>
          </li>
        ))}
        {!commits.length && <p className="text-[15px] text-slate-600">No changes yet.</p>}
      </ol>
      </div>
    </div>
  );
}
