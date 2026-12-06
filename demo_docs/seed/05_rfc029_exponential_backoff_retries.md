# RFC-029: Asynchronous Payment Retries with Exponential Backoff & Idempotency Keys

**Company:** VeloPay Technologies  
**Project:** Payments  
**Author / Owner:** Priya Nair (Engineering Manager, Payments)  
**Date:** 2026-04-02  
**Supersedes:** RFC-014 (Fixed-Interval Synchronous Payment Retries)  
**Status:** Approved & Enforced  

## Motivation
Following the SEV-1 outage in **INC-204**, VeloPay conducted a full review of checkout reliability. RFC-014's synchronous 10-second fixed retries caused worker starvation, synchronized thundering-herd retry waves, and duplicate customer charges. To protect both checkout latency and upstream payment partners, RFC-014 is formally deprecated.

## Decision (Supersedes RFC-014)
This RFC **explicitly supersedes and replaces RFC-014**. Effective immediately:
1. **Ban on Synchronous Retries:** Synchronous fixed-interval payment retries are strictly prohibited in all Checkout and Payment Orchestrator HTTP request handlers. Requests must fail fast after a 5-second upstream timeout and hand off recovery cleanly.
2. **Async Queue with Exponential Backoff + Full Jitter:** Transient gateway failures are enqueued into the `payments.retry.dlq` async worker queue using **exponential backoff with full jitter**:
   - Base delay: `2 seconds`
   - Exponential multiplier: `2^attempt`
   - Maximum delay cap: `60 seconds`
   - Random jitter: `uniform(0, min(60, 2 * 2^attempt))`
   - Maximum async attempts: `5`
3. **Mandatory UUIDv4 Idempotency Keys:** Every payment intent must generate an immutable **UUIDv4 `Idempotency-Key`** stored in PostgreSQL prior to the first external gateway call and reused identically across all async retry attempts to guarantee zero duplicate charges.

## Verification & Rollout
Load testing at 1,200 req/sec under simulated 20-second acquirer brownouts showed Checkout API worker CPU stayed below 35%, zero Kubernetes pod restarts occurred, and 99.1% of transient failures recovered cleanly without duplicate debits.
