# Engineering Meeting Notes: Zero-Downtime Database Migrations Policy

**Company:** VeloPay Technologies  
**Project:** Infra  
**Participants / Owners:** Sneha Kulkarni (Database Reliability Engineer), DevOps Team  
**Date:** 2026-06-22  
**Type:** Architecture & Operations Sync  

## Context
Last week, an unreviewed `ALTER TABLE transactions ADD COLUMN settlement_batch TEXT NOT NULL DEFAULT ''` migration ran at 19:40 IST on a 90-million-row table, acquiring an `ACCESS EXCLUSIVE` lock for 22 seconds and queueing 6,400 checkout requests. Following the discussion between Sneha Kulkarni and the DevOps Team, VeloPay is formalizing mandatory database migration guardrails.

## Decisions Agreed
1. **Peak-Hours DDL Freeze (6 PM – 11 PM IST):** All schema DDL migrations (`ALTER TABLE`, `CREATE INDEX` without `CONCURRENTLY`, table rewrites, or constraint locks) are **strictly blocked during peak IST traffic hours (18:00–23:00 IST)** daily. CI/CD deployment pipelines will automatically reject migration jobs triggered inside this window unless overridden by a SEV-1 incident commander.
2. **Mandatory Expand-and-Contract Pattern:** Breaking schema changes (renaming columns, changing types, adding `NOT NULL` constraints) must follow a 3-step **expand-and-contract** rollout across separate deployments:
   - *Expand:* Add nullable column or dual-write trigger; backfill in throttled 5,000-row batches (`sleep 100ms` between batches).
   - *Switch:* Update application reads/writes to the new column; validate parity.
   - *Contract:* Drop legacy column/triggers during off-peak maintenance windows (02:00–05:00 IST).
3. **Non-Blocking Indexes & Lock Timeouts:** Every index creation must use `CREATE INDEX CONCURRENTLY`, and every migration script must prepend `SET lock_timeout = '2s';` so stalled migrations abort cleanly instead of piling up checkout queries behind a lock wait.
