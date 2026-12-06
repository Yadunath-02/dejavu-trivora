# DejaVu Engineering Architecture Sync — Checkout Resilience & Data Consistency

- **Date:** 2026-06-18
- **Project:** Core Platform & Billing
- **Attendees:** Ananya Rao, Rohan Kulkarni, Priya Nair, Kiran Menon

## 1. Past Solution: Checkout Timeout & PgBouncer Exhaustion Fix (Project Beta)
- **Incident #104 Summary:** Under May burst traffic, checkout requests timed out at 30 seconds because idle database transactions saturated Postgres connections and synchronous PDF receipt generation blocked checkout threads.
- **Solution Implemented (2026-05-22, Rohan Kulkarni & Ananya Rao):**
  1. Switched PgBouncer from session pooling to **transaction pooling** with a strict **4000ms `statement_timeout`** on checkout queries.
  2. Replaced RFC-014 fixed 10-second retries with **capped exponential backoff with full random jitter (2s base delay, 16s cap, max 3 attempts)** and a 30-second circuit breaker after 5 consecutive upstream 504 errors.
  3. Offloaded receipt PDF generation to asynchronous workers, cutting checkout P99 latency from **4.2s down to 280ms**.

## 2. Architecture Decision: ADR-042 — Strong Consistency for Account Balances
- **Decision (2026-06-18, Ananya Rao):** All account balance checks, seat quotas, and plan entitlements must read directly from primary Postgres with read-after-write consistency. Time-based TTL caches (such as multi-minute Redis caches) are explicitly disallowed for mutable billing state.
- **Rationale:** Stale cached entitlements allow cancelled or downgraded tenants to continue triggering billable webhooks.

## 3. Billing & Tax Rounding Specification v2
- **Policy (2026-06-18, Ananya Rao):** All multi-seat invoice taxes must round half-up per SKU line item before summing the invoice total. Any change to rounding granularity requires an updated specification in Docs before deployment.
