# Architecture Decision Records

Historical ADRs are preserved; later records supersede earlier future-work statements.

| ADR | Decision | Required topic |
|---|---|---|
| [001](001-atomic-stock-and-vouchers.md) | Atomic stock/voucher and email locks | Oversell |
| [002](002-idempotency-postgres.md) | PostgreSQL idempotency with exact replay | Idempotency |
| [004](004-late-payment.md) | HMAC/dedup/payment late capture | Webhook and late payment |
| [005](005-fulfillment-uncertain-outcomes.md) | Persist intent, reconcile before retry | Hardest: non-idempotent game provider |
| [006](006-admin-refund-reservation.md) | Reserve pending refund balance | Concurrent refund |
| [007](007-guest-tracking-access.md) | Guest capability and rate limits | Authorization |
| [008](008-realtime-durable-replay.md) | Durable replay + Redis wakeup | Real-time across replicas |
| [009](009-nonce-csp-local-demo.md) | CSP nonce, safe logs, local ports | Security |
| [010](010-customer-otp-sessions.md) | Durable OTP locks and customer cookies | Customer auth |
| [011](011-admin-keyset-retry.md) | Keyset pagination and conservative retry | Admin / no duplicate fulfillment |

Sequence gap 003 is historical; no record backdated. ADR 004 description of expiry running in API is superseded by 005 (worker); ADR 005 future admin partial refunds superseded by 006; ADR 007 future SSE by 008; ADR 008 future frontend by P1.3; security decisions by 009.


- [ADR 012 — Settlement reconciliation / ตรวจสอบยอดเงิน](012-settlement-reconciliation.md)

- [ADR 013 — Versioned management / จัดการด้วย version](013-versioned-management.md)
