# Project Echo

**Echo remembers what your team forgot.** An organisational memory app for TRIVORA 2026: teams pour in their WhatsApp chats and emails, Echo groups them into topics with rules, draws a topic map, and answers questions with the exact source messages and timestamps.

> Rules first, AI only for language. Parsing, tagging, topics, decisions, conflicts, alerts and search are all rule-based. Gemini only writes summaries and phrases answers, and the app still works without a key.

## Features

| Area | What it does |
|---|---|
| Login | Supabase email and password sign-up and sign-in |
| Teams | Create a team (6-letter join code) or join one. Everyone in a team shares one memory space, with live updates |
| Connected apps | Each member pastes their own key into a box on each app card. **All eight apps sync for real**: Gmail, Google Drive, Google Meet transcripts, Google Calendar (Google access token), GitHub (token optional for public repos), Slack (bot token), Microsoft Teams (Graph token) and Notion (integration secret). Keys are checked by prefix, encrypted on the server (AES-256-GCM) and shown masked. Every provider is normalised to one source record (id, provider, title, content, author, url, timestamp) |
| Ingest | Drag and drop a WhatsApp export or a `.txt`/`.md` document, or paste text, tagged with a project and source type. Documents are split into chunks. A document explorer lets you search sources and read what was imported |
| WhatsApp | Upload an "Export chat" `.txt`. Android and iPhone formats, multi-line messages, system lines and media skipped |
| Memory Map | Radial topic tree: team, then topics (size = messages), then top keywords. Click a topic or keyword to see its summary and source messages with sender, role and timestamp |
| Timeline slider | Drag or press Replay to watch the map grow over time |
| Role view | Filter the map by Client, Dev or Other |
| Ask Echo | Chat: `summary of deployment`, `find supabase from:Kiran`, `"redirect uri" source:whatsapp after:2026-12-03`, or plain questions |
| Explain why | Every answer can show the exact messages it used, the matched keywords and the rule that picked them |
| Decision log | Rules catch "decided", "final", "agreed", "let's go with", "we will use"… Pin anything else by hand |
| Conflict flags | If decisions in a topic pick different values for the same thing (e.g. Supabase vs Firebase), the node turns red |
| Echo Alerts | When new content repeats an older discussion, a pop-up says when and by whom it was already discussed |
| History | Every import, edit and delete is a commit (who, when). Revert works like `git revert` and can itself be reverted |
| Export | Download the team summary as a `README.md` and the topic map as a PNG |

## Stack

Next.js 16 (App Router, TypeScript, Tailwind 4) · Supabase (Auth, Postgres, Row Level Security, Realtime) · Gemini REST API.

```
src/
  app/                 pages (login, teams, t/[id]) and API routes
    api/ingest/whatsapp  parse + import a chat export
    api/ingest/gmail     import emails with a Gmail access token
    api/topics/*         re-tag topics, summarise a topic
    api/chat             Ask Echo
  components/          Memory Map, Ask Echo, Ingest (Sources.tsx), Connected apps, Decisions, Alerts, History
  lib/
    whatsapp.ts        chat export parser (rules)
    topics.ts          topic keyword rules, keyword discovery, fallback summaries
    rules.ts           decision detector, conflict finder, repeat (alert) finder
    query.ts           chat intent + filter parser, keyword ranking
    senderTags.ts      Client / Dev / Other rules
    gemini.ts          the only AI call
    export.ts          README and PNG export
supabase/schema.sql    tables, RLS, audit log, revert function
sample-data/           demo WhatsApp export
```

## Setup

1. **Install**: Node 20 or newer, then `npm install`.
2. **Supabase**: create a project at supabase.com. In **SQL Editor**, paste all of `supabase/schema.sql` and run it.
   - Already ran an older `schema.sql`? Run `supabase/migrations/002_connected_apps.sql` instead (keeps your data).
   - For quick testing, turn off **Authentication > Sign In / Providers > Email > Confirm email**, or sign-ups need an email click first.
3. **Env**: copy `.env.example` to `.env.local` and fill in `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (Project Settings > API) `GEMINI_API_KEY` (https://aistudio.google.com/apikey) and `CONNECTOR_SECRET` (any random string of 32+ characters, e.g. `openssl rand -base64 32`; it encrypts connector keys, so keep it the same across deploys). `.env.local` is git-ignored, so never commit it.
4. **Run**: `npm run dev` and open http://localhost:3000.
5. **Try it**: sign up, create a team, go to **Ingest** and upload `sample-data/WhatsApp Chat with Echo Squad.txt` (or your group's export), then open **Memory Map**.

### Gmail (optional)

Quick demo: open https://developers.google.com/oauthplayground, choose scope `https://www.googleapis.com/auth/gmail.readonly`, authorise, exchange for tokens, and paste the access token into **Connected apps > Gmail**. It lasts about 1 hour.

Proper button ("Connect with Google"):
1. Google Cloud Console: create an OAuth client (Web), enable the Gmail API, add your teammates as **test users** on the consent screen, and add the redirect URI `https://YOUR-PROJECT.supabase.co/auth/v1/callback`.
2. Supabase: **Authentication > Providers > Google**, paste the client ID and secret. Turn on **Manual linking** (Authentication > Sign In / Providers) so a Google account can be linked to an email login.
3. Add your site URL (and Vercel URL) under **Authentication > URL Configuration > Redirect URLs**.

### Google Drive, Meet and Calendar (optional)

In https://developers.google.com/oauthplayground pick the scopes `drive.readonly` (Drive and Meet transcripts) and `calendar.readonly`, authorise, exchange for tokens and paste the access token into each card. Meet transcripts are the Docs Meet saves to the organiser's Drive.

### Microsoft Teams and Notion (optional)

- Teams: open Graph Explorer, sign in, consent to `ChannelMessage.Read.All`, copy the access token. Team and channel IDs are optional.
- Notion: create an internal integration at notion.so/my-integrations, copy the secret, and add the integration to each page under ••• › Connections.

### GitHub and Slack (optional)

- GitHub: create a fine-grained personal access token with read access to one repo, toggle GitHub on, paste the token and `owner/repo`, then **Sync now**. Issues, pull requests and their comments are imported.
- Slack: create a Slack app with `channels:history` and `users:read`, install it, invite the bot to the channels, then paste the `xoxb-` token and channel IDs.

### Deploy

Push to GitHub and import it on Vercel. Add the same env variables in Vercel, and add the Vercel URL to Supabase redirect URLs.

## How the rules work

- **Topics**: each topic is a list of keywords (editable in the app). A message joins every topic whose keywords it contains (whole words, simple plurals). On the first import Echo seeds 14 starter topics plus up to 3 frequent words that no topic covers.
- **Decisions**: regex rules in `lib/rules.ts`.
- **Conflicts**: per topic, decision messages that pick different values from the same slot (Database, Hosting, Frontend, Backend, AI model, Login method, Deadline date).
- **Alerts**: a new message that shares at least 3 meaningful words (Jaccard 0.3 or more) with a message at least 12 hours older.
- **Search**: keyword hits (phrases count double), then newest first. Filters: `from:` `tag:` `source:` `after:` `before:`.

## Notes and known limits

- Connector keys are encrypted with `CONNECTOR_SECRET` before they reach the database and rows are protected by RLS, so only the owner can read them. Google tokens expire after about an hour, so reconnect Gmail before a demo.
- WhatsApp exports have no time zone. IST is assumed and can be changed with `CHAT_TZ_OFFSET`.
- Built for demo scale (a few thousand messages): topics are recomputed in one pass after each import.
- The look and some patterns were inspired by the public `Yadunath-02/dejavu-trivora` repo. No code was copied; see `DISCLOSURES.md`.
