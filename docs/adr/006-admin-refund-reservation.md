# ADR 006 — Reserve refund balance before contacting provider

## สรุปภาษาไทย / Thai reading guide

ล็อกแถว order และคำนวณยอดคงเหลือรวม refund pending ก่อนติดต่อ provider; finance/superadmin เท่านั้น. ใช้ idempotency key และ reference คงที่; signed callback จึงเพิ่ม refunded_satang. คืนบางส่วนคงสถานะ; คืนครบเป็น REFUNDED. Audit เพิ่มอย่างเดียว.

Status: accepted for P0.4 (2026-12-10).

## Context
A finance admin can make concurrent partial refunds through both API replicas. Checking
only the confirmed refund amount is unsafe while the provider callback is pending.
The former automatic-refund table had one row per order, so partial refunds needed
multiple command references.

## Decision
- Keep integer satang and the existing state machine. An authenticated finance or
  superadmin requests a positive integer amount and nonblank reason; HTTP 202 means
  **accepted**, not yet refunded. Viewer/support are forbidden. Login uses seeded
  bcrypt credentials and expiring opaque Bearer sessions (only SHA-256 hashes stored).
- In one PostgreSQL transaction, claim endpoint+admin scoped Idempotency-Key
  (request hash includes order id), lock the order row, subtract confirmed and
  pending refund amounts from paid, insert a unique durable refund command and
  append-only audit record, and save the exact response. Same key with another
  payload returns 422, same payload replays; 48h retention as before.
- Migration 008 preserves prior automatic commands and changes the job primary key
  to reference. Worker leases a single reference and retries it unchanged;
  provider independently serializes and checks the sum against captured funds.
  Manual refunds require an actual mock-pay ledger capture, unlike the previous
  trusted synthetic automatic-refund path for direct signed grader events.
- Signed manual refund callback includes the reference, matches exact order,
  job and amount, and confirms it once. Historical automatic callback payloads
  remain unchanged and can match only a unique pending automatic command.
  Only the signed callback changes refunded_satang; partial refunds keep status;
  cumulative full refund uses the existing REFUNDED transition. DB constraints
  enforce confirmed <= paid and total. No inventory or voucher increment/decrement
  for refunded delivered items; failed/expired automatic refunds already released
  their reservations. Prior status-based per-email counting rule is unchanged.
- Eligible states: COMPLETED, FAILED, EXPIRED, NEEDS_REVIEW with exact verified
  payment; active fulfillment is excluded. An automatic pending full refund
  consumes all availability. NEEDS_REVIEW with fulfillment jobs is blocked
  until operator reconciliation, consistent with ADR 005. Amount mismatch and
  missing capture are not silently treated as refundable verified money.
- A provider rejection or timeout leaves a durable pending command, not a
  confirmed refund. Operator reconciliation is needed for permanently rejected
  commands; never clear a reservation just because a network request timed out.

## Consequences
No SQL transaction is held across provider HTTP. Real money is not involved.
A minimal session/login is now available, but rate-limited login, logout,
admin UI, audit read endpoint, reconciliation UI/report, and resolution of
uncertain fulfillment are future work. Use locally only until security hardening.
