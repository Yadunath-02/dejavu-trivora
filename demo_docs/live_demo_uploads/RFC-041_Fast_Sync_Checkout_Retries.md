# RFC-041: Fast 5-Second Synchronous Checkout Retries for Low-Latency Mobile Payments

**Company:** VeloPay Technologies  
**Project:** Payments  
**Author / Owner:** Rohan Verma (Software Engineer II, Checkout)  
**Date:** 2026-10-14  
**Status:** Draft Proposal  

## Problem Statement
Mobile SDK telemetry from Q3 indicates that 14% of first-time UPI and debit-card buyers abandon the payment sheet when a transaction takes longer than 4 seconds to return a final confirmation. Currently, asynchronous retry handoffs force the mobile client into a polling state that feels sluggish on 4G connections.

## Proposed Architecture
To shave approximately **400ms to 3.5 seconds** off happy-path recovery latency and eliminate async queue orchestration complexity in the hot checkout path, RFC-041 proposes switching `/v1/checkout/charge` back to **direct synchronous fixed-interval retries**:
1. Remove the async queue enqueue step for initial gateway timeouts (`HTTP 502/504` or read timeout > 3s).
2. Execute **up to 2 synchronous retries with a fixed 5-second blocking delay** directly inside the Checkout API request worker (`time.sleep(5)`).
3. Reuse the incoming `order_ref` payload header directly across both retry attempts without waiting on a PostgreSQL idempotency-key write before dispatch.
4. Keep the HTTP connection open up to 18 seconds so the mobile app receives a single synchronous `200 OK` response whenever the gateway recovers on attempt 2.

## Expected Impact
Rohan Verma estimates this change will simplify the Checkout API codebase by removing ~350 lines of queue publisher boilerplate and improve perceived mobile checkout speed by ~400ms on transient network hiccups. Implementation is targeted for Sprint 42 pending Architecture Review.
