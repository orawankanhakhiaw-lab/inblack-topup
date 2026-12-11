# ADR 005 — Durable fulfillment and ambiguous outcomes

## สรุปภาษาไทย / Thai reading guide

บันทึก dispatch intent ก่อน POST; ตรวจผล provider ก่อน retry. เฉพาะ failure ใหม่ที่ยืนยันได้จึงส่งอีกครั้ง; success-timeout ไม่ส่งซ้ำ; ผลไม่แน่ชัด/ส่งบางส่วนเข้า NEEDS_REVIEW และ DLQ ไม่คืนเงินเต็มอัตโนมัติ. แลกกับความล่าช้าเพื่อความปลอดภัย.

Status: Accepted, 2026-12-10

## Problem
Game provider is intentionally not idempotent: repeated POST /topups with the same reference can grant items twice. A timeout or worker crash does NOT prove failure. The order can have multiple SKUs.

## Decision
- Each line has one durable job, PK order_item_id, stable reference order_id:sku, attempt count and last observed provider count. PAID is the durable handoff; queue creation and PAID -> IN_QUEUE -> IN_PROGRESS are transactional. No Redis/PG dual-write for queue. Redis remains available for upcoming rate limits/SSE.
- Order row lock protects transitions, a session advisory lock for the order serializes workers across network calls without an open database transaction. Every transition uses buildTransition and appends an order event. A broken connection is destroyed.
- Before any POST, get provider state; persist DISPATCHING + provider_attempts_before before making the call. GET /topups/reference reports committed attempts and successful count. Only a newly recorded definitive failed attempt (count > baseline and no success) permits retry. A prior failure, missing ref/404 after dispatch, or network error is ambiguous. Do not resend. Reconcile until 90s deadline, then NEEDS_REVIEW + DLQ, retaining stock/discount reservation.
- The simulator persists final result BEFORE response delay. TIMEOUT records failure+delays; SUCCESS_BUT_TIMEOUT records success+delays; repeated POSTs really generate additional grant records. Stats reports successes per reference. No reliance on provider-side deduplication.
- Retry up to five dispatches, exponential backoff capped at 16s plus up to 499ms jitter. One order line at a time; never proceed after ambiguous or failed line. After all lines confirmed, COMPLETED.
- If all attempts fail definitively and nothing was fulfilled, release stock and voucher using existing lock ordering, transition FAILED, create durable automatic refund job for actual paid amount. Reuse signed refund confirmation, bound by existing checks. If any line already succeeded or result ambiguous, NEEDS_REVIEW instead; don't refund full amount or release delivered stock. General admin/partial refund and retry API are next P0.
- Worker separate container, reuses API image but executes dist/worker.js. Move expiry and late-refund polling from API into worker. WORKER_FULFILLMENT_ENABLED=false temporarily pauses fulfillment only for prior Payment regression test.
- Simulated provider ledger uses separate mock_game schema in same PG development instance; production should use independent provider credentials and durable provider semantics.

## Limitations / why not retry unknown
No general exactly-once guarantee across an asynchronous network and non-idempotent provider without a definitive outcome/fencing contract. This solution prioritizes no duplicates: persistent ambiguous results may require manual handling. A crash immediately after writing dispatch intent but before sending can likewise lead to review, not an unsafe retry. The simulator's GET gives definitive committed results for failure/timeout modes. Worker restart promptly reconciles committed success. No continuous provider outage is interpreted as proof of failed grant. No automatic resolution of partial fulfillment.
