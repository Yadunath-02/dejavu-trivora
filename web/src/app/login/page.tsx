"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Logo from "@/components/Logo";
import { supabaseBrowser, supabaseConfigured } from "@/lib/supabase";
import { useSession } from "@/lib/client";

export default function Login() {
  const router = useRouter();
  const { session } = useSession();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [orgCode, setOrgCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Organisation sign-in: after auth, join orgs by email domain and by the org code typed here.
  useEffect(() => {
    if (!session) return;
    (async () => {
      const sb = supabaseBrowser();
      await sb.rpc("claim_orgs_by_domain");
      const code = orgCode.trim() || localStorage.getItem("echo_pending_org") || "";
      if (code) {
        const { data, error } = await sb.rpc("join_org", { code });
        localStorage.removeItem("echo_pending_org");
        if (error) { setMsg({ ok: false, text: error.message }); return; }
        localStorage.setItem("echo_org", data as string);
      }
      router.replace("/teams");
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, router]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    if (orgCode.trim()) localStorage.setItem("echo_pending_org", orgCode.trim());
    const sb = supabaseBrowser();
    const { data, error } = mode === "signin"
      ? await sb.auth.signInWithPassword({ email, password })
      : await sb.auth.signUp({ email, password, options: { data: { display_name: name || email.split("@")[0] }, emailRedirectTo: `${location.origin}/teams` } });
    setBusy(false);
    if (error) return setMsg({ ok: false, text: error.message });
    if (mode === "signup" && !data.session) setMsg({ ok: true, text: "Check your inbox to confirm your email, then sign in." });
  }

  return (
    <main className="grid h-dvh lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <section className="relative hidden overflow-hidden bg-zinc-950 text-white lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div className="flex items-center gap-3">
          <Logo size={36} />
          <span className="text-lg font-semibold">DejaVu</span>
        </div>
        <svg aria-hidden viewBox="0 0 600 600" className="pointer-events-none absolute left-[42%] top-1/2 h-[720px] w-[720px] -translate-y-1/2">
          {[60, 120, 185, 255, 330].map((r, i) => (
            <circle key={r} cx="300" cy="300" r={r} fill="none" stroke="#818cf8" strokeOpacity={0.5 - i * 0.09} strokeWidth="1" />
          ))}
          {[[300, 240], [372, 318], [238, 352], [430, 170], [150, 260], [465, 420], [205, 470]].map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r={i < 3 ? 5 : 3.5} fill={i < 3 ? "#a5b4fc" : "#52525b"} />
          ))}
          <circle cx="300" cy="300" r="16" fill="#fafafa" />
        </svg>
        <div className="relative max-w-md">
          <h1 className="text-[34px] font-semibold leading-[1.15] tracking-tight text-white">Every decision your team made, one search away.</h1>
          <p className="mt-4 text-[15px] leading-relaxed text-zinc-400">
            DejaVu collects your WhatsApp groups, mail, repos and documents into one shared memory, groups them by topic and flags when a question was already answered.
          </p>
        </div>
        <p className="relative text-[13px] text-zinc-500">Built for TRIVORA 2026</p>
      </section>

      <section className="flex items-center justify-center overflow-y-auto bg-white p-6 sm:p-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-3 lg:hidden"><Logo size={32} /><span className="text-lg font-semibold">DejaVu</span></div>
          <h2 className="text-2xl font-semibold tracking-tight text-zinc-950">{mode === "signin" ? "Sign in" : "Create your account"}</h2>
          <p className="mt-1 text-sm text-zinc-500">{mode === "signin" ? "Welcome back. Use your work email." : "It takes a few seconds. No email confirmation needed."}</p>
          {!supabaseConfigured && (
            <p className="mt-4 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              Supabase isn&apos;t configured. Copy <code>.env.example</code> to <code>.env.local</code> and fill in your project URL and anon key.
            </p>
          )}
          <form onSubmit={submit} className="mt-8 space-y-4">
            {mode === "signup" && (
              <div><label className="label" htmlFor="name">Your name</label>
                <input id="name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Shown to your team" /></div>
            )}
            <div><label className="label" htmlFor="email">Email</label>
              <input id="email" type="email" autoComplete="email" required className="input" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
            <div><label className="label" htmlFor="pw">Password</label>
              <input id="pw" type="password" autoComplete={mode === "signin" ? "current-password" : "new-password"} required minLength={6} className="input" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
            <div><label className="label" htmlFor="org">Organisation code <span className="font-normal text-zinc-500">(optional)</span></label>
              <input id="org" className="input font-mono uppercase tracking-widest" maxLength={8} value={orgCode} onChange={(e) => setOrgCode(e.target.value)} placeholder="1A2B3C4D" />
              <p className="mt-1.5 text-[12.5px] text-zinc-500">Work email on a registered domain? You join your organisation automatically.</p></div>
            {msg && <p role="alert" className={`text-[13px] ${msg.ok ? "text-emerald-700" : "text-rose-700"}`}>{msg.text}</p>}
            <button type="submit" className="btn-primary h-10 w-full" disabled={busy}>{busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}</button>
          </form>
          <p className="mt-6 text-center text-sm text-zinc-500">
            {mode === "signin" ? "New to DejaVu? " : "Already have an account? "}
            <button type="button" className="font-medium text-zinc-900 underline-offset-4 hover:underline" onClick={() => { setMode(mode === "signin" ? "signup" : "signin"); setMsg(null); }}>
              {mode === "signin" ? "Create an account" : "Sign in"}
            </button>
          </p>
        </div>
      </section>
    </main>
  );
}
