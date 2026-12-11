# Architecture — InBlack Top-Up

As implemented at 4f3f676. Next.js App Router + TypeScript, Fastify/Node, PostgreSQL 16, Redis 7, Nginx, separate worker and simulator containers. Local-only.

## Container topology
```mermaid
flowchart TD
    U["Browser (loopback)"] --> N["Nginx :8080"]
    N --> W["Next.js web"]
    W --> N
    N --> A["Fastify API replicas 1 + 2"]
    A --> D[("PostgreSQL")]
    A --> R[("Redis")]
    B["Worker"] --> D
    B --> R
    N --> P["Mock-pay"]
    B --> P
    B --> G["Mock-game"]
    P --> N
    P --> D
    G --> D
    M["Mailpit SMTP/UI (smoke only)"]
```

Nginx round-robin shared upstream zone, one-second connect timeout, passive failover; recreate proxy after upstream container recreation to refresh DNS. Provider schemas share PostgreSQL development server, not isolated credentials. Mailpit captures customer OTP email from both API replicas; it is a local development sink, not real external delivery. Redis is ephemeral capability/rate-limit and notification infrastructure; not the durable money/stock queue.

## Persistence / invariants
- Migrations 001–009 run under advisory lock, checksum guards; seed INSERT ON CONFLICT DO NOTHING avoids resetting stock.
- products/vouchers; orders + order_items price snapshots; append-only order_events with per-order seq; idempotency_keys (scope,key), payload hash and exact response text; payment_events unique event ID; fulfillment_jobs line PK, reference unique; fulfillment_dead_letters; payment_refund_jobs unique reference; admin_users, hashed admin_sessions and append-only admin_audit_logs.
- All money integer satang. subtotal → discount (percentage floor, cap) → net → fee (ceil rate on net; credit card +300 satang) → total → included VAT (total minus round-half-up pre-tax). Quote does not reserve. Order ID random 13 digits and mod-997 checksum; checksum not identity proof.
- Create transaction claims key (48h) then savepoint; locks limited email+SKU then voucher then SKU rows in stable order. Conditional decrement and constraints protect stock; limits read committed inside locks. Any failure rolls back all reservations. Successful response and cached deterministic business error committed atomically with idempotency record. Same payload replay, different hash 422, unexpected error rollback.
- Payment serializes on order row. Signature timestamp + exact raw body; ±300 seconds, SHA-256 HMAC, constant-time comparison. Unique event ID + canonical payload hash; duplicate no re-effect; additional distinct captures retained for review. TTL 900s default; expiry checks actual deadline even if worker not yet processed. Late exact payment reacquires original reservation or schedules refund; never treats refund queued as confirmed.
- Worker stores durable line dispatch intent before provider HTTP. Session advisory lock prevents another worker dispatching same order while HTTP is outside DB transaction. Observe provider attempts and successful count; only newer definite failure permits retry. Five dispatch attempts, exponential backoff+jitter, 90s deadline; uncertain/partially delivered -> NEEDS_REVIEW and dead letter, not unsafe retries/full refund. Definitive all-failed -> FAILED and refund job with released reservations.
- Admin refund locks order, considers pending refund amount; only finance/superadmin. Provider callback matches reference/amount before confirmed balance. Partial refund keeps status; cumulative full -> REFUNDED. No stock restoration for delivered items. Audit append-only. Status-based limits treat EXPIRED/PAYMENT_FAILED/FAILED/REFUNDED as released; this is distinct from inventory restoration.
- Guest lookup ID+email; Redis hashes capability, TTL 900s; rate limit 10/IP/min, 5/order/min across replicas, unknown/wrong returns uniform 404 with timing floor. Admin session independent of Redis. Mask PII in public detail. Nginx overwrites XFF.

## Purchase / payment / fulfillment
```mermaid
sequenceDiagram
    participant C as Browser
    participant A as API via Nginx
    participant D as PostgreSQL
    participant P as Mock-pay
    participant W as Worker
    C->>A: quote and create (Idempotency-Key)
    A->>D: atomic reserve + order + stored response
    D-->>A: commit
    A-->>C: 201 PENDING_PAYMENT
    C->>P: simulate checkout via Nginx
    P->>A: signed callback
    A->>D: event dedup + PAID commit
    W->>D: claim durable PAID order and jobs
    Note over W: Observe mock-game GET, persist dispatch intent, POST once
    W->>D: confirmed lines and COMPLETED event
    A-->>C: SSE status events
```
Provider HTTP doesn't run within order DB transaction. Mock-pay ledger and delivery queue retry stable events; signature checked on every delivery. Mock-game is deliberately non-idempotent, so POST retry without evidence is unsafe.

## Real-time cross-replica
```mermaid
sequenceDiagram
    participant X as API 2 or worker
    participant D as PostgreSQL
    participant W as Worker LISTEN bridge
    participant R as Redis Pub/Sub
    participant A as API 1 SSE
    X->>D: commit status and order_events
    D-->>W: pg_notify after commit
    W->>R: publish order ID
    R-->>A: wake signal
    A->>D: query seq > cursor
    D-->>A: ordered durable events
    Note over A: stream to browser; 500ms polling fallback
```
One Redis subscriber per API, one worker LISTEN bridge, no durable event in Redis. Missed publish cannot remove PostgreSQL history. SSE auth rechecked before every read/batch. Browser fetch streaming passes Bearer and Last-Event-ID; dedup by seq, reconnect backoff. Admin can continue via DB when Redis down; guest fails closed. 15s heartbeat, 64 concurrent streams per replica.

## State machine (allowed targets, not all admin controls implemented)
| From | Allowed next |
|---|---|
| PENDING_PAYMENT | PAID, EXPIRED, PAYMENT_FAILED, NEEDS_REVIEW |
| PAID | IN_QUEUE, NEEDS_REVIEW |
| IN_QUEUE | IN_PROGRESS, NEEDS_REVIEW |
| IN_PROGRESS | COMPLETED, FAILED, NEEDS_REVIEW |
| COMPLETED | REFUNDED |
| EXPIRED | PAID, REFUNDED, NEEDS_REVIEW |
| PAYMENT_FAILED | NEEDS_REVIEW |
| FAILED | REFUNDED, NEEDS_REVIEW |
| NEEDS_REVIEW | IN_QUEUE, COMPLETED, REFUNDED |
| REFUNDED | none |

Actual recovery for NEEDS_REVIEW is limited; no operator retry/resolve endpoint yet. Every transition appends actor/reason/time internally; public event exposes only seq/status/badge/created_at. Partial refunds don't emit new status.

## Failure handling
See [RUNBOOK](RUNBOOK.md), [ADR index](docs/adr/README.md). Readiness requires PostgreSQL and Redis, liveness only process; no production HA or distributed exactly-once guarantee. CSP requires dynamic SSR with nonce, which trades ISR for security at current milestone. No TLS, external deployment, automatic reconciliation/distributed traces yet.

## P2.1 customer authentication

PostgreSQL customer_otp row locked per normalized email: keyed OTP digest, expiration, resend cooldown and persistent failure/lock state. Successful verification atomically consumes the code and creates a hashed 24-hour customer session. Redis IP quotas fail closed for OTP operations. Cookie is host-only, HttpOnly, Secure, SameSite=Strict. Exact Origin for POST and session-bound CSRF token for logout; owner-only list and detail/SSE access, admin/guest bearer remains independent. List polls every 3s; selected timeline uses existing durable SSE. SMTP errors are redacted; request retry after cooldown. Expired auth rows are retained until maintenance; do not deploy this demo to production.

## P2.2 metrics

The API exposes Prometheus text at /metrics. Per-replica completed request histograms use bounded route templates, methods and statuses; SSE and scrape requests excluded. A single SQL statement reads shared orders by status, outstanding queues, line-job state, retained retry intents and DLQ. Shared gauges must not be summed across replicas. Fixed Nginx aliases /metrics/api-1 and /metrics/api-2 permit stable scrape identity; scrape direct internal service targets in Prometheus. Database errors produce 503; no fabricated values. See [metrics test](docs/P2-metrics-test.md). Distributed trace propagation and dashboard remain separate work.

## P3.1 Admin queries and actions
Admin bearer sessions use the existing PostgreSQL token hash and role. Viewer sees masked data and ID-only search; support+ can inspect history and request conservative retries; finance+ can reserve refund balance. List is ordered by (created_at, id) descending; exact keyset cursor and indexes avoid offset scans. Dashboard derives counts from PostgreSQL and polls every five seconds. Retry uses the worker advisory lock plus order row lock, preserves successful lines and records reason, actor, order event and audit in one transaction. No retry when provider result is unknown or a refund exists.

## P3.2 Reconciliation / ตรวจสอบยอดเงิน
Admin CSV → strict bounded parser → PostgreSQL repeatable-read comparison of payment_events and orders → append-only reconciliation_runs → JSON report. No monetary writes; external ledger is exported independently.
ผู้ดูแลอัปโหลด CSV → ตรวจรูปแบบและขนาด → เปรียบเทียบข้อมูลใน snapshot เดียว → บันทึกสรุปแบบเพิ่มอย่างเดียว → แสดงรายงาน ไม่เปลี่ยนยอดเงิน.

## P3.3 Versioned management / จัดการระบบ
Superadmin only; config_version protects against stale edits. The HTTP create order path takes a shared transaction advisory lock; management takes exclusive. Product stock uses relative changes under row lock; reservation policy cannot change for existing records. Account changes revoke sessions; audit is separate and excludes secrets.
เฉพาะ superadmin แก้ไขผ่าน version และล็อกการแก้ config ไม่ทับการจองเดิม ปรับสต็อกโดยใช้จำนวนเพิ่ม/ลด บันทึก audit โดยไม่เก็บรหัสผ่าน และยกเลิก session เมื่อเปลี่ยนบัญชี.
