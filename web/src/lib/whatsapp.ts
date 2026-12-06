// Rule-based parser for WhatsApp "Export chat" .txt files (no AI).
// Handles the common Android and iPhone formats, e.g.
//   Android: 05/12/2026, 10:15 pm - Arun: Let's use Supabase
//   Android: 12/5/26, 22:15 - Arun: Let's use Supabase
//   iPhone : [05/12/26, 10:15:30 PM] Arun: Let's use Supabase
// Lines that don't start with a timestamp are continuations of the previous message.

export type ParsedMessage = {
  sender: string;
  sentAt: string | null; // ISO string
  body: string;
  rawTimestamp: string;
  subject?: string | null;
};

export type ParseResult = {
  messages: ParsedMessage[];
  skippedSystem: number;
  skippedMedia: number;
  dateOrder: "DMY" | "MDY";
  participants: string[];
};

// [date, time] optional brackets, then " - " (Android) or "] " (iOS)
const LINE_RE =
  /^‎?\[?(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([aApP]\.?\s?[mM]\.?)?\]?\s*(?:-\s)?(.*)$/;

const MEDIA_RE =
  /^(<media omitted>|<attached:.*>|image omitted|video omitted|audio omitted|sticker omitted|gif omitted|document omitted|.*\(file attached\))$/i;

const SYSTEM_HINTS = [
  "messages and calls are end-to-end encrypted",
  "created group",
  "added",
  "removed",
  "left",
  "joined using this group's invite link",
  "changed the subject",
  "changed this group's icon",
  "changed the group description",
  "deleted this group's icon",
  "you're now an admin",
  "security code changed",
  "this message was deleted",
  "you deleted this message",
  "null",
];

function detectDateOrder(text: string): "DMY" | "MDY" {
  // If any first number > 12 it must be the day -> DMY. If any second number > 12 -> MDY.
  // Default DMY (India / most of the world).
  let dmy = 0;
  let mdy = 0;
  const re = /^‎?\[?(\d{1,2})[\/.\-](\d{1,2})[\/.\-]\d{2,4},/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (+m[1] > 12) dmy++;
    if (+m[2] > 12) mdy++;
  }
  return mdy > dmy ? "MDY" : "DMY";
}

// GUESS: chat timestamps have no time zone. We assume IST (+05:30) because the demo group is in India.
// Change CHAT_TZ_OFFSET in .env if the group is elsewhere.
function toIso(
  a: number, b: number, y: number, hh: number, mm: number, ss: number,
  ampm: string | undefined, order: "DMY" | "MDY", tzOffset: string,
): string | null {
  const day = order === "DMY" ? a : b;
  const month = order === "DMY" ? b : a;
  const year = y < 100 ? 2000 + y : y;
  let hour = hh;
  if (ampm) {
    const pm = /p/i.test(ampm);
    if (pm && hour < 12) hour += 12;
    if (!pm && hour === 12) hour = 0;
  }
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23) return null;
  const p = (n: number) => String(n).padStart(2, "0");
  const iso = `${year}-${p(month)}-${p(day)}T${p(hour)}:${p(mm)}:${p(ss)}${tzOffset}`;
  const d = new Date(iso);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

export function parseWhatsApp(text: string, tzOffset = "+05:30"): ParseResult {
  const clean = text.replace(/\r\n?/g, "\n").replace(/ /g, " ").replace(/ /g, " ");
  const order = detectDateOrder(clean);
  const messages: ParsedMessage[] = [];
  let skippedSystem = 0;
  let skippedMedia = 0;
  let current: ParsedMessage | null = null;

  const push = () => {
    if (!current) return;
    current.body = current.body.replace(/\s*<This message was edited>\s*$/i, "").trim();
    if (!current.body) return;
    if (MEDIA_RE.test(current.body)) { skippedMedia++; return; }
    messages.push(current);
  };

  for (const rawLine of clean.split("\n")) {
    const line = rawLine.replace(/^‎/, "");
    const m = LINE_RE.exec(line);
    if (!m) {
      if (current && line.trim()) current.body += "\n" + line;
      continue;
    }
    push();
    current = null;
    const [, a, b, y, hh, mm, ss, ampm, rest] = m;
    const sep = rest.indexOf(": ");
    if (sep <= 0) {
      skippedSystem++; // e.g. "Arun created group" has no "Name: "
      continue;
    }
    const sender = rest.slice(0, sep).replace(/^~\s?/, "").trim();
    const body = rest.slice(sep + 2);
    if (SYSTEM_HINTS.some((h) => body.trim().toLowerCase() === h)) { skippedSystem++; continue; }
    current = {
      sender,
      sentAt: toIso(+a, +b, +y, +hh, +mm, ss ? +ss : 0, ampm, order, tzOffset),
      body,
      rawTimestamp: line.slice(0, line.length - rest.length).replace(/[\[\]\-\s]+$/, ""),
    };
  }
  push();

  const participants = [...new Set(messages.map((m) => m.sender))];
  return { messages, skippedSystem, skippedMedia, dateOrder: order, participants };
}

/** Strip basic Markdown wrappers (code fences, blockquotes, list markers, bold **) before running WhatsApp parsing. */
function stripMarkdownWrappers(raw: string): string {
  const out: string[] = [];
  for (const rawLine of raw.replace(/\r\n?/g, "\n").split("\n")) {
    const t = rawLine.trim();
    if (/^```/.test(t)) continue;
    const unwrapped = rawLine
      .replace(/^\s*>\s?/, "")
      .replace(/^\s*[-*+]\s+/, "")
      .replace(/\*\*/g, "")
      .replace(/__/g, "");
    out.push(unwrapped);
  }
  return out.join("\n");
}

function detectMarkdownDate(text: string): string | null {
  const iso = /\b(20\d{2})-(\d{2})-(\d{2})\b/.exec(text);
  if (iso) {
    const d = new Date(`${iso[1]}-${iso[2]}-${iso[3]}T09:00:00+05:30`);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  const dmy = /\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](20\d{2})\b/.exec(text);
  if (dmy) {
    const dd = dmy[1].padStart(2, "0");
    const mm = dmy[2].padStart(2, "0");
    const d = new Date(`${dmy[3]}-${mm}-${dd}T09:00:00+05:30`);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  return null;
}

/**
 * Parse Markdown chat transcripts or structured notes when standard WhatsApp timestamps are absent.
 * Detects speaker lines (`**Name:** msg` / `Name: msg`) or splits by headings (`#`, `##`, `###`) & paragraphs.
 */
function parseMarkdownChatOrNotes(text: string, filename = "chat.md"): ParseResult {
  const clean = text.replace(/\r\n?/g, "\n");
  const lines = clean.split("\n");
  const fallbackIso = detectMarkdownDate(clean) ?? new Date().toISOString();

  let currentHeading = filename.replace(/\.[^.]+$/, "") || "Markdown Notes";
  let currentDate = fallbackIso;
  const messages: ParsedMessage[] = [];
  let activeMsg: ParsedMessage | null = null;
  let paragraphBuf: string[] = [];

  const flushParagraph = () => {
    if (!paragraphBuf.length) return;
    const body = paragraphBuf.join("\n").trim();
    paragraphBuf = [];
    if (!body) return;
    messages.push({
      sender: "Markdown Notes",
      sentAt: currentDate,
      body,
      rawTimestamp: currentDate.slice(0, 10),
      subject: currentHeading,
    });
  };

  const flushActive = () => {
    if (!activeMsg) return;
    activeMsg.body = activeMsg.body.trim();
    if (activeMsg.body) messages.push(activeMsg);
    activeMsg = null;
  };

  const speakerRe = /^(?:[-*+]\s+|>\s*)?(?:\*\*([A-Za-z0-9 ._-]{2,40}?):?\*\*:?|([A-Za-z][A-Za-z0-9 ._-]{1,32}):)\s+(.+)$/;
  const skipPrefixes = new Set([
    "date", "project", "attendees", "participants", "topic", "subject", "title", "source",
    "http", "https", "decision", "decided", "problem", "issue", "solution", "fix",
    "action item", "summary", "rationale", "note", "notes", "status", "key details",
  ]);

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (/^```/.test(trimmed)) continue;

    const lineDate = detectMarkdownDate(trimmed);
    if (lineDate) currentDate = lineDate;

    const headingMatch = /^#{1,4}\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      flushActive();
      flushParagraph();
      currentHeading = headingMatch[1].replace(/\*\*/g, "").trim() || currentHeading;
      continue;
    }

    if (!trimmed) {
      flushActive();
      flushParagraph();
      continue;
    }

    const sp = speakerRe.exec(trimmed);
    const candidateSpeaker = (sp?.[1] || sp?.[2] || "").trim();
    if (sp && candidateSpeaker && !skipPrefixes.has(candidateSpeaker.toLowerCase())) {
      flushParagraph();
      flushActive();
      activeMsg = {
        sender: candidateSpeaker,
        sentAt: currentDate,
        body: sp[3].trim(),
        rawTimestamp: currentDate.slice(0, 10),
        subject: currentHeading,
      };
      continue;
    }

    if (activeMsg) {
      activeMsg.body += `\n${trimmed}`;
    } else {
      paragraphBuf.push(trimmed);
    }
  }

  flushActive();
  flushParagraph();

  const participants = [...new Set(messages.map((m) => m.sender))];
  return {
    messages,
    skippedSystem: 0,
    skippedMedia: 0,
    dateOrder: "DMY",
    participants,
  };
}

export function parseWhatsAppOrMarkdown(
  text: string,
  opts?: { filename?: string; tzOffset?: string },
): ParseResult {
  const tzOffset = opts?.tzOffset ?? "+05:30";
  const filename = opts?.filename ?? "chat.txt";
  const unwrapped = stripMarkdownWrappers(text);
  const wa = parseWhatsApp(unwrapped, tzOffset);
  if (wa.messages.length >= 1) return wa;
  return parseMarkdownChatOrNotes(text, filename);
}
