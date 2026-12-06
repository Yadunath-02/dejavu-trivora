"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Logo from "@/components/Logo";
import { supabaseBrowser } from "@/lib/supabase";
import { useSession, fmtTime } from "@/lib/client";

type Org = { id: string; name: string; org_code: string; email_domain: string | null; created_at: string; org_members: { count: number }[] };
type TeamRow = { id: string; name: string; join_code: string; created_at: string; org_id: string | null; team_members: { user_id: string }[] };

// Organisation home: org > teams. Org members see every team in the org and can join it in one click.
export default function Teams() {
  const router = useRouter();
  const { session, loading } = useSession();
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [orgId, setOrgId] = useState<string | null>(null);
  const [teams, setTeams] = useState<TeamRow[]>([]);
  const [err, setErr] = useState("");
  const [ready, setReady] = useState(false);
  const uid = session?.user.id;

  const loadOrgs = useCallback(async () => {
    const sb = supabaseBrowser();
    await sb.rpc("claim_orgs_by_domain");
    const { data, error } = await sb.from("organizations").select("*, org_members(count)").order("created_at");
    if (error) return setErr(error.message);
    setOrgs(data ?? []);
    const saved = localStorage.getItem("echo_org");
    const pick = (data ?? []).find((o) => o.id === saved)?.id ?? data?.[0]?.id ?? null;
    setOrgId(pick);
    setReady(true);
  }, []);

  const loadTeams = useCallback(async (o: string) => {
    const { data, error } = await supabaseBrowser().from("teams").select("id, name, join_code, created_at, org_id, team_members(user_id)").eq("org_id", o).order("created_at", { ascending: false });
    if (error) setErr(error.message); else setTeams((data ?? []) as TeamRow[]);
  }, []);

  useEffect(() => {
    if (loading) return;
    if (!session) router.replace("/login"); else loadOrgs();
  }, [loading, session, router, loadOrgs]);
  useEffect(() => { if (orgId) { localStorage.setItem("echo_org", orgId); loadTeams(orgId); } }, [orgId, loadTeams]);

  const org = orgs.find((o) => o.id === orgId);
  const user = session?.user;

  const [copied, setCopied] = useState(false);
  const signOut = () => { localStorage.removeItem("echo_org"); supabaseBrowser().auth.signOut(); };

  return (
    <main className="flex h-dvh flex-col bg-zinc-50">
      <header className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-zinc-200 bg-white px-6">
        <div className="flex min-w-0 items-center gap-3">
          <Logo size={32} />
          <div className="min-w-0">
            <h1 className="truncate text-[15px] font-semibold text-zinc-950">{org ? org.name : "DejaVu"}</h1>
            <p className="truncate text-[12.5px] text-zinc-500">Signed in as {user?.user_metadata?.display_name ?? user?.email}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {orgs.length > 1 && (
            <>
              <label htmlFor="org-sw" className="sr-only">Organisation</label>
              <select id="org-sw" className="input h-9 w-52" value={orgId ?? ""} onChange={(e) => setOrgId(e.target.value)}>
                {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </>
          )}
          <button className="btn-ghost" onClick={signOut}>Sign out</button>
        </div>
      </header>
      {err && <p role="alert" className="border-b border-rose-200 bg-rose-50 px-6 py-2 text-[13px] text-rose-800">{err}</p>}

      {ready && !org && <OrgSetup onDone={(id) => { localStorage.setItem("echo_org", id); loadOrgs(); }} setErr={setErr} />}

      {org && (
        <div className="grid min-h-0 flex-1 lg:grid-cols-[340px_minmax(0,1fr)]">
          <aside className="min-h-0 space-y-6 overflow-y-auto border-b border-zinc-200 bg-white p-6 lg:border-b-0 lg:border-r">
            <section>
              <h2 className="text-sm font-semibold text-zinc-900">Organisation</h2>
              <dl className="mt-3 divide-y divide-zinc-100 rounded-lg border border-zinc-200 text-[13px]">
                <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                  <dt className="text-zinc-500">Invite code</dt>
                  <dd><button className="font-mono font-medium text-zinc-900 hover:text-indigo-700" title="Copy invite code"
                    onClick={() => { navigator.clipboard.writeText(org.org_code); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
                    {copied ? "Copied" : org.org_code}</button></dd>
                </div>
                <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                  <dt className="text-zinc-500">Auto-join domain</dt><dd className="text-zinc-900">{org.email_domain ? `@${org.email_domain}` : "Not set"}</dd>
                </div>
                <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                  <dt className="text-zinc-500">Members</dt><dd className="tabular-nums text-zinc-900">{org.org_members?.[0]?.count ?? 1}</dd>
                </div>
              </dl>
            </section>
            <TeamActions orgId={org.id} setErr={setErr} onJoined={(id) => router.push(`/t/${id}`)} />
          </aside>

          <section className="min-h-0 overflow-y-auto p-6">
            <div className="mb-4 flex items-baseline justify-between">
              <h2 className="text-[17px] font-semibold text-zinc-950">Teams</h2>
              <span className="text-[13px] text-zinc-500">{teams.length} in {org.name}</span>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
              {teams.map((t) => {
                const member = t.team_members.some((m) => m.user_id === uid);
                return (
                  <article key={t.id} className="card flex flex-col p-5">
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="truncate text-[15px] font-semibold text-zinc-950">{t.name}</h3>
                      {member && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[12px] font-medium text-emerald-700">Member</span>}
                    </div>
                    <p className="mt-1 text-sm text-slate-600">{t.team_members.length} member{t.team_members.length === 1 ? "" : "s"}, created {fmtTime(t.created_at)}</p>
                    <div className="mt-5 flex items-center justify-between">
                      <span className="font-mono text-[13px] font-medium text-slate-600">{t.join_code}</span>
                      {member
                        ? <Link className="btn-primary btn-sm" href={`/t/${t.id}`}>Open workspace</Link>
                        : <button className="btn-ghost btn-sm" onClick={async () => {
                            const { error } = await supabaseBrowser().rpc("join_org_team", { p_team: t.id });
                            if (error) setErr(error.message); else router.push(`/t/${t.id}`);
                          }}>Join team</button>}
                    </div>
                  </article>
                );
              })}
            </div>
            {!teams.length && (
              <div className="grid h-64 place-items-center rounded-lg border border-dashed border-zinc-300 text-center">
                <p className="max-w-xs text-sm text-zinc-500">No teams yet. Create the first one on the left, then share its join code.</p>
              </div>
            )}
          </section>
        </div>
      )}
    </main>
  );
}

function OrgSetup({ onDone, setErr }: { onDone: (id: string) => void; setErr: (s: string) => void }) {
  const [name, setName] = useState("");
  const [domain, setDomain] = useState("");
  const [code, setCode] = useState("");
  async function create(e: React.FormEvent) {
    e.preventDefault(); setErr("");
    const { data, error } = await supabaseBrowser().from("organizations")
      .insert({ name: name.trim(), email_domain: domain.trim().replace(/^@/, "").toLowerCase() || null }).select().single();
    if (error) return setErr(error.message.includes("email_domain") ? "That domain is already registered by another organisation." : error.message);
    onDone(data.id);
  }
  async function join(e: React.FormEvent) {
    e.preventDefault(); setErr("");
    const { data, error } = await supabaseBrowser().rpc("join_org", { code });
    if (error) return setErr(error.message);
    onDone(data as string);
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto p-6">
      <div className="w-full max-w-4xl">
      <h2 className="text-2xl font-semibold tracking-tight text-zinc-950">Set up your organisation</h2>
      <p className="mb-6 mt-1 text-sm text-zinc-500">Organisations hold your teams. Everyone in an organisation can see and join its teams.</p>
      <div className="grid gap-4 md:grid-cols-2">
        <form onSubmit={create} className="card space-y-3 p-5">
          <h3 className="text-sm font-semibold">Create an organisation</h3>
          <div><label className="label" htmlFor="on">Organisation name</label>
            <input id="on" className="input" required value={name} onChange={(e) => setName(e.target.value)} placeholder="HackHere Labs" /></div>
          <div><label className="label" htmlFor="od">Email domain for auto-join (optional)</label>
            <input id="od" className="input" value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="yourcollege.edu" />
            <p className="mt-1.5 text-[12.5px] text-zinc-500">Leave empty for gmail.com teams and share the org code instead.</p></div>
          <button className="btn-primary w-full">Create organisation</button>
        </form>
        <form onSubmit={join} className="card space-y-3 p-5">
          <h3 className="text-sm font-semibold">Join an organisation</h3>
          <div><label className="label" htmlFor="oc">8-character org code</label>
            <input id="oc" className="input font-mono uppercase tracking-widest" required maxLength={8} value={code} onChange={(e) => setCode(e.target.value)} placeholder="1A2B3C4D" /></div>
          <button className="btn-ghost w-full">Join organisation</button>
        </form>
      </div>
      </div>
    </div>
  );
}

function TeamActions({ orgId, setErr, onJoined }: { orgId: string; setErr: (s: string) => void; onJoined: (id: string) => void }) {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  async function create(e: React.FormEvent) {
    e.preventDefault(); setErr("");
    const { data, error } = await supabaseBrowser().from("teams").insert({ name: name.trim(), org_id: orgId }).select().single();
    if (error) return setErr(error.message);
    onJoined(data.id);
  }
  async function join(e: React.FormEvent) {
    e.preventDefault(); setErr("");
    const { data, error } = await supabaseBrowser().rpc("join_team", { code });
    if (error) return setErr(error.message);
    onJoined(data as string);
  }
  return (
    <>
      <form onSubmit={create} className="space-y-3">
        <h2 className="text-sm font-semibold text-zinc-900">Create a team</h2>
        <div><label className="label" htmlFor="tn">Team name</label>
          <input id="tn" className="input" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Echo Squad" /></div>
        <button className="btn-primary w-full">Create team</button>
      </form>
      <form onSubmit={join} className="space-y-3 border-t border-zinc-100 pt-6">
        <h2 className="text-sm font-semibold text-zinc-900">Join with a code</h2>
        <div><label className="label" htmlFor="jc">Team join code</label>
          <input id="jc" className="input font-mono uppercase tracking-widest" required maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} placeholder="AB12CD" /></div>
        <button className="btn-ghost w-full">Join team</button>
      </form>
    </>
  );
}
