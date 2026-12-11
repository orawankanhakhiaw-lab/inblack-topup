# ADR 004 — Payment webhook, late payment and refund

## สรุปภาษาไทย / Thai reading guide

Webhook ตรวจ HMAC/เวลาและ dedup event ID. จ่ายหลัง expiry ให้จองสต็อกและสิทธิ์ใหม่ ถ้าทำไม่ได้ตั้ง refund job; รอ callback ยืนยันก่อน REFUNDED. ยอดไม่ตรงหรือหลาย capture ให้ตรวจสอบ ไม่เดาว่าจ่ายสำเร็จ.

Status: Accepted (2026-12-10)

## Context
Payment callbacks may be duplicated, reordered, delayed or forged. Orders reserve stock and voucher rights at creation. Once expired or failed, the reservation must be released exactly once. A late successful payment cannot silently keep the customer's money when stock is unavailable.

## Decisions
1. Verify HMAC-SHA256 over timestamp + "." + exact bytes; constant-time compare; reject outside +/-300 s. Encapsulated Fastify JSON parser applies only to webhook.
2. Store unique event_id + payload fingerprint, exact integer amount, currency, occurrence time and outcome in payment_events, in the same transaction as order changes. Replays return 2xx; same ID changed data returns 422. Unknown order returns 404 and provider retries.
3. Serialize by locking the order row; every transition uses buildTransition and append-only order_events with per-order seq. No reverse PAID -> PAYMENT_FAILED. Another distinct capture is recorded for review, never a second fulfillment.
4. Expiry scans one locked pending order per transaction with SKIP LOCKED. Release and re-reserve follow the previous creation lock order (email+SKU -> voucher -> SKU). Re-reserve the original quantities, respect voucher/per-email caps, never recalculate the price. If any reservation fails, rollback partial changes to savepoint.
5. If late payment cannot be reserved, store an automatic refund job in the same transaction as capture event. Keep EXPIRED until provider signs payment.refunded; only then update refunded_satang and transition REFUNDED. A stable reference late:<order_id> prevents duplicate provider refunds. No HTTP in the order transaction. Multiple replicas claim jobs with atomic lease; retry until confirmation.
6. Amount mismatch routes to NEEDS_REVIEW (when allowed by existing state machine). A successful payment after PAYMENT_FAILED goes to NEEDS_REVIEW rather than treating released stock as reserved. Mismatches and other distinct captures are preserved for reconciliation. Status-based per-email counts can conservatively block orders for NEEDS_REVIEW that have no stock reservation; do not re-acquire stock implicitly.
7. Mock-pay keeps a logically separate schema (own ledger/delivery jobs, same development PG server). API never writes the provider's ledger. The mock supports one capture per order, test checkout modes and signed delivery with durable retry (8 total attempts, exponential backoff). Refund endpoint is internal/authenticated, limited to one automatic late-refund reference per order. Direct signed grader events may not exist in mock ledger; an authenticated late-refund command can simulate refund of that external capture; reconciliation will flag its missing capture instead of inventing a provider record.
8. First matching capture amount is stored in orders.paid_satang; all events preserved in payment_events. A refund event outside the known automatic refund job is recorded as REFUND_REVIEW, not blindly added to refunded_satang. Admin/partial refunds and full reconciliation are later steps.

## Tradeoffs
- Avoid distributed lock/dual write between Redis and PostgreSQL for stock/payment.
- Provider ledger is a simulator, not a real payment gateway; its database schema shares the local server and credentials. For production separate the service's database and credentials, protect checkout, remove mock endpoints.
- Expiry/auto-refund polling temporarily runs in each API replica (safe DB claims). Will move to worker later. PAID is the durable handoff for next fulfillment step.
- No full admin resolution, general refund API or game fulfillment in this step.
