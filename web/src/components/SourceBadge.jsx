import {
  Calendar,
  FileSpreadsheet,
  FolderGit2,
  Mail,
  MessageSquare,
  Upload,
  Users,
  Video,
  ExternalLink,
} from "lucide-react";

const PROVIDER_META = {
  manual: { label: "Manual Upload", Icon: Upload, cls: "border-zinc-200 bg-zinc-100 text-zinc-700" },
  gmail: { label: "Gmail", Icon: Mail, cls: "border-rose-200 bg-rose-50 text-rose-800" },
  google_drive: { label: "Google Drive", Icon: FileSpreadsheet, cls: "border-amber-200 bg-amber-50 text-amber-900" },
  google_meet: { label: "Google Meet", Icon: Video, cls: "border-emerald-200 bg-emerald-50 text-emerald-800" },
  google_calendar: { label: "Google Calendar", Icon: Calendar, cls: "border-sky-200 bg-sky-50 text-sky-800" },
  github: { label: "GitHub", Icon: FolderGit2, cls: "border-zinc-300 bg-zinc-900 text-white" },
  slack: { label: "Slack", Icon: MessageSquare, cls: "border-purple-200 bg-purple-50 text-purple-800" },
  microsoft_teams: { label: "Microsoft Teams", Icon: Users, cls: "border-indigo-200 bg-indigo-50 text-indigo-800" },
};

export const SOURCE_FILTER_OPTIONS = [
  { value: "all", label: "All Sources" },
  { value: "manual", label: "Manual Uploads" },
  { value: "gmail", label: "Gmail" },
  { value: "google_drive", label: "Google Drive" },
  { value: "google_meet", label: "Google Meet" },
  { value: "google_calendar", label: "Google Calendar" },
  { value: "github", label: "GitHub" },
  { value: "slack", label: "Slack" },
  { value: "microsoft_teams", label: "Microsoft Teams" },
];

export default function SourceBadge({ provider = "manual", sourceUrl = "", showExternal = false }) {
  const key = String(provider || "manual").toLowerCase();
  const meta = PROVIDER_META[key] || {
    label: key.replace(/_/g, " "),
    Icon: Upload,
    cls: "border-zinc-200 bg-zinc-100 text-zinc-700",
  };
  const Icon = meta.Icon;

  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${meta.cls}`}
      >
        <Icon className="h-3 w-3 shrink-0" />
        {meta.label}
      </span>
      {showExternal && sourceUrl && (
        <a
          href={sourceUrl}
          target="_blank"
          rel="noreferrer noopener"
          aria-label={`Open original ${meta.label} item`}
          className="inline-flex items-center gap-0.5 text-[11px] font-medium text-zinc-600 underline-offset-2 hover:text-zinc-950 hover:underline"
        >
          Source
          <ExternalLink className="h-3 w-3" />
        </a>
      )}
    </span>
  );
}
