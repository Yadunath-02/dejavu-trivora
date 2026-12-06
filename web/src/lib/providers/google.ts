import type { SourceRecord } from "./types";
import { chunkText } from "../chunk";

// Google Drive, Meet transcripts and Calendar with one OAuth access token (ya29...).
// Scopes: drive.readonly (Drive and Meet transcripts) and calendar.readonly (Calendar).

async function g<T>(token: string, url: string, asText = false): Promise<T> {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const msg = data?.error?.message ?? res.statusText;
    if (res.status === 401) throw new Error("Google rejected the token. It may have expired (they last about an hour). Paste a fresh one.");
    if (res.status === 403) throw new Error(`Google refused access: ${msg}. Check the token has the right scope.`);
    throw new Error(`Google ${res.status}: ${msg}`);
  }
  return (asText ? await res.text() : await res.json()) as T;
}

type DriveFile = {
  id: string; name: string; mimeType: string; modifiedTime: string; webViewLink?: string;
  lastModifyingUser?: { displayName?: string; emailAddress?: string }; owners?: { displayName?: string; emailAddress?: string }[];
};
const DOC = "application/vnd.google-apps.document";
const DRIVE = "https://www.googleapis.com/drive/v3/files";

async function fileText(token: string, f: DriveFile) {
  const url = f.mimeType === DOC ? `${DRIVE}/${f.id}/export?mimeType=text/plain` : `${DRIVE}/${f.id}?alt=media`;
  return g<string>(token, url, true);
}

async function driveDocs(token: string, q: string, provider: string, sourceType: string, limit: number): Promise<SourceRecord[]> {
  const params = new URLSearchParams({
    q, orderBy: "modifiedTime desc", pageSize: String(limit), supportsAllDrives: "true", includeItemsFromAllDrives: "true",
    fields: "files(id,name,mimeType,modifiedTime,webViewLink,lastModifyingUser(displayName,emailAddress),owners(displayName,emailAddress))",
  });
  const { files } = await g<{ files: DriveFile[] }>(token, `${DRIVE}?${params}`);
  const out: SourceRecord[] = [];
  for (const f of files ?? []) {
    const text = (await fileText(token, f).catch(() => "")).trim();
    if (!text) continue;
    const author = f.lastModifyingUser?.displayName || f.owners?.[0]?.displayName || f.owners?.[0]?.emailAddress || "Google Drive";
    const parts = chunkText(text.slice(0, 40000));
    parts.forEach((c, i) => out.push({
      externalId: `${provider}:${f.id}:${f.modifiedTime}:${i}`, provider, sourceType,
      title: parts.length > 1 ? `${f.name} (part ${i + 1})` : f.name, content: c, author,
      url: f.webViewLink ?? `https://drive.google.com/file/d/${f.id}/view`, timestamp: f.modifiedTime,
    }));
  }
  return out;
}

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

export function fetchDrive(token: string, cfg: Record<string, string>) {
  const types = `(mimeType='${DOC}' or mimeType='text/plain' or mimeType='text/markdown')`;
  const folder = (cfg.folderId ?? "").trim().replace(/^.*folders\//, "").replace(/[?/].*$/, "");
  const name = (cfg.nameFilter ?? "").trim();
  const q = ["trashed=false", types, folder && `'${esc(folder)}' in parents`, name && `name contains '${esc(name)}'`].filter(Boolean).join(" and ");
  return driveDocs(token, q, "google_drive", "document", 15);
}

// Meet saves transcripts and "Notes by Gemini" as Google Docs in the organiser's Drive.
export function fetchMeet(token: string, cfg: Record<string, string>) {
  const word = (cfg.nameFilter ?? "").trim();
  const names = word ? `name contains '${esc(word)}'` : "(name contains 'Transcript' or name contains 'Notes by Gemini' or name contains 'Meeting notes')";
  return driveDocs(token, `trashed=false and mimeType='${DOC}' and ${names}`, "google_meet", "meeting_transcript", 10);
}

type CalEvent = {
  id: string; summary?: string; description?: string; location?: string; htmlLink?: string; status?: string;
  start?: { dateTime?: string; date?: string }; organizer?: { displayName?: string; email?: string };
  creator?: { displayName?: string; email?: string }; attendees?: { displayName?: string; email?: string; responseStatus?: string }[];
};

export async function fetchCalendar(token: string, cfg: Record<string, string>): Promise<SourceRecord[]> {
  const cal = encodeURIComponent((cfg.calendarId ?? "").trim() || "primary");
  const days = Math.min(Math.max(Number(cfg.days) || 30, 1), 180);
  const params = new URLSearchParams({
    timeMin: new Date(Date.now() - days * 864e5).toISOString(), timeMax: new Date(Date.now() + 14 * 864e5).toISOString(),
    singleEvents: "true", orderBy: "startTime", maxResults: "100",
  });
  const { items } = await g<{ items: CalEvent[] }>(token, `https://www.googleapis.com/calendar/v3/calendars/${cal}/events?${params}`);
  return (items ?? []).filter((e) => e.status !== "cancelled" && e.summary).map((e) => {
    const when = e.start?.dateTime ?? (e.start?.date ? `${e.start.date}T00:00:00Z` : null);
    const people = (e.attendees ?? []).map((a) => a.displayName || a.email).filter(Boolean);
    const desc = (e.description ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    const content = [
      `Meeting: ${e.summary}`, desc && `Agenda: ${desc}`, e.location && `Where: ${e.location}`, people.length && `Attendees: ${people.join(", ")}`,
    ].filter(Boolean).join("\n");
    return {
      externalId: `google_calendar:${e.id}`, provider: "google_calendar", sourceType: "calendar_event", title: e.summary ?? null,
      content: content.slice(0, 4000), author: e.organizer?.displayName || e.organizer?.email || e.creator?.email || "Calendar",
      url: e.htmlLink ?? null, timestamp: when,
    };
  });
}
