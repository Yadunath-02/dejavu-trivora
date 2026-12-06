# Slack Thread Export (#payments-eng): Checkout Synchronous Retry Debate

**Company:** VeloPay Technologies  
**Project:** Payments  
**Participants:** Rohan Verma (Software Engineer II, Checkout), Priya Nair (Engineering Manager, Payments)  
**Date:** 2026-08-18  

---

**Rohan Verma (11:14 IST):**  
Hey team — looking at checkout conversion metrics for tier-2 mobile merchants. When an upstream bank gateway drops a TCP packet, RFC-029's async queue adds 4–8 seconds before our frontend polls the updated status, and users sometimes tap Back early. What if we **re-enable fast 3-second synchronous retries** directly inside the Checkout API handler (say 2 quick retries with a 3s sleep) just for card/UPI timeouts? It'll cut perceived latency for transient blips without waiting on the async worker.

**Priya Nair (11:19 IST):**  
Hard no on synchronous retries in the request thread, Rohan. Please read **INC-204** and **RFC-029** before touching checkout retry logic! Back in March, RFC-014 did fixed synchronous retries in the API worker, and a 14-second acquirer brownout snowballed into a 52-minute SEV-1 outage plus ₹18.4L in duplicate charges. Even a 3-second synchronous sleep holds FastAPI worker threads hostage at 500 req/s and creates synchronized retry spikes.

**Rohan Verma (11:24 IST):**  
Got it — didn't realize INC-204 was triggered by synchronous worker sleeps. What about improving perceived latency on the frontend instead?

**Priya Nair (11:28 IST):**  
Exactly: keep the backend strictly aligned with **RFC-029** (fail fast at 5s -> enqueue to async exponential backoff + full jitter with UUIDv4 `Idempotency-Key`), and stream live payment status updates to the client via SSE/WebSocket so the UX feels instant without risking worker exhaustion. Any PR adding `time.sleep` or synchronous retry loops in Checkout will be blocked in review.
