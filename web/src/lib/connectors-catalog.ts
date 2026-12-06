export type ConnectorMode = "live_oauth" | "configurable";
export type ConnectorAuthType = "oauth2" | "api_token";

export type GoogleWorkspaceToggleId =
  | "gmail"
  | "google_calendar"
  | "google_drive"
  | "google_docs"
  | "google_sheets"
  | "google_slides";

export interface SuiteSubApp {
  id: GoogleWorkspaceToggleId;
  name: string;
  description: string;
  iconKey: string;
  toggleProviderId: GoogleWorkspaceToggleId;
}

export interface ExtraConfigField {
  key: "base_url" | "domain" | "email" | "extra";
  label: string;
  placeholder: string;
  required?: boolean;
}

export interface CatalogConnector {
  id: string;
  name: string;
  category: string;
  description: string;
  iconKey: string;
  mode: ConnectorMode;
  authType: ConnectorAuthType;
  signInLabel: string;
  capabilities: string[];
  readOnlyScopes: string[];
  envVars: string[];
  subApps?: SuiteSubApp[];
  inputLabel?: string;
  inputPlaceholder?: string;
  extraFields?: ExtraConfigField[];
}

export const CONNECTOR_CATALOG: CatalogConnector[] = [
  {
    id: "google_workspace",
    name: "Google Workspace",
    category: "Productivity",
    description: "Summarize, search, and get answers across Gmail, Drive, Calendar, Docs, Sheets, and Slides.",
    iconKey: "google_workspace",
    mode: "live_oauth",
    authType: "oauth2",
    signInLabel: "OAuth 2.0 (Read-only)",
    capabilities: [
      "Retrieve grounded answers from your emails, documents, spreadsheets, and slides",
      "Summarize threads, specs, and meetings with clickable source citations",
      "Run exact table lookups and counts across connected spreadsheets",
    ],
    readOnlyScopes: ["gmail.readonly", "drive.readonly", "calendar.readonly"],
    envVars: ["GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET"],
    subApps: [
      {
        id: "gmail",
        name: "Gmail",
        description: "Search and retrieve context from your emails and threads.",
        iconKey: "gmail",
        toggleProviderId: "gmail",
      },
      {
        id: "google_calendar",
        name: "Google Calendar",
        description: "Retrieve schedules, meetings, and upcoming events.",
        iconKey: "google_calendar",
        toggleProviderId: "google_calendar",
      },
      {
        id: "google_drive",
        name: "Google Drive",
        description: "Search and read files, folders, and shared documents.",
        iconKey: "google_drive",
        toggleProviderId: "google_drive",
      },
      {
        id: "google_docs",
        name: "Google Docs",
        description: "Read specs, notes, and documents via Drive.",
        iconKey: "google_docs",
        toggleProviderId: "google_docs",
      },
      {
        id: "google_sheets",
        name: "Google Sheets",
        description: "Query tables, metrics, and records across spreadsheets via Drive.",
        iconKey: "google_sheets",
        toggleProviderId: "google_sheets",
      },
      {
        id: "google_slides",
        name: "Google Slides",
        description: "Read presentations and pitch decks via Drive.",
        iconKey: "google_slides",
        toggleProviderId: "google_slides",
      },
    ],
  },
  {
    id: "github",
    name: "GitHub",
    category: "Developer Tools",
    description: "Pull repositories, pull requests, issues, and architecture reviews into team memory.",
    iconKey: "github",
    mode: "live_oauth",
    authType: "oauth2",
    signInLabel: "OAuth 2.0 (Read-only) / PAT",
    capabilities: [
      "Search merged PRs, architecture decision records, and issue threads",
      "Cross-check new engineering changes against historical repo decisions",
      "Cite direct GitHub issue and PR links in Ask DejaVu",
    ],
    readOnlyScopes: ["repo (read-only)", "read:user"],
    envVars: ["GITHUB_OAUTH_CLIENT_ID", "GITHUB_OAUTH_CLIENT_SECRET"],
    inputLabel: "Personal Access Token",
    inputPlaceholder: "ghp_...",
  },
  {
    id: "slack",
    name: "Slack",
    category: "Communication",
    description: "Index public channels, pinned decisions, and incident war-room threads.",
    iconKey: "slack",
    mode: "configurable",
    authType: "oauth2",
    signInLabel: "Bot OAuth 2.0 (Read-only)",
    capabilities: [
      "Capture decisions and thread context from engineering and ops channels",
      "Detect repeated questions when teammates revisit settled topics",
    ],
    readOnlyScopes: ["channels:history", "channels:read", "users:read"],
    envVars: ["SLACK_CLIENT_ID", "SLACK_CLIENT_SECRET", "SLACK_BOT_TOKEN"],
    inputLabel: "Bot User OAuth Token",
    inputPlaceholder: "xoxb-...",
  },
  {
    id: "microsoft_teams",
    name: "Microsoft Teams",
    category: "Communication",
    description: "Connect Teams channels and meeting recaps via Microsoft Graph.",
    iconKey: "microsoft_teams",
    mode: "configurable",
    authType: "oauth2",
    signInLabel: "Microsoft Graph OAuth (Read-only)",
    capabilities: [
      "Retrieve channel announcements and meeting recap transcripts",
      "Surface decision changes across cross-functional Teams channels",
    ],
    readOnlyScopes: ["ChannelMessage.Read.All", "Team.ReadBasic.All"],
    envVars: ["TEAMS_CLIENT_ID", "TEAMS_CLIENT_SECRET", "TEAMS_TENANT_ID"],
    inputLabel: "Microsoft Graph Client ID or Token",
    inputPlaceholder: "00000000-0000-...",
  },
  {
    id: "notion",
    name: "Notion",
    category: "Productivity",
    description: "Sync team wikis, architecture docs, runbooks, and meeting databases.",
    iconKey: "notion",
    mode: "configurable",
    authType: "api_token",
    signInLabel: "OAuth 2.0 / Integration Token",
    capabilities: [
      "Search Notion pages, ADRs, and database properties in Ask DejaVu",
      "Cross-reference chat threads against formal Notion runbooks",
    ],
    readOnlyScopes: ["read_content", "read_comments"],
    envVars: ["NOTION_CLIENT_ID", "NOTION_CLIENT_SECRET", "NOTION_TOKEN"],
    inputLabel: "Internal Integration Token",
    inputPlaceholder: "ntn_...",
  },
  {
    id: "linear",
    name: "Linear",
    category: "Developer Tools",
    description: "Track issues, sprint cycles, blockers, and engineering trade-offs.",
    iconKey: "linear",
    mode: "configurable",
    authType: "oauth2",
    signInLabel: "OAuth 2.0 (Read-only)",
    capabilities: [
      "Retrieve issue discussions, project updates, and cycle blockers",
      "Link engineering scope changes back to architecture decisions",
    ],
    readOnlyScopes: ["read", "issues:read", "comments:read"],
    envVars: ["LINEAR_CLIENT_ID", "LINEAR_CLIENT_SECRET", "LINEAR_API_KEY"],
    inputLabel: "Linear API Key or OAuth Client ID",
    inputPlaceholder: "lin_api_...",
  },
  {
    id: "jira",
    name: "Jira",
    category: "Developer Tools",
    description: "Sync sprint tickets, incident root causes, and bug resolutions.",
    iconKey: "jira",
    mode: "configurable",
    authType: "oauth2",
    signInLabel: "Atlassian OAuth 2.0 (Read-only)",
    capabilities: [
      "Surface historical Jira bug resolutions for recurring incidents",
      "Answer sprint status questions directly from ticket comments",
    ],
    readOnlyScopes: ["read:jira-work", "read:jira-user"],
    envVars: ["JIRA_CLIENT_ID", "JIRA_CLIENT_SECRET", "JIRA_SITE_URL"],
    inputLabel: "Atlassian API Token or OAuth Token",
    inputPlaceholder: "ATATT3x...",
    extraFields: [
      { key: "domain", label: "Jira Site Domain", placeholder: "company.atlassian.net", required: true },
      { key: "email", label: "Account Email (for API Token)", placeholder: "you@company.com" },
    ],
  },
  {
    id: "figma",
    name: "Figma",
    category: "Design & Creative",
    description: "Follow design file updates, UX review comments, and sign-off threads.",
    iconKey: "figma",
    mode: "configurable",
    authType: "oauth2",
    signInLabel: "Figma OAuth 2.0 (Read-only)",
    capabilities: [
      "Read design review comments and UX sign-off decisions",
      "Connect visual spec revisions with product engineering tasks",
    ],
    readOnlyScopes: ["file_content:read", "file_metadata:read", "file_comments:read"],
    envVars: ["FIGMA_CLIENT_ID", "FIGMA_CLIENT_SECRET", "FIGMA_ACCESS_TOKEN"],
    inputLabel: "Figma Personal Access Token",
    inputPlaceholder: "figd_...",
  },
  {
    id: "canva",
    name: "Canva",
    category: "Design & Creative",
    description: "Search shared pitch decks, brand specs, and stakeholder feedback.",
    iconKey: "canva",
    mode: "configurable",
    authType: "oauth2",
    signInLabel: "Canva Connect OAuth (Read-only)",
    capabilities: [
      "Summarize shared Canva presentation notes and brand guidelines",
      "Track review comments left on campaign and launch decks",
    ],
    readOnlyScopes: ["design:meta:read", "comment:read"],
    envVars: ["CANVA_CLIENT_ID", "CANVA_CLIENT_SECRET"],
    inputLabel: "Canva OAuth Client ID",
    inputPlaceholder: "OC-...",
  },
  {
    id: "dropbox",
    name: "Dropbox",
    category: "Storage",
    description: "Access shared folders, PDFs, contracts, and archived documents.",
    iconKey: "dropbox",
    mode: "configurable",
    authType: "oauth2",
    signInLabel: "OAuth 2.0 (Read-only)",
    capabilities: [
      "Index PDFs, contracts, and reports stored in team Dropbox folders",
      "Answer policy questions directly from archived Dropbox files",
    ],
    readOnlyScopes: ["files.metadata.read", "files.content.read"],
    envVars: ["DROPBOX_APP_KEY", "DROPBOX_APP_SECRET"],
    inputLabel: "Dropbox App Key or Access Token",
    inputPlaceholder: "sl.B...",
  },
  {
    id: "supabase",
    name: "Supabase",
    category: "Developer Tools",
    description: "Inspect schema migrations, RLS policy updates, and project logs.",
    iconKey: "supabase",
    mode: "configurable",
    authType: "api_token",
    signInLabel: "Management API Key (Read-only)",
    capabilities: [
      "Track database schema evolution and migration rationales",
      "Surface production incident logs alongside code decisions",
    ],
    readOnlyScopes: ["projects:read", "logs:read"],
    envVars: ["SUPABASE_MANAGEMENT_TOKEN", "SUPABASE_PROJECT_REF"],
    inputLabel: "Supabase Anon / Service Role Key",
    inputPlaceholder: "eyJ...",
    extraFields: [
      { key: "base_url", label: "Supabase Project URL", placeholder: "https://your-project.supabase.co", required: true },
    ],
  },
  {
    id: "firebase",
    name: "Firebase",
    category: "Developer Tools",
    description: "Follow Crashlytics alerts, Remote Config updates, and release notes.",
    iconKey: "firebase",
    mode: "configurable",
    authType: "api_token",
    signInLabel: "Service Account (Read-only)",
    capabilities: [
      "Correlate mobile crash spikes with past hotfixes and releases",
      "Track Remote Config flag rollouts across environments",
    ],
    readOnlyScopes: ["firebase.readonly", "cloudplatform.read"],
    envVars: ["FIREBASE_SERVICE_ACCOUNT_JSON", "FIREBASE_PROJECT_ID"],
    inputLabel: "OAuth Bearer Token",
    inputPlaceholder: "ya29...",
    extraFields: [
      { key: "base_url", label: "Firebase Project ID or Firestore URL", placeholder: "my-firebase-project", required: true },
    ],
  },
  {
    id: "zoho_crm",
    name: "Zoho CRM",
    category: "CRM & Support",
    description: "Connect customer accounts, deal notes, and renewal commitments.",
    iconKey: "zoho_crm",
    mode: "configurable",
    authType: "oauth2",
    signInLabel: "Zoho OAuth 2.0 (Read-only)",
    capabilities: [
      "Answer questions about enterprise client commitments and SLAs",
      "Link sales deal notes with engineering delivery timelines",
    ],
    readOnlyScopes: ["ZohoCRM.modules.READ", "ZohoCRM.users.READ"],
    envVars: ["ZOHO_CLIENT_ID", "ZOHO_CLIENT_SECRET"],
    inputLabel: "Zoho OAuth Access Token",
    inputPlaceholder: "1000.XXXX...",
    extraFields: [
      { key: "domain", label: "Zoho API Domain (optional)", placeholder: "https://www.zohoapis.com" },
    ],
  },
  {
    id: "zoho_desk",
    name: "Zoho Desk",
    category: "CRM & Support",
    description: "Retrieve customer support tickets, escalations, and resolutions.",
    iconKey: "zoho_desk",
    mode: "configurable",
    authType: "oauth2",
    signInLabel: "Zoho OAuth 2.0 (Read-only)",
    capabilities: [
      "Find past support resolutions for recurring customer issues",
      "Connect support escalations with engineering root causes",
    ],
    readOnlyScopes: ["Desk.tickets.READ", "Desk.search.READ"],
    envVars: ["ZOHO_DESK_CLIENT_ID", "ZOHO_DESK_CLIENT_SECRET"],
    inputLabel: "Zoho Desk OAuth Token",
    inputPlaceholder: "1000.XXXX...",
    extraFields: [
      { key: "domain", label: "Zoho Desk Domain (optional)", placeholder: "https://desk.zoho.com" },
      { key: "extra", label: "Organization ID (optional)", placeholder: "123456789" },
    ],
  },
];
