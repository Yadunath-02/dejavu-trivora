# INC-189 Postmortem: Primary Database & PgBouncer Connection Pool Exhaustion

**Company:** VeloPay Technologies  
**Project:** Infra  
**Incident Commanders / Owners:** Vikram Iyer (Principal Infra Engineer), Sneha Kulkarni (Database Reliability Engineer)  
**Date:** 2026-02-14  
**Severity:** SEV-1 (38 minutes total checkout & settlement degradation)  

## Summary
On 2026-02-14 between 14:12 and 14:50 IST, VeloPay's primary PostgreSQL cluster suffered complete connection pool exhaustion. Checkout success rates dropped from 99.6% to 41.2%, and merchants saw `503 Service Unavailable` errors accompanied by `FATAL: remaining connection slots are reserved` and `PgBouncer client_login_timeout` alerts.

## Root Cause
Two compounding misconfigurations triggered the outage:
1. An internal BI reporting job (Metabase scheduled cohort export) connected directly to the **primary transactional database** instead of an analytics replica and executed unindexed 45-to-90-second aggregation scans across `ledger_entries` (140M rows).
2. PgBouncer was running in `session` pooling mode with `max_client_conn = 400` and `default_pool_size = 80`, while PostgreSQL had no `statement_timeout` configured. Slow BI queries pinned backend server connections indefinitely, causing API checkout workers to queue until `max_client_conn` hit 100% saturation.

## Resolution & Action Items
Vikram Iyer and Sneha Kulkarni mitigated the incident at 14:48 IST by terminating long-running BI PIDs via `pg_terminate_backend()` and revoking BI user access to the primary host. Permanent fixes shipped on 2026-02-16:
- **Read-Replica Isolation:** Routed all BI, Metabase, and ad-hoc analytics queries exclusively to the dedicated `db-read-replica-02` endpoint.
- **PgBouncer Transaction Pooling:** Switched PgBouncer `pool_mode = transaction`, increased `max_client_conn = 1500`, and tuned `default_pool_size = 60` per database.
- **Strict Query Timeouts:** Enforced `statement_timeout = '8s'` and `idle_in_transaction_session_timeout = '15s'` on the transactional `velopay_app` role so runaway queries fail fast rather than starving checkout connections.
