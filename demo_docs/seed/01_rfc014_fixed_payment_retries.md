# RFC-014: Fixed-Interval Synchronous Payment Retries

**Company:** VeloPay Technologies  
**Project:** Payments  
**Author / Owner:** Arjun Mehta (Staff Payments Engineer)  
**Date:** 2026-01-12  
**Status:** Proposed / Accepted  

## Context
Over the past quarter, VeloPay Technologies observed a 2.8% soft-failure rate on upstream card-acquirer gateway calls during peak evening checkout hours in India (19:00–22:00 IST). Approximately 64% of these transient errors were HTTP 504 gateway timeouts or brief TCP reset errors lasting under 15 seconds. Because our checkout API currently fails immediately on the first timeout, merchants experience unnecessary cart abandonment even when the downstream acquirer recovers seconds later.

## Decision
To recover transient gateway timeouts without introducing new queue infrastructure in Q1, the Checkout Orchestrator will perform **fixed-interval synchronous payment retries**:
1. Whenever an upstream payment processor returns an HTTP 502, 503, 504, or socket timeout after 4 seconds, the API worker thread holds the checkout request open.
2. The worker executes **up to 3 synchronous retries separated by a fixed 10-second sleep** (`retry_delay_seconds = 10`, `max_retries = 3`).
3. Requests pass the existing `order_ref` header; dedicated per-attempt idempotency keys are deferred to Q2.
4. Only after the third retry fails (at ~42 seconds total elapsed time) will the API return `502 Payment Gateway Unavailable` to the client.

## Rationale & Trade-offs
Arjun Mehta benchmarked this approach on staging and measured a 1.9% lift in simulated checkout completion with zero additional Redis or Kafka dependencies. Holding Gunicorn/FastAPI workers open for up to 42 seconds increases active connection concurrency during upstream slowdowns, so we raised the checkout load-balancer idle timeout from 30s to 60s. We expect average checkout latency to remain under 1.2 seconds on happy paths while recovering transient gateway blips automatically.

## Rollout Plan
- Deploy behind feature flag `payments_sync_retry_v1` to 100% of domestic UPI and card traffic on 2026-01-16.
- Monitor worker thread saturation and acquirer P99 latency in Grafana for 14 days.
