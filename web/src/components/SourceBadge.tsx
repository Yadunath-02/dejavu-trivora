import { Calendar, FileText, FolderGit2, HardDrive, Mail, MessageCircle, MessageSquare, NotebookPen, PenLine, Upload, Users, Video, type LucideIcon } from "lucide-react";
import { BrandLogo } from "./BrandIcons";

const BRAND_KINDS = new Set(["whatsapp", "gmail", "google_drive", "google_calendar", "github", "slack", "microsoft_teams"]);

// One badge per platform, used wherever a message shows where it came from.
const META: Record<string, { label: string; Icon: LucideIcon; cls: string }> = {
  whatsapp: { label: "WhatsApp", Icon: MessageCircle, cls: "border-green-200 bg-green-50 text-green-800" },
  gmail: { label: "Gmail", Icon: Mail, cls: "border-rose-200 bg-rose-50 text-rose-800" },
  github: { label: "GitHub", Icon: FolderGit2, cls: "border-zinc-800 bg-zinc-900 text-white" },
  slack: { label: "Slack", Icon: MessageSquare, cls: "border-purple-200 bg-purple-50 text-purple-800" },
  google_drive: { label: "Drive", Icon: HardDrive, cls: "border-amber-200 bg-amber-50 text-amber-900" },
  google_meet: { label: "Meet", Icon: Video, cls: "border-emerald-200 bg-emerald-50 text-emerald-800" },
  google_calendar: { label: "Calendar", Icon: Calendar, cls: "border-sky-200 bg-sky-50 text-sky-800" },
  microsoft_teams: { label: "Teams", Icon: Users, cls: "border-indigo-200 bg-indigo-50 text-indigo-800" },
  notion: { label: "Notion", Icon: NotebookPen, cls: "border-zinc-200 bg-white text-zinc-800" },
  document: { label: "Document", Icon: FileText, cls: "border-zinc-200 bg-zinc-100 text-zinc-700" },
  echo: { label: "Team note", Icon: PenLine, cls: "border-indigo-200 bg-indigo-50 text-indigo-800" },
};

export const sourceLabel = (kind: string) => META[kind]?.label ?? kind.replace(/_/g, " ");

export default function SourceBadge({ kind, url, size = "sm" }: { kind: string; url?: string | null; size?: "sm" | "xs" }) {
  const m = META[kind] ?? { label: sourceLabel(kind), Icon: Upload, cls: "border-zinc-200 bg-zinc-100 text-zinc-700" };
  const Icon = m.Icon;
  const iconSize = size === "xs" ? 13 : 14;
  const badge = (
    <span className={`inline-flex items-center gap-1.5 rounded-full border font-semibold ${m.cls} px-2.5 py-0.5 text-[12.5px]`}>
      {BRAND_KINDS.has(kind) ? <BrandLogo provider={kind} size={iconSize} /> : <Icon className="h-3.5 w-3.5" aria-hidden />}
      {m.label}
    </span>
  );
  return url
    ? <a href={url} target="_blank" rel="noreferrer noopener" title={`Open the original in ${m.label}`} className="hover:opacity-80">{badge}</a>
    : badge;
}
