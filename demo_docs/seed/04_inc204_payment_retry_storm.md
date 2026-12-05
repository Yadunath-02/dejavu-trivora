# INC-204 Postmortem: Payment Retry Storm & Duplicate Customer Charges

**Company:** VeloPay Technologies  
**Project:** Payments  
**Incident Owners:** Priya Nair (Engineering Manager, Payments), Karthik Rao (Senior Core API Engineer)  
**Date:** 2026-03-08  
**Severity:** SEV-1 (52 minutes checkout outage + ₹18.4 Lakhs in duplicate debits)  

## Incident Timeline & Impact
During the VeloPay Spring Flash Sale on 2026-03-08 at 20:05 IST, an upstream card acquirer experienced a 14-second latency spike. Checkout traffic was running at 480 requests/second. Within 90 seconds of the latency spike, every Checkout API worker pod locked up, checkout error rates hit 87%, and 312 customers were charged twice for single orders before circuit breakers tripped.

## Root Cause Analysis
The catastrophic amplification was traced directly to **RFC-014 (`payments_sync_retry_v1`)**, which enforced **3 synchronous retries at fixed 10-second intervals**:
1. **Worker Thread Exhaustion:** Holding API workers in `time.sleep(10)` between synchronous retries caused concurrent open requests to spike 18x, exhausting all FastAPI/Uvicorn worker capacity and starving health checks (triggering Kubernetes crash-loop restarts).
2. **Thundering Herd Synchronization:** Because every failed request slept for an identical fixed 10 seconds with zero jitter, thousands of retried requests slammed the recovering acquirer in synchronized 10-second waves, keeping the gateway overloaded for 52 minutes.
3. **Duplicate Charges:** Because RFC-014 reused `order_ref` without strict per-intent UUIDv4 idempotency keys at the acquirer boundary, timed-out first attempts that actually succeeded downstream were retried synchronously and billed a second time.

## Immediate Mitigation & Lessons Learned
Priya Nair and Karthik Rao disabled `payments_sync_retry_v1` at 20:42 IST and ran reconciliation scripts to refund all 312 duplicate transactions within 4 hours. Key lesson: **synchronous fixed-interval payment retries must never be used in customer-facing checkout paths**; retries require asynchronous queues, exponential backoff with jitter, and immutable idempotency keys.
