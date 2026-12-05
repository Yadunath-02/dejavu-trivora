# RFC-011: Stateless 24-Hour JWT Authentication in Browser LocalStorage

**Company:** VeloPay Technologies  
**Project:** Auth  
**Author / Owner:** Ananya Sharma (Lead Security & Identity Engineer)  
**Date:** 2026-01-20  
**Status:** Accepted  

## Background
VeloPay's Merchant Dashboard and Developer Portal are migrating from a monolithic Django session backend to decoupled React SPAs served across multiple subdomains (`app.velopay.in`, `docs.velopay.in`, and `billing.velopay.in`). Currently, every API gateway request performs a synchronous lookup against the primary Auth PostgreSQL database to validate opaque session cookies, adding 18–25ms of tail latency per API call and creating a single bottleneck during Monday morning settlement bursts.

## Decision
We will standardize authentication on **stateless 24-hour JSON Web Tokens (JWT)** signed with RS256 and stored in browser `localStorage`:
1. Upon successful login or MFA verification, the Auth Service issues a single RS256-signed JWT valid for **24 hours (`exp = now + 86400s`)**.
2. The frontend SPA stores the token under `localStorage.getItem("velopay_auth_token")` and attaches it as `Authorization: Bearer <token>` on every API request.
3. API microservices validate the JWT signature locally using cached JWKS public keys—achieving **zero database or Redis lookups** during request authentication.
4. No server-side token revocation table or refresh-token rotation will be maintained in this phase; logout simply clears `localStorage` on the client.

## Reasoning & Expected Impact
Ananya Sharma noted that eliminating database lookups on `/v1/auth/verify` reduces Auth DB CPU utilization by 62% and cuts P95 API gateway overhead from 24ms to under 1.5ms. Storing tokens in `localStorage` avoids CORS preflight complexity and `SameSite` cookie edge cases across VeloPay's partner merchant embeds. The 24-hour lifetime balances developer convenience so merchant finance teams stay signed in across a full workday without repeated re-authentication prompts.
