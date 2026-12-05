# RFC-034: Short-Lived In-Memory JWTs with Rotating HttpOnly Refresh Cookies

**Company:** VeloPay Technologies  
**Project:** Auth  
**Author / Owner:** Siddharth Menon (Staff AppSec Engineer)  
**Date:** 2026-06-03  
**Supersedes:** RFC-011 (Stateless 24-Hour JWTs in LocalStorage)  
**Status:** Approved & Enforced  

## Context
Following the penetration test finding in **INC-217**, VeloPay can no longer accept 24-hour stateless JWTs stored in browser `localStorage`. Any XSS vulnerability or stolen device leaves merchant accounts exposed for an entire day without a kill switch.

## Decision (Supersedes RFC-011)
This RFC **explicitly supersedes and replaces RFC-011**. All VeloPay web applications and APIs must adopt the following hybrid session architecture:
1. **15-Minute In-Memory Access JWTs:** Access tokens are shortened from 24 hours to **15 minutes (`exp = now + 900s`)** and kept strictly in React application memory (never written to `localStorage` or `sessionStorage`).
2. **Rotating `HttpOnly` Refresh Cookies:** Long-lived sessions use opaque, cryptographically random refresh tokens stored inside **`HttpOnly; Secure; SameSite=Strict`** cookies, making them completely inaccessible to JavaScript / XSS payloads. Every `/v1/auth/refresh` call rotates the refresh token and invalidates the previous token (detecting reuse attacks immediately).
3. **Redis Revocation List:** Active refresh families and explicit logout/password-reset revocations are tracked in `velopay-redis-prod` (`revoked_jti:*`, TTL matching remaining token window). High-risk endpoints (`/v1/payouts/*`, `/v1/keys/*`) check the Redis revocation set in <1.2ms.

## Outcome
Siddharth Menon rolled out the updated Auth SDK across all portals on 2026-06-10. Merchant logout and security lockouts now take effect globally in under 2 seconds while keeping P95 gateway overhead below 2.5ms.
