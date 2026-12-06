# Disclosures

## Reference project

Parts of Project Echo's look and some product patterns were inspired by another TRIVORA 2026 entry, the public repository
[`Yadunath-02/dejavu-trivora`](https://github.com/Yadunath-02/dejavu-trivora), as of commit `f8473dc`.

That repository has no license file, so **no code, styles, text or assets were copied**. Everything here was written from scratch
for our own stack (Next.js + Supabase + rule-based logic). What we took inspiration from:

| Idea | How it appears in Echo |
|---|---|
| Light zinc theme with a white left sidebar and a stats card | `globals.css` tokens, `TeamApp.tsx` sidebar |
| "Connected apps" page grouped by suite, with a toggle per app, a connect dialog, masked key and a Sync now button | `components/Connectors.tsx` |
| One normalised source record for every provider | `lib/providers/types.ts` (`SourceRecord`) |
| Rule-based check of an API key's prefix before saving | `lib/providers/registry.ts`, `api/connectors/connect` |
| Coloured source badges per platform | `components/SourceBadge.tsx` |
| File drop or pasted text tagged with a project and source type, plus a document explorer | `components/Sources.tsx` (Ingest), `api/ingest/text`, `lib/chunk.ts` |
| Cited answers that say when nothing was found | `api/chat` |

## Our own work

Login and organisations, teams, the WhatsApp parser, keyword topics and the Memory Map, the timeline slider, role view,
decision log, conflict flags, Echo Alerts, Team Chat, History with revert, README/PNG export, key encryption, and the
GitHub/Slack/Gmail sync code were designed and built for this project.

## AI assistance

The code was written with help from Claude (Anthropic). Gemini is used at runtime only to word summaries and answers.
