"""Idempotent seeder script for VeloPay Technologies demo documents (demo_docs/seed/).

Usage:
    .venv\\Scripts\\python.exe scripts/seed_demo.py
"""

import os
from pathlib import Path
import sys
import time

from dotenv import load_dotenv
import httpx

ROOT_DIR = Path(__file__).resolve().parent.parent
SEED_DIR = ROOT_DIR / "demo_docs" / "seed"
load_dotenv(dotenv_path=ROOT_DIR / ".env", override=False)

BACKEND_URL = os.getenv("BACKEND_URL", "http://127.0.0.1:8000").strip().rstrip("/")
TIMEOUT_SECONDS = 90.0
PAUSE_SECONDS = 2.0

# Exact metadata matching the 12 chronological VeloPay Technologies seed docs
SEED_MANIFEST = [
    ("01_rfc014_fixed_payment_retries.md", "RFC-014: Fixed-Interval Synchronous Payment Retries", "Payments", "rfc"),
    ("02_rfc011_stateless_24h_jwt.md", "RFC-011: Stateless 24-Hour JWT Authentication in Browser LocalStorage", "Auth", "rfc"),
    ("03_inc189_pgbouncer_pool_timeouts.md", "INC-189 Postmortem: Primary Database & PgBouncer Connection Pool Exhaustion", "Infra", "postmortem"),
    ("04_inc204_payment_retry_storm.md", "INC-204 Postmortem: Payment Retry Storm & Duplicate Customer Charges", "Payments", "postmortem"),
    ("05_rfc029_exponential_backoff_retries.md", "RFC-029: Asynchronous Payment Retries with Exponential Backoff & Idempotency Keys", "Payments", "rfc"),
    ("06_adr008_redis_cache_policy.md", "ADR-008: Redis Caching Boundaries, TTL Limits, and PII Prohibition", "Infra", "architecture"),
    ("07_inc217_jwt_token_replay_review.md", "INC-217 Security Postmortem: Stateless 24-Hour JWT Replay & LocalStorage XSS Exposure", "Auth", "postmortem"),
    ("08_rfc034_short_lived_jwt_httponly.md", "RFC-034: Short-Lived In-Memory JWTs with Rotating HttpOnly Refresh Cookies", "Auth", "rfc"),
    ("09_notes_zero_downtime_migrations.md", "Engineering Meeting Notes: Zero-Downtime Database Migrations Policy", "Infra", "meeting_notes"),
    ("10_policy_api_rate_limits_webhooks.md", "Core API Policy: Merchant Rate Limits & Webhook Signature Security", "Core API", "policy"),
    ("11_slack_checkout_sync_retry_debate.md", "Slack Thread (#payments-eng): Checkout Synchronous Retry Debate", "Payments", "slack_thread"),
    ("12_notes_webhook_dlq_sla.md", "Core API Meeting Notes: Merchant Webhook Delivery SLA & DLQ Replay Runbook", "Core API", "meeting_notes"),
]


def main() -> int:
    with httpx.Client(timeout=TIMEOUT_SECONDS) as client:
        # 1. Verify FastAPI backend is reachable
        try:
            health = client.get(f"{BACKEND_URL}/health", timeout=5.0)
            health.raise_for_status()
        except Exception as exc:
            print(f"[ERROR] FastAPI backend is not reachable at {BACKEND_URL}: {exc}")
            print("Please start the local stack via run_local.bat (or uvicorn backend.main:app --port 8000) first.")
            return 1

        # 2. Fetch already-ingested document titles for idempotency
        docs_resp = client.get(f"{BACKEND_URL}/documents")
        if not docs_resp.is_success:
            print(f"[ERROR] Failed to query {BACKEND_URL}/documents ({docs_resp.status_code}): {docs_resp.text}")
            print("Make sure schema.sql has been executed in your Supabase SQL Editor.")
            return 1

        existing_titles = {str(doc.get("title", "")).strip() for doc in (docs_resp.json() or [])}
        total = len(SEED_MANIFEST)
        print(f"Found {len(existing_titles)} existing document(s) in workspace. Processing {total} seed docs...\n")

        for idx, (filename, title, project, source_type) in enumerate(SEED_MANIFEST, start=1):
            file_path = SEED_DIR / filename
            if not file_path.exists():
                print(f"[{idx}/{total}] MISSING {filename} — skipped")
                continue

            if title in existing_titles:
                print(f"[{idx}/{total}] Skipped (already ingested): {title}")
                continue

            text = file_path.read_text(encoding="utf-8")
            resp = client.post(
                f"{BACKEND_URL}/ingest/text",
                json={
                    "title": title,
                    "project": project,
                    "source_type": source_type,
                    "text": text,
                },
            )
            if not resp.is_success:
                print(f"[{idx}/{total}] FAILED {filename} ({resp.status_code}): {resp.text}")
                return 1

            data = resp.json()
            chunks = data.get("chunks_created", 0)
            cards = data.get("cards_created", 0)
            collisions = len(data.get("collisions") or [])
            print(f"[{idx}/{total}] Ingested {filename} -> {chunks} chunks, {cards} cards, {collisions} collisions")

            if idx < total:
                time.sleep(PAUSE_SECONDS)

        # 3. Print final /stats summary
        stats_resp = client.get(f"{BACKEND_URL}/stats")
        stats_resp.raise_for_status()
        stats = stats_resp.json()
        print("\n=== Final Workspace Stats ===")
        print(f"  documents    : {stats.get('documents', 0)}")
        print(f"  chunks       : {stats.get('chunks', 0)}")
        print(f"  memory_cards : {stats.get('memory_cards', 0)}")
        print(f"  conflicts    : {stats.get('conflicts', 0)}")
        return 0


if __name__ == "__main__":
    sys.exit(main())
