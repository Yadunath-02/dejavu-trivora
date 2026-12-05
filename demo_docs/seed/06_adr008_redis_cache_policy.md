# ADR-008: Redis Caching Boundaries, TTL Limits, and PII Prohibition

**Company:** VeloPay Technologies  
**Project:** Infra  
**Author / Owner:** Vikram Iyer (Principal Infra Engineer)  
**Date:** 2026-05-05  
**Status:** Accepted  

## Context
As VeloPay scales past 450,000 daily transactions, engineering teams increasingly look to our managed Redis 7 cluster (`velopay-redis-prod`, 16 GB RAM) to accelerate checkout state, merchant feature flags, and session revocation checks. Without formal boundaries, two teams recently cached unbounded JSON blobs without expiration, pushing Redis memory usage to 91% and risking eviction of critical rate-limit counters.

## Architectural Decision
Vikram Iyer and the Platform Architecture group established three mandatory Redis governance rules across all VeloPay services:
1. **Strict 15-Minute Max TTL on Checkout State:** Every ephemeral checkout, cart, or payment-intent cache key (`checkout:*`) must specify an explicit TTL no greater than **900 seconds (15 minutes)**. Keys without TTLs are rejected in CI lint checks.
2. **Eviction Policy (`allkeys-lru`):** Production Redis clusters run `maxmemory-policy allkeys-lru` so stale cache entries evict gracefully rather than throwing `OOM command not allowed` write errors during traffic spikes. Mission-critical durable state must remain in PostgreSQL, never Redis alone.
3. **Zero PII or Card Token Caching:** Caching raw Personally Identifiable Information (PANs, CVVs, Aadhaar/PAN numbers, full customer addresses, or unhashed payment card tokens) in Redis is **strictly prohibited** for PCI-DSS and DPDP compliance. Only opaque UUID references and hashed lookups are permitted.

## Consequences
Teams must treat Redis strictly as a bounded, disposable acceleration layer. Monthly Redis keyspace audits run automatically via `SCAN` sampling; any un-expired checkout key or PII pattern triggers a P2 compliance alert to the owning service team.
