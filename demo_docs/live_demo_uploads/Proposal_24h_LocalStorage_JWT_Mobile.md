# Architecture Proposal: 24-Hour Stateless JWTs in LocalStorage for Mobile Webview SSO

**Company:** VeloPay Technologies  
**Project:** Auth  
**Author / Owner:** Devansh Kapoor (Mobile Platform Engineer)  
**Date:** 2026-10-21  
**Status:** Draft Proposal  

## Context
VeloPay's Merchant Mobile App embeds three webview portals (`billing`, `payouts`, and `support`) inside React Native WebView containers. Engineering has encountered intermittent cookie-sync issues across iOS WKWebView and Android WebView when passing `HttpOnly; SameSite=Strict` refresh cookies between subdomains, leading to unexpected sign-outs when merchants switch tabs.

## Proposal
To simplify cross-webview Single Sign-On (SSO) and avoid cookie-jar edge cases on mobile operating systems, this proposal recommends reverting webview authentication to **stateless 24-hour JWTs stored in browser `localStorage`**:
1. Issue a single stateless RS256 access JWT with a **24-hour expiration (`exp = now + 86400s`)** upon mobile biometric login.
2. Inject the token directly into each embedded webview via `window.localStorage.setItem("velopay_auth_token", jwt)` so React portals read it synchronously on boot.
3. Validate the JWT signature locally at the API gateway with zero Redis revocation checks or refresh-cookie rotation, allowing completely stateless horizontal scaling.
4. On user logout inside the mobile shell, clear `localStorage` on the device without maintaining server-side revocation lists.

## Expected Benefits
Devansh Kapoor estimates this eliminates 100% of `SameSite=Strict` webview cookie bugs, removes `/v1/auth/refresh` round-trips, and keeps merchants signed in seamlessly across embedded dashboards for a full 24-hour business cycle.
