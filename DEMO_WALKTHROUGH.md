# DejaVu — Reproducible Judge & Evaluator Walkthrough

This walkthrough lets any evaluator clone the repository, run **DejaVu** locally with **zero personal Gmail or GitHub OAuth credentials**, load a deterministic multi-source dataset from `web/sample-data/`, and verify every core capability end-to-end.

---

## Included Sample Dataset (`web/sample-data/`)

| File | Source Type | Embedded Scenarios |
|---|---|---|
| `web/sample-data/team_whatsapp_export.txt` | WhatsApp Export | **Clear Decisions** (PgBouncer pooling, deterministic email rules), **Direct Contradiction** (`PR #412` 15m Redis cache vs. `ADR-042`), **Repeated Discussion / Echo** (Arun repeating sender-domain question on Dec 02 & Dec 05), **Tribal Knowledge Risk** (manual `flush_billing_locks --dry-run` rollback & subtotal rounding hotfix shared only in WhatsApp) |
| `web/sample-data/architecture_meeting_notes.md` | Engineering Sync Transcript | **Past Solution** (`Incident #104` Checkout Timeout fix cutting P99 from `4.2s` to `280ms`), **Clear Decision** (`ADR-042` strong Postgres consistency), **Billing Spec v2** |
| `web/sample-data/vendor_decision_update.txt` | Email / Vendor Memo | **Forgotten Decision** (`99.95%` uptime SLA, `15%` credit cap, `250 req/s` webhook burst cap agreed by Priya Nair on Apr 10, 2026) |

---

## Step 1 — Quick Launch

1. From the root of `dejavu-unified/`, run:
   ```bat
   run_dejavu.bat
   ```
   *(Or start both servers manually: `.\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000` and `cd web && npm run dev`.)*
2. Open **`http://localhost:3000`** in your browser, sign in or create an account, and create/open a team workspace.

---

## Step 2 — Load Sample Dataset (Zero OAuth Needed)

You do **not** need to connect Gmail, Google Drive, or GitHub OAuth to test DejaVu:

1. Click **Ingest** in the left sidebar.
2. Select the **WhatsApp chat** tab and upload `web/sample-data/team_whatsapp_export.txt`.
3. Switch to the **File** tab and upload `web/sample-data/architecture_meeting_notes.md` and `web/sample-data/vendor_decision_update.txt`.

---

## Step 3 — Explore Memory Map & Visual Replay

1. Open **Memory Map** in the left sidebar.
2. Observe the topic clusters, message counts, green **Decisions** badges, rose **Conflict** indicators, and outer keyword pills auto-fitted cleanly inside the dot-grid canvas.
3. Use the bottom floating **Replay** dock:
   - Click **`Replay`** (cycle speeds **`1x` / `2x` / `4x`**) or drag the histogram timeline scrubber to watch topics, message pulses, and decisions accumulate chronologically from April through December.
   - Hover or click the **emerald** (Decisions) and **rose** (Conflicts) milestone pins directly on the track to jump to that point in time and inspect the on-canvas event preview card.

---

## Step 4 — Test Conversational Grounded RAG (`Ask DejaVu`)

Open **Ask DejaVu** in the left sidebar and submit the 3 prompts below in order in the same chat thread:

### 1. Factual / History Query
```text
How did the team fix the checkout timeout in Project Beta, and what happened with ADR-042?
```
**Expected outcome:**
- Returns a structured, scannable reply with inline citations `[1]`, `[2]` referencing `architecture_meeting_notes.md` and `team_whatsapp_export.txt`.
- Explains the `Incident #104` solution (PgBouncer **transaction pooling**, `4000ms` `statement_timeout`, capped exponential backoff `2s` base / `16s` cap with jitter, cutting checkout P99 from `4.2s` to `280ms`), and notes how `PR #412`'s 15-minute Redis TTL cache conflicts with `ADR-042`'s strong consistency requirement.

### 2. Multi-Turn Follow-Up Query
```text
Who proposed that Redis cache and what other SLA limit did Priya warn about?
```
**Expected outcome:**
- Uses conversation history cleanly to resolve `"that Redis cache"` without hallucinating.
- Identifies **Kiran Menon** (`PR #412`, Dec 05, 2026) and **Priya Nair**'s warning that raising billing-worker concurrency to `400` exceeds the **`250 req/s`** webhook burst cap from `vendor_decision_update.txt` (Apr 10, 2026).

### 3. Out-of-Scope Query (Zero-Guessing Grounding Check)
```text
What is the Q4 2027 marketing budget?
```
**Expected outcome:**
- Demonstrates **`temperature=0.0`** zero-guessing grounding by cleanly refusing / stating that no matching information exists in the connected workspace rather than inventing budget figures.

---

## Step 5 — Verify Decisions, Alerts, & Knowledge Hub

1. **Decisions & Alerts:**
   - Open **Decisions** to inspect extracted policy and architecture decisions (PgBouncer pooling, deterministic email tagging rules, `ADR-042`, Gateway SLA cap).
   - Open **Alerts** to verify flagged semantic repeats (Arun Verma asking the sender-domain classification question on Dec 02 and again on Dec 05) and cross-source contradictions (`PR #412` vs. `ADR-042`), side-by-side *Earlier* vs. *Newer* conflict evidence, and one-click conflict resolution.
2. **Knowledge Hub:**
   - Open **Knowledge Hub** to browse workspace summary metrics (`Documents`, `Memory Cards`, `Active Conflicts`) and filter extracted records by **Type** (`Decisions`, `Problems`, `Solutions`, `Action Items`), **Person**, **Project**, and **Source**.
