# INC-217 Security Postmortem: Stateless 24-Hour JWT Replay & LocalStorage XSS Exposure

**Company:** VeloPay Technologies  
**Project:** Auth  
**Incident / Review Owners:** Ananya Sharma (Lead Security & Identity Engineer), Siddharth Menon (Staff AppSec Engineer)  
**Date:** 2026-05-19  
**Severity:** High Security Finding (Pre-Audit Penetration Test)  

## Summary
During VeloPay's Q2 external penetration test ahead of RBI/PCI-DSS certification, security researchers demonstrated a critical session-hijacking path in the Merchant Portal stemming from **RFC-011 (Stateless 24-Hour JWTs in Browser LocalStorage)**. Although no customer funds were accessed in production, the finding blocked security sign-off until remediated.

## Root Cause & Findings
1. **XSS Token Exfiltration via `localStorage`:** A stored markdown-rendering sanitization bypass in a third-party merchant support widget allowed injected JavaScript to read `localStorage.getItem("velopay_auth_token")` directly, exfiltrating valid merchant admin JWTs in a single DOM call.
2. **Inability to Revoke Compromised Tokens:** Because RFC-011 issued **stateless 24-hour JWTs** with no server-side revocation check, clicking "Log Out" or resetting a compromised user's password only deleted the local browser copy. Any attacker holding an exfiltrated token retained full API access (including payout-account edits) for up to **24 hours**, and security ops had no mechanism to terminate active sessions immediately.

## Remediation Plan
Ananya Sharma and Siddharth Menon patched the widget sanitizer within 3 hours and filed an urgent mandate to replace RFC-011:
- Eliminate `localStorage` storage for all authentication tokens and credentials.
- Reduce access token lifetimes from 24 hours to short-lived minutes.
- Introduce immediate server-side session/refresh-token revocation backed by Redis so logout and password resets invalidate compromised sessions within seconds.
