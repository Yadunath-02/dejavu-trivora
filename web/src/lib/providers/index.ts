import type { SourceRecord } from "./types";
import { fetchGmail } from "../gmail";
import { fetchGitHub } from "./github";
import { fetchSlack } from "./slack";
import { fetchCalendar, fetchDrive, fetchMeet } from "./google";
import { fetchTeams } from "./teams";
import { fetchNotion } from "./notion";

// Runs one provider and returns normalised records.
export async function fetchProvider(provider: string, token: string, cfg: Record<string, string>): Promise<SourceRecord[]> {
  switch (provider) {
    case "gmail": {
      const mails = await fetchGmail(token, cfg.query || "newer_than:30d", 30);
      return mails.map((m) => ({
        externalId: `gmail:${m.id}`, provider, sourceType: "email", title: m.subject, content: m.body,
        author: m.from, url: `https://mail.google.com/mail/u/0/#all/${m.id}`, timestamp: m.sentAt,
      }));
    }
    case "github": return fetchGitHub(token, cfg.repo);
    case "slack": return fetchSlack(token, cfg.channels);
    case "google_drive": return fetchDrive(token, cfg);
    case "google_meet": return fetchMeet(token, cfg);
    case "google_calendar": return fetchCalendar(token, cfg);
    case "microsoft_teams": return fetchTeams(token, cfg);
    case "notion": return fetchNotion(token, cfg);
    default: throw new Error("Unknown app.");
  }
}
