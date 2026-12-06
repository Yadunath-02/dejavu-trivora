"use client";
import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabaseBrowser } from "./supabase";

const GMAIL_TOKEN_KEY = "echo_gmail_token";

export function useSession() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const sb = supabaseBrowser();
    sb.auth.getSession().then(({ data }) => {
      setSession(data.session);
      saveProviderToken(data.session);
      setLoading(false);
    });
    const { data: sub } = sb.auth.onAuthStateChange((_e, s) => {
      setSession(s);
      saveProviderToken(s);
    });
    return () => sub.subscription.unsubscribe();
  }, []);
  return { session, loading };
}

// After "Connect Gmail" (Google OAuth via Supabase) the Google access token is only
// available right after the redirect, so keep it for this browser tab.
function saveProviderToken(s: Session | null) {
  if (s?.provider_token) sessionStorage.setItem(GMAIL_TOKEN_KEY, s.provider_token);
}
export const gmailToken = () => (typeof window === "undefined" ? null : sessionStorage.getItem(GMAIL_TOKEN_KEY));
export const setGmailToken = (t: string) => sessionStorage.setItem(GMAIL_TOKEN_KEY, t);

export async function api<T = unknown>(path: string, body: unknown): Promise<T> {
  const { data } = await supabaseBrowser().auth.getSession();
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? `Request failed (${res.status})`);
  return json as T;
}

// Same as api(), for file uploads (multipart form data).
export async function apiForm<T = unknown>(path: string, form: FormData): Promise<T> {
  const { data } = await supabaseBrowser().auth.getSession();
  const res = await fetch(path, { method: "POST", headers: { Authorization: `Bearer ${data.session?.access_token ?? ""}` }, body: form });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? `Request failed (${res.status})`);
  return json as T;
}

export function fmtTime(iso: string | null | undefined) {
  if (!iso) return "unknown time";
  return new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function fmtDay(iso: string | null | undefined) {
  if (!iso) return "?";
  return new Date(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
}
