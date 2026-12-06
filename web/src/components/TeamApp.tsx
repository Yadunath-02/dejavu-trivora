"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase";
import { useSession, fmtTime } from "@/lib/client";
import type { Alert, Link as TLink, Member, Message, Source, Team, Topic } from "@/lib/types";
import MemoryMap from "./MemoryMap";
import AskEcho from "./AskEcho";
import Sources from "./Sources";
import Connectors from "./Connectors";
import Decisions from "./Decisions";
import Alerts from "./Alerts";
import History from "./History";
import TeamChat from "./TeamChat";
import KnowledgeHub from "./KnowledgeHub";
import Logo from "./Logo";
import { Bell, BookOpen, Gavel, History as HistoryIcon, Menu, MessageSquare, MessagesSquare, Network, PlugZap, Plus, Search, Trash2, UploadCloud, X, type LucideIcon } from "lucide-react";
import { deleteChatSession, fetchBackendAlerts, fetchChatSessions, type BackendChatSessionSummary } from "@/lib/backend";

export type TeamData = {
  team: Team | null;
  members: Member[];
  topics: Topic[];
  messages: Message[];
  links: TLink[];
  sources: Source[];
  alerts: Alert[];
};

export type ImportResult = {
  imported: number; decisions: number; duplicatesSkipped?: number;
  alerts: { message: { sender: string; sent_at: string | null; body: string }; match: { sender: string; sent_at: string | null; body: string; source: string }; shared: string[] }[];
};

const TABS = ["Memory Map", "Team Chat", "Ask DejaVu", "Knowledge Hub", "Decisions", "Alerts", "Ingest", "Connectors", "History"] as const;
type Tab = (typeof TABS)[number];
const ICONS: Record<Tab, LucideIcon> = {
  "Memory Map": Network, "Team Chat": MessagesSquare, "Ask DejaVu": Search, "Knowledge Hub": BookOpen, Decisions: Gavel,
  Alerts: Bell, Ingest: UploadCloud, Connectors: PlugZap, History: HistoryIcon,
};

async function loadAll<T>(table: string, select: string, teamId: string, order = "created_at"): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabaseBrowser().from(table).select(select).eq("team_id", teamId).order(order).range(from, from + 999);
    if (error) throw error;
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export default function TeamApp({ teamId }: { teamId: string }) {
  const router = useRouter();
  const { session, loading } = useSession();
  const [tab, setTab] = useState<Tab>("Memory Map");
  const [data, setData] = useState<TeamData>({ team: null, members: [], topics: [], messages: [], links: [], sources: [], alerts: [] });
  const [err, setErr] = useState("");
  const [popup, setPopup] = useState<ImportResult | null>(null);
  const [copied, setCopied] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [chatSessions, setChatSessions] = useState<BackendChatSessionSummary[]>([]);
  const [activeChatSessionId, setActiveChatSessionId] = useState<string | null>(null);
  const [backendOpenAlerts, setBackendOpenAlerts] = useState(0);

  const loadAlertCount = useCallback(async () => {
    try {
      const payload = await fetchBackendAlerts(teamId);
      setBackendOpenAlerts(payload.open_count ?? 0);
    } catch {
      // Backend may be offline
    }
  }, [teamId]);

  useEffect(() => {
    loadAlertCount();
  }, [loadAlertCount]);

  const loadChatSessions = useCallback(async () => {
    try {
      const list = await fetchChatSessions(teamId);
      setChatSessions(Array.isArray(list) ? list : []);
    } catch {
      // Backend may be offline; leave recent chats empty gracefully
    }
  }, [teamId]);

  useEffect(() => {
    loadChatSessions();
  }, [loadChatSessions]);

  function handleNewChat() {
    setActiveChatSessionId(null);
    setTab("Ask DejaVu");
    setDrawer(false);
  }

  async function handleDeleteChat(id: string) {
    setChatSessions((prev) => prev.filter((s) => s.id !== id));
    if (activeChatSessionId === id) {
      setActiveChatSessionId(null);
    }
    await deleteChatSession(id).catch(() => {});
  }

  const refresh = useCallback(async () => {
    try {
      const sb = supabaseBrowser();
      const [team, members, topics, messages, links, sources, alerts] = await Promise.all([
        sb.from("teams").select("*").eq("id", teamId).single().then((r) => { if (r.error) throw r.error; return r.data as Team; }),
        sb.from("team_members").select("user_id, role, joined_at, profiles(display_name, email)").eq("team_id", teamId)
          .then((r) => { if (r.error) throw r.error; return (r.data ?? []) as unknown as Member[]; }),
        loadAll<Topic>("topics", "*", teamId, "name"),
        loadAll<Message>("messages", "id, source_id, sender, sender_tag, sent_at, subject, body, url, is_decision, decision_rule, pinned, created_at", teamId, "sent_at"),
        loadAll<TLink>("message_topics", "message_id, topic_id, matched_keywords", teamId),
        loadAll<Source>("sources", "*", teamId),
        loadAll<Alert>("alerts", "*", teamId),
      ]);
      setData({ team, members, topics, messages, links, sources, alerts });
      setErr("");
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [teamId]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const p = params.get("connected");
      if (p) {
        setTab("Connectors");
      } else if (params.get("tab")?.toLowerCase() === "intelligence") {
        setTab("Memory Map");
      }
    }
  }, []);

  useEffect(() => {
    if (loading) return;
    if (!session) { router.replace("/login"); return; }
    refresh();
    // live updates: when a teammate imports something, everyone's view refreshes
    const ch = supabaseBrowser()
      .channel(`team-${teamId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "sources", filter: `team_id=eq.${teamId}` }, () => refresh())
      .on("postgres_changes", { event: "*", schema: "public", table: "topics", filter: `team_id=eq.${teamId}` }, () => refresh())
      .subscribe();
    return () => { supabaseBrowser().removeChannel(ch); };
  }, [loading, session, router, refresh, teamId]);

  // plain confirmations close themselves; pop-ups with Echo Alerts stay until closed
  useEffect(() => {
    if (!popup || popup.alerts.length) return;
    const id = setTimeout(() => setPopup(null), 6000);
    return () => clearTimeout(id);
  }, [popup]);

  const onImported = useCallback((r: ImportResult) => { setPopup(r); refresh(); loadAlertCount(); }, [refresh, loadAlertCount]);
  const counts = useMemo(() => ({
    Decisions: data.messages.filter((m) => m.is_decision).length,
    Alerts: data.alerts.length + backendOpenAlerts,
  }), [data, backendOpenAlerts]);

  if (!data.team) {
    return <main className="flex h-dvh items-center justify-center p-6 text-sm text-muted">{err || "Loading team…"}</main>;
  }

  const stats = [
    { label: "Messages", value: data.messages.length },
    { label: "Topics", value: data.topics.filter((t) => t.message_count > 0).length },
    { label: "Decisions", value: counts.Decisions },
    { label: "Sources", value: data.sources.length },
  ];

  const sidebar = (
    <div className="flex h-screen w-[260px] flex-col overflow-y-auto border-r border-[#E5E5EA] bg-white px-3.5 py-3.5">
      <Link href="/teams" className="mb-3 flex shrink-0 items-center gap-2.5 px-2" title="All teams">
        <Logo />
        <div className="min-w-0">
          <div className="truncate text-[15.5px] font-semibold tracking-tight text-[#111111]">{data.team.name}</div>
          <div className="text-[13px] font-medium text-[#52525B]">DejaVu</div>
        </div>
      </Link>
      <button
        type="button"
        onClick={handleNewChat}
        className="mb-3 flex w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-[#111111] px-3.5 py-2.5 text-[14.5px] font-medium text-white shadow-xs transition hover:bg-neutral-800"
      >
        <Plus className="h-[18px] w-[18px]" aria-hidden />
        <span>New Chat</span>
      </button>
      <nav className="shrink-0 space-y-0.5" aria-label="Team sections">
        {TABS.map((t) => {
          const Icon = ICONS[t];
          const n = t in counts ? counts[t as keyof typeof counts] : 0;
          return (
            <button key={t} onClick={() => { setTab(t); setDrawer(false); }} aria-current={tab === t ? "page" : undefined}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-[14.5px] font-medium transition-colors ${tab === t ? "bg-zinc-100 text-[#111111]" : "text-[#52525B] hover:bg-zinc-50 hover:text-[#111111]"}`}>
              <Icon className={`h-[18px] w-[18px] shrink-0 ${tab === t ? "text-indigo-600" : "text-[#52525B]"}`} aria-hidden />
              <span className="flex-1 truncate text-left">{t}</span>
              {n > 0 && (
                <span className={`rounded-full px-2 py-0.5 text-[12.5px] font-semibold tabular-nums ${t === "Alerts" ? "bg-amber-100 text-amber-900" : "bg-zinc-100 text-[#52525B]"}`}>{n}</span>
              )}
            </button>
          );
        })}
      </nav>
      <div className="mt-3 flex min-h-[96px] flex-1 flex-col border-t border-[#E5E5EA] pt-3">
        <div className="mb-1.5 shrink-0 px-2.5 text-[12px] font-semibold uppercase tracking-wider text-[#52525B]">
          Recent Chats
        </div>
        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
          {chatSessions.length === 0 ? (
            <div className="px-2.5 py-1.5 text-[13.5px] text-[#52525B]">No saved chats yet</div>
          ) : (
            chatSessions.map((s) => {
              const active = tab === "Ask DejaVu" && activeChatSessionId === s.id;
              return (
                <div
                  key={s.id}
                  className={`group flex items-center gap-1.5 rounded-xl px-2.5 py-2 text-[13.5px] transition-colors ${
                    active ? "bg-zinc-100 font-medium text-[#111111]" : "text-[#52525B] hover:bg-zinc-50 hover:text-[#111111]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveChatSessionId(s.id);
                      setTab("Ask DejaVu");
                      setDrawer(false);
                    }}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    title={s.title}
                  >
                    <MessageSquare className={`h-4 w-4 shrink-0 ${active ? "text-indigo-600" : "text-[#52525B]"}`} />
                    <span className="truncate">{s.title || "New Chat"}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${s.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteChat(s.id);
                    }}
                    className="hidden shrink-0 rounded-lg p-1 text-[#52525B] hover:bg-zinc-200/70 hover:text-rose-600 group-hover:inline-flex"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
      <div className="mt-3 mb-1 shrink-0 border-t border-[#E5E5EA] pt-3">
        <div className="rounded-2xl border border-[#E5E5EA] bg-[#FAFAFA] p-3.5">
          <div className="mb-2 flex items-center justify-between text-[13px] font-semibold text-[#111111]">
            <span>Team memory</span>
            <button className="font-mono text-[12.5px] font-medium text-[#52525B] hover:text-[#111111]" title="Copy join code"
              onClick={() => { navigator.clipboard.writeText(data.team!.join_code); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
              {copied ? "Copied!" : data.team.join_code}
            </button>
          </div>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5">
            {stats.map((x) => (
              <div key={x.label} className="flex items-center justify-between">
                <dt className="text-[13px] font-medium text-[#52525B]">{x.label}</dt><dd className="text-[14.5px] font-semibold tabular-nums text-[#111111]">{x.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </div>
  );

  return (
    <main className="flex h-dvh overflow-hidden bg-zinc-50">
      <aside className="hidden h-full shrink-0 lg:block">{sidebar}</aside>
      {drawer && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="fixed inset-0 bg-black/20" onClick={() => setDrawer(false)} aria-hidden />
          <div className="relative z-50 h-full shadow-xl">{sidebar}</div>
        </div>
      )}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="z-10 flex items-center justify-between border-b border-zinc-200 bg-white px-4 py-3 lg:hidden">
          <div className="flex items-center gap-2.5"><Logo size={26} /><span className="text-[15px] font-semibold">{data.team.name}</span></div>
          <button className="rounded-lg border border-zinc-300 bg-white p-2" aria-label="Open menu" onClick={() => setDrawer(true)}><Menu className="h-4 w-4" /></button>
        </header>
        {err && <p className="border-b border-rose-200 bg-rose-50 px-5 py-2 text-xs text-rose-800">{err}</p>}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === "Memory Map" && <MemoryMap data={data} teamId={teamId} refresh={refresh} goUpload={() => setTab("Ingest")} />}
        {tab === "Team Chat" && <TeamChat data={data} teamId={teamId} onImported={onImported}
          userName={data.members.find((m) => m.user_id === session?.user.id)?.profiles?.display_name ?? ""} />}
        {tab === "Ask DejaVu" && (
          <AskEcho
            teamId={teamId}
            sessionId={activeChatSessionId}
            onSessionCreated={(id) => setActiveChatSessionId(id)}
            onSessionsChanged={loadChatSessions}
          />
        )}
        {tab === "Knowledge Hub" && <KnowledgeHub teamId={teamId} />}
        {tab === "Decisions" && <Decisions data={data} teamId={teamId} refresh={refresh} onAlertResolved={loadAlertCount} />}
        {tab === "Alerts" && <Alerts data={data} teamId={teamId} onAlertResolved={loadAlertCount} />}
        {tab === "Ingest" && <Sources data={data} teamId={teamId} refresh={refresh} onImported={onImported} />}
        {tab === "Connectors" && <Connectors data={data} teamId={teamId} userId={session!.user.id} />}
        {tab === "History" && <History teamId={teamId} refresh={refresh} />}
      </div>
      </div>

      {popup && (
        <div className="fixed bottom-5 right-5 z-50 w-[380px] max-w-[calc(100vw-2.5rem)] card p-4 shadow-lg" role="status">
          <div className="mb-2 flex items-start justify-between">
            <div className="text-sm font-semibold">{popup.imported === 1 ? "Saved 1 message to team memory" : `Imported ${popup.imported} messages`}</div>
            <button className="text-muted hover:text-text" aria-label="Close" onClick={() => setPopup(null)}><X className="h-4 w-4" /></button>
          </div>
          <p className="text-xs text-muted">
            {popup.decisions} decisions detected{popup.duplicatesSkipped ? `, ${popup.duplicatesSkipped} duplicates skipped` : ""}.
          </p>
          {popup.alerts.slice(0, 3).map((a, i) => (
            <div key={i} className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs">
              <div className="mb-1 font-semibold text-amber-700">DejaVu Alert: discussed before</div>
              <div className="text-text">&ldquo;{a.message.body.slice(0, 90)}&rdquo;</div>
              <div className="mt-1 text-muted">
                was already discussed on {fmtTime(a.match.sent_at)} by <b className="text-text">{a.match.sender}</b>: &ldquo;{a.match.body.slice(0, 90)}&rdquo;
              </div>
            </div>
          ))}
          {popup.alerts.length > 3 && <button className="mt-2 text-xs font-medium text-indigo-700" onClick={() => { setTab("Alerts"); setPopup(null); }}>See all {popup.alerts.length} alerts</button>}
        </div>
      )}
    </main>
  );
}
