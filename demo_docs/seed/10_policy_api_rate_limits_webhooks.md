# Core API Policy: Merchant Rate Limits & Webhook Signature Security

**Company:** VeloPay Technologies  
**Project:** Core API  
**Policy Owner:** Karthik Rao (Senior Core API Engineer)  
**Date:** 2026-07-11  
**Status:** Enforced in Production  

## Purpose
As VeloPay onboards high-volume enterprise merchants and aggregator platforms, noisy-neighbor traffic bursts and forged webhook callbacks pose operational and financial risks. This policy establishes baseline API protection standards owned by Karthik Rao and the Core API team.

## Mandatory Controls
1. **Per-Merchant Sliding-Window Rate Limit (120 req/min):**
   - Every authenticated merchant tenant (`merchant_id`) is enforced at **120 requests per minute** using a Redis-backed sliding-window counter across all public write endpoints (`/v1/payments`, `/v1/refunds`, `/v1/payouts`).
   - Requests exceeding 120 req/min receive HTTP `429 Too Many Requests` with `Retry-After` and `X-RateLimit-Remaining` headers. Enterprise tiers requiring higher quotas must obtain written approval from Core API + Infra capacity review.
2. **Mandatory HMAC-SHA256 Webhook Signatures:**
   - All outbound and inbound partner webhooks must carry the `X-VeloPay-Signature` header formatted as `t=<unix_timestamp>,v1=<hmac_sha256_hex>`, computed over `<timestamp>.<raw_request_body>` using the merchant's rotated 256-bit webhook secret.
   - Signature comparison must use constant-time `hmac.compare_digest` to prevent timing side-channel attacks.
3. **5-Minute Replay Window:**
   - Receivers and VeloPay webhook ingress endpoints must reject any webhook whose timestamp `t` differs from current UTC server time by more than **300 seconds (5 minutes)**, blocking replay attacks even if TLS traffic is logged downstream.
