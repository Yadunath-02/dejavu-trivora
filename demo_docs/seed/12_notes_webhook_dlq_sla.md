# Core API Meeting Notes: Merchant Webhook Delivery SLA & DLQ Replay Runbook

**Company:** VeloPay Technologies  
**Project:** Core API  
**Owners:** Karthik Rao (Senior Core API Engineer), Meera Krishnan (Platform Reliability Engineer)  
**Date:** 2026-09-09  

## Overview
Following feedback from three enterprise marketplace merchants regarding missed `payment.captured` notifications during downstream maintenance windows, Karthik Rao and Meera Krishnan finalized VeloPay's official webhook delivery SLA and Dead-Letter Queue (DLQ) operational runbook.

## Finalized SLA & Architecture
1. **6 Async Delivery Attempts Over 12 Hours:**
   - Every webhook event (`payment.captured`, `refund.processed`, `payout.settled`) is dispatched asynchronously by the Webhook Dispatcher service.
   - If a merchant's endpoint does not return HTTP `2xx` within 5 seconds, VeloPay executes **up to 6 asynchronous retry attempts spanning 12 hours** (`1m`, `5m`, `30m`, `2h`, `4h`, and `5h30m` cumulative intervals with ±10% jitter).
   - Every delivery attempt includes the original `X-VeloPay-Event-ID` and freshly signed `X-VeloPay-Signature` header per our Core API webhook security policy.
2. **Dead-Letter Queue (DLQ) Escalation:**
   - Events still failing after the 6th attempt at the 12-hour mark are moved to the persistent `webhooks.dlq` Kafka topic and archived in PostgreSQL (`webhook_dlq_events`, 30-day retention).
   - Merchants receive an automated dashboard banner and email alert after 3 consecutive DLQ drops.
3. **DLQ Manual Replay CLI Ownership:**
   - **Meera Krishnan** owns the `velopay-webhook-replay` CLI tool (`--merchant-id`, `--since`, `--event-type`), which validates target endpoint health before replaying DLQ batches at a capped rate of 20 events/sec so recovering merchant servers are not overwhelmed.
