import { chunkText } from "./chunk";
import { parseWhatsAppOrMarkdown } from "./whatsapp";

// Rule-based readers for uploaded documents. No AI: each format is opened with a plain parser,
// and tables are turned into one memory item per row, with sender and date taken from columns
// whose header looks like "from / author / owner" and "date / time / created".

export type ParsedItem = { subject: string | null; body: string; sender: string | null; sentAt: string | null };
export type Parsed = { fileType: string; items: ParsedItem[]; rows?: number; pages?: number; slides?: number; sheets?: string[] };

export const FILE_TYPES: Record<string, string> = {
  pdf: "PDF", docx: "Word", pptx: "PowerPoint", xlsx: "Excel", csv: "CSV", tsv: "CSV", json: "JSON", txt: "Text", md: "Markdown", markdown: "Markdown",
};
export const ACCEPT = ".pdf,.docx,.pptx,.xlsx,.csv,.tsv,.json,.txt,.md,.markdown";
const MAX_ROWS = 3000;

const ext = (name: string) => (name.split(".").pop() ?? "").toLowerCase();

export async function parseFile(name: string, buf: Buffer): Promise<Parsed> {
  const e = ext(name);
  switch (e) {
    case "pdf": return pdf(buf);
    case "docx": return docx(buf);
    case "pptx": return pptx(buf);
    case "xlsx": return xlsx(buf);
    case "csv": case "tsv": return table("CSV", parseDelimited(buf.toString("utf8"), e === "tsv" ? "\t" : undefined));
    case "json": return json(buf.toString("utf8"));
    case "txt": return text(FILE_TYPES[e], buf.toString("utf8"));
    case "md": case "markdown": return markdownFile(name, buf.toString("utf8"));
    case "xls": case "doc": case "ppt":
      throw new Error(`Old .${e} files can't be read. Open it and save as .${e}x, then upload again.`);
    default:
      throw new Error("Unsupported file. Use PDF, Word (.docx), PowerPoint (.pptx), Excel (.xlsx), CSV, JSON, .txt or .md.");
  }
}

function markdownFile(name: string, raw: string): Parsed {
  const clean = raw.replace(/\r/g, "").slice(0, 2_000_000);
  const parsed = parseWhatsAppOrMarkdown(clean, { filename: name });
  if (parsed.messages.length > 0) {
    return {
      fileType: "Markdown",
      items: parsed.messages.map((m) => ({
        subject: m.subject ?? null,
        body: m.body,
        sender: m.sender === "Markdown Notes" ? null : m.sender,
        sentAt: m.sentAt,
      })),
    };
  }
  return text("Markdown", clean);
}

function text(fileType: string, s: string, label?: (i: number) => string): Parsed {
  const parts = chunkText(s.replace(/\r/g, "").slice(0, 2_000_000));
  return { fileType, items: parts.map((body, i) => ({ subject: label?.(i) ?? null, body, sender: null, sentAt: null })) };
}

// ---------- PDF: one or more chunks per page, labelled with the page number ----------
async function pdf(buf: Buffer): Promise<Parsed> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const doc = await getDocumentProxy(new Uint8Array(buf));
  const { text: pages } = await extractText(doc, { mergePages: false });
  const items: ParsedItem[] = [];
  pages.forEach((p, i) => {
    for (const c of chunkText(p.replace(/[ \t]+\n/g, "\n"))) items.push({ subject: `Page ${i + 1}`, body: c, sender: null, sentAt: null });
  });
  if (!items.length) throw new Error("This PDF has no selectable text (it may be a scan). Export it with text, or paste the text instead.");
  return { fileType: "PDF", items, pages: pages.length };
}

// ---------- Word ----------
async function docx(buf: Buffer): Promise<Parsed> {
  const mammoth = await import("mammoth");
  const { value } = await mammoth.extractRawText({ buffer: buf });
  return text("Word", value);
}

// ---------- PowerPoint: one item per slide, speaker notes included ----------
const xmlText = (xml: string) => [...xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => decode(m[1])).join(" ").replace(/\s+/g, " ").trim();
const decode = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

async function pptx(buf: Buffer): Promise<Parsed> {
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(buf);
  const num = (p: string) => Number(p.match(/(\d+)\.xml$/)?.[1] ?? 0);
  const slides = Object.keys(zip.files).filter((p) => /^ppt\/slides\/slide\d+\.xml$/.test(p)).sort((a, b) => num(a) - num(b));
  const items: ParsedItem[] = [];
  for (const p of slides) {
    const n = num(p);
    const body = xmlText(await zip.file(p)!.async("string"));
    const notesFile = zip.file(`ppt/notesSlides/notesSlide${n}.xml`);
    const notes = notesFile ? xmlText(await notesFile.async("string")).replace(/^\d+$/, "") : "";
    const all = [body, notes && `Notes: ${notes}`].filter(Boolean).join("\n");
    if (all) items.push({ subject: `Slide ${n}`, body: all, sender: null, sentAt: null });
  }
  if (!items.length) throw new Error("No text found on the slides.");
  return { fileType: "PowerPoint", items, slides: slides.length };
}

// ---------- tables (Excel, CSV, JSON arrays) ----------
type Table = { name?: string; header: string[]; rows: unknown[][] };

const SENDER = /^(from|sender|author|owner|name|user|by|assignee|assigned to|person|member|speaker)$|\bby$/i; // "Reported by", "Decided by"…
const DATE = /(date|time|timestamp|created|sent|when|updated|due)/i;
const TITLE = /^(title|subject|summary|topic|task|issue|item|decision)$/i;

function toIso(v: unknown): string | null {
  // Excel stores wall-clock times without a zone; read them as IST like the WhatsApp parser
  if (v instanceof Date && !isNaN(+v)) return new Date(+v - 330 * 60_000).toISOString();
  if (typeof v === "number" && v > 20000 && v < 80000) return new Date(Math.round((v - 25569) * 864e5) - 330 * 60_000).toISOString(); // Excel serial date, IST
  if (typeof v === "string" && v.trim()) {
    const s = v.trim();
    const dmy = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})(?:[ ,T]+(\d{1,2}):(\d{2}))?/); // Indian day-first dates
    if (dmy) {
      const y = dmy[3].length === 2 ? 2000 + Number(dmy[3]) : Number(dmy[3]);
      const d = new Date(Date.UTC(y, Number(dmy[2]) - 1, Number(dmy[1]), Number(dmy[4] ?? 0), Number(dmy[5] ?? 0)) - 330 * 60_000);
      if (!isNaN(+d)) return d.toISOString();
    }
    const t = Date.parse(s);
    if (!isNaN(t)) return new Date(t).toISOString();
  }
  return null;
}

const cellText = (v: unknown): string => {
  if (v == null) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 16).replace("T", " ");
  if (typeof v === "object") {
    const o = v as { text?: string; result?: unknown; richText?: { text: string }[]; hyperlink?: string };
    if (o.richText) return o.richText.map((r) => r.text).join("");
    if (o.text) return String(o.text);
    if (o.result !== undefined) return cellText(o.result);
    return JSON.stringify(v);
  }
  return String(v).trim();
};

function table(fileType: string, tables: Table[]): Parsed {
  const items: ParsedItem[] = [];
  let total = 0;
  for (const t of tables) {
    const header = t.header.map((h, i) => cellText(h) || `Column ${i + 1}`);
    const si = header.findIndex((h) => SENDER.test(h));
    const di = header.findIndex((h) => DATE.test(h));
    const ti = header.findIndex((h) => TITLE.test(h));
    for (const row of t.rows) {
      if (total >= MAX_ROWS) break;
      const cells = header.map((_, i) => cellText(row[i]));
      if (!cells.some(Boolean)) continue;
      total++;
      const body = header.map((h, i) => (cells[i] && i !== ti ? `${h}: ${cells[i]}` : "")).filter(Boolean).join("\n");
      items.push({
        subject: [t.name, ti >= 0 ? cells[ti] : null].filter(Boolean).join(" › ") || null,
        body: body || cells.join(", "),
        sender: si >= 0 && cells[si] ? cells[si] : null,
        sentAt: di >= 0 ? toIso(row[di]) : null,
      });
    }
  }
  if (!items.length) throw new Error("The file has no rows to import. The first row should be the column names.");
  return { fileType, items, rows: total, sheets: tables.map((t) => t.name).filter(Boolean) as string[] };
}

async function xlsx(buf: Buffer): Promise<Parsed> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const tables: Table[] = [];
  wb.eachSheet((ws) => {
    const all: unknown[][] = [];
    ws.eachRow({ includeEmpty: false }, (r) => { all.push((r.values as unknown[]).slice(1)); });
    if (all.length > 1) tables.push({ name: wb.worksheets.length > 1 ? ws.name : undefined, header: all[0].map(cellText), rows: all.slice(1) });
  });
  return table("Excel", tables);
}

// RFC 4180-style CSV: quoted fields, doubled quotes, newlines inside quotes. Detects , ; or tab.
export function parseDelimited(src: string, delim?: string): Table[] {
  const s = src.replace(/^﻿/, "");
  const first = s.split("\n", 1)[0];
  const d = delim ?? ([",", ";", "\t"].map((c) => [c, first.split(c).length] as const).sort((a, b) => b[1] - a[1])[0][0]);
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === '"' && s[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === d) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const clean = rows.filter((r) => r.some((c) => c.trim()));
  return clean.length > 1 ? [{ header: clean[0], rows: clean.slice(1) }] : [];
}

function json(src: string): Parsed {
  let data: unknown;
  try { data = JSON.parse(src); } catch { throw new Error("That JSON file is not valid JSON."); }
  // { "items": [...] } style wrappers: use the first array of objects found at the top level
  if (data && !Array.isArray(data) && typeof data === "object") {
    const arr = Object.values(data as Record<string, unknown>).find((v) => Array.isArray(v) && v.some((x) => x && typeof x === "object"));
    if (arr) data = arr;
  }
  if (Array.isArray(data) && data.some((x) => x && typeof x === "object" && !Array.isArray(x))) {
    const objs = data.filter((x) => x && typeof x === "object" && !Array.isArray(x)) as Record<string, unknown>[];
    const header = [...new Set(objs.flatMap((o) => Object.keys(o)))];
    const rows = objs.map((o) => header.map((h) => (o[h] !== null && typeof o[h] === "object" ? JSON.stringify(o[h]) : o[h])));
    return table("JSON", [{ header, rows }]);
  }
  return text("JSON", JSON.stringify(data, null, 2));
}
