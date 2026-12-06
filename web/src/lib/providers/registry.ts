// Connected Apps catalogue. Every app here syncs for real through its own provider module.
export type ProviderField = { key: string; label: string; placeholder?: string; help?: string };
export type ProviderMeta = {
  id: string;
  name: string;
  section: "Google Workspace" | "Engineering and team tools" | "Chats and files";
  description: string;
  live: boolean;
  keyLabel?: string;
  keyPrefixes?: string[];   // rule-based sanity check of the pasted key
  keyHelp?: string;
  keyOptional?: boolean;    // e.g. public GitHub repos work without a token
  fields?: ProviderField[];
};

export const PROVIDERS: ProviderMeta[] = [
  {
    id: "gmail", name: "Gmail", section: "Google Workspace", live: true,
    description: "Capture decisions and context from email threads.",
    keyLabel: "Google access token", keyPrefixes: ["ya29."],
    keyHelp: "Use Connect with Google, or paste a token from Google OAuth Playground (scope gmail.readonly). Tokens last about an hour.",
    fields: [
      { key: "query", label: "Gmail search filter", placeholder: "newer_than:30d label:project-echo" },
      { key: "clientDomains", label: "Client domains", placeholder: "acme.com" },
      { key: "devNames", label: "Dev people (names or emails)", placeholder: "bren@gmail.com, arun@gmail.com" },
    ],
  },
  {
    id: "google_drive", name: "Google Drive", section: "Google Workspace", live: true,
    description: "Index shared docs and project files.",
    keyLabel: "Google access token", keyPrefixes: ["ya29."],
    keyHelp: "From Google OAuth Playground with scope drive.readonly. Tokens last about an hour.",
    fields: [
      { key: "folderId", label: "Folder link or ID (optional)", placeholder: "https://drive.google.com/drive/folders/…" },
      { key: "nameFilter", label: "File name contains (optional)", placeholder: "spec" },
    ],
  },
  {
    id: "google_calendar", name: "Google Calendar", section: "Google Workspace", live: true,
    description: "Link meetings, agendas and attendees to the timeline.",
    keyLabel: "Google access token", keyPrefixes: ["ya29."],
    keyHelp: "Scope calendar.readonly. Imports the last 30 days and the next 14.",
    fields: [
      { key: "calendarId", label: "Calendar ID (optional)", placeholder: "primary" },
      { key: "days", label: "Days back", placeholder: "30" },
    ],
  },
  {
    id: "github", name: "GitHub", section: "Engineering and team tools", live: true,
    description: "Track issue and pull request discussions.",
    keyLabel: "Personal access token", keyPrefixes: ["ghp_", "github_pat_", "gho_"], keyOptional: true,
    keyHelp: "Optional for public repos. For private repos: GitHub › Settings › Developer settings › Personal access tokens, read-only access is enough.",
    fields: [{ key: "repo", label: "Repository", placeholder: "owner/repo" }],
  },
  {
    id: "slack", name: "Slack", section: "Engineering and team tools", live: true,
    description: "Surface key decisions from team channels.",
    keyLabel: "Bot token", keyPrefixes: ["xoxb-", "xoxp-"],
    keyHelp: "Create a Slack app with channels:history and users:read, install it, and invite the bot to the channels.",
    fields: [{ key: "channels", label: "Channel IDs", placeholder: "C0123ABCD, C0456EFGH", help: "Right-click a channel › View channel details › copy the ID at the bottom." }],
  },
  {
    id: "microsoft_teams", name: "Microsoft Teams", section: "Engineering and team tools", live: true,
    description: "Sync channel conversations.",
    keyLabel: "Microsoft Graph access token", keyPrefixes: ["eyJ", "EwB"],
    keyHelp: "From Graph Explorer (signed in, consent to ChannelMessage.Read.All), copy the access token. Lasts about an hour.",
    fields: [
      { key: "teamId", label: "Team ID (optional)", placeholder: "Leave empty to use your first teams" },
      { key: "channelIds", label: "Channel IDs (optional)", placeholder: "19:abc…@thread.tacv2" },
    ],
  },
  {
    id: "notion", name: "Notion", section: "Chats and files", live: true,
    description: "Import pages shared with your integration.",
    keyLabel: "Internal integration secret", keyPrefixes: ["ntn_", "secret_"],
    keyHelp: "notion.so/my-integrations › New integration › copy the secret. Then on each page: ••• › Connections › add it.",
    fields: [{ key: "search", label: "Only pages matching (optional)", placeholder: "Project Echo" }],
  },
];

export const providerMeta = (id: string) => PROVIDERS.find((p) => p.id === id);
