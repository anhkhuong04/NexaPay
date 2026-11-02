# NexaPay webhook events — schema v1

ADR-002 / FR-I01 / US-12. Funds simulated only. Webhook reports a committed fact; the authoritative payment/refund API remains available when delivery fails.

## Delivery/authentication contract

- Single project-controlled destination key `DEMO_MERCHANT`, URL from environment allowlist. No merchant URL input, redirects disabled, outbound timeout5s. Public HTTPS and deployment egress policy required; loopback HTTP only for explicit local profile. Secret at least32 characters, environment only; never returned to UI/logs.
- Headers: `X-NexaPay-Event-Id` UUID, `X-NexaPay-Timestamp` Unix seconds, `X-NexaPay-Signature: v1=<64 hex digits>`.
- Signature = HMAC-SHA256(secret, UTF-8(timestamp) + `.` + **raw request bytes**). Receiver compares constant-time and accepts absolute clock skew<=300s. Every attempt signs a fresh timestamp; event ID and serialized body bytes stay unchanged.
- Maximum8192 body bytes; schemaVersion must be integer1. Validate signature before parsing/DB writes. Only exact signed receiver POST is exempt from browser session/CSRF; money and Console mutations retain session/CSRF.
- Receiver POST `/api/v1/demo-webhooks/events`:200 durable receipt/dedup,400 invalid event/header identity,401 invalid signature/timestamp,409 same event ID with different byte hash,413 body too large.409 rejection is durably recorded outside any financial operation. It never posts ledger entries.

## Envelope and data

Envelope has exactly `id,type,aggregateType,aggregateId,aggregateVersion,occurredAt,schemaVersion,data`. IDs UUID; aggregateVersion positive int64; occurredAt UTC ISO timestamp. For merchant webhook aggregateType=`PAYMENT`, aggregateId=paymentId.

`payment.succeeded` data: operationId=paymentId, paymentId, attemptId, merchantId, amount, currency=`VND`, refundedAmount=`0`, refundStatus=`NONE`.

`refund.succeeded` data: operationId=refundId, refundId, paymentId, merchantId, amount, currency=`VND`, cumulative refundedAmount, refundStatus=`PARTIAL|FULL`.

Money values canonical integer strings, amount1..100000000 and refundedAmount0..100000000 per ADR-001. No names/email/note/credentials/recipient routing snapshots in external payload. Unknown schema-v1 fields rejected.

## Ordering, retries and recovery

Capture emits version1, each successful refund increments under payment lock. Pre-P1b payment begins its publication sequence at the first new refund. No historical fact backfill. Older versions are durably observed but do not regress receiver projection; missing versions do not imply failed money.

At-least-once: stable event ID/body hash dedup survives restart. DB lease30s with fenced ACK; no HTTP under a DB transaction. Reservation counts as an attempt, even if sender crashes before ack. Eight attempts/cycle: immediate, then delays10s/30s/2m/10m/30m/2h/6h **after preceding failure**. Exhaustion→FAILED, retain event/cycle/attempt history. Only current ADMIN can retry FAILED with reason/audit; retry opens a new cycle on the same event/delivery, never repeats money execution. Concurrent retry of an already-open recovery cycle returns the current cycle.

IN_APP and WEBHOOK use separate consumer progress. WEBHOOK dispatch itself is the delivery record for the one configured demo receiver; COMPLETED→DELIVERED only after HTTP2xx and fenced ACK. IN_APP completion means durable notification projection, not HTTP delivery.

Public DNS validation is configuration validation, not a substitute for egress controls against rebinding. Public-host smoke is not claimed without an actual deployment.

Receiver ingress: default300 requests/minute/process, UTC fixed window, config NEXAPAY_WEBHOOK_RECEIVER_REQUESTS_PER_MINUTE1..100000; includes signature failures before JSON parse/DB mutation.429 uses existing delivery retries; no new money/event. URI config errors are redacted without raw URI exception causes.
