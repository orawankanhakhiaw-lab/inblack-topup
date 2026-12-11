# ADR 001 — Atomic stock, voucher and per-email limits

## สรุปภาษาไทย / Thai reading guide

ปัญหาคือคำขอพร้อมกันอาจแย่งสต็อกและสิทธิ์โค้ด. เลือก PostgreSQL transaction เดียว ล็อกสิทธิ์ต่ออีเมล แล้ว voucher แล้ว SKU ตามลำดับคงที่ พร้อมเงื่อนไข decrement; ล้มเหลว rollback ทั้งหมด. ไม่ใช้ Redis lock เป็นแหล่งความถูกต้องของยอด.

Status: accepted (retrospective documentation 2026-12-10; implemented at 7f964fa and verified by P0.1).

## Context
Two replicas must share flash-sale stock 100 and SAVE10 total 10; concurrent count-before-write outside one transaction oversells. Distinct keys do not protect inventory.

## Decision
Use PostgreSQL as sole authority. Sort quote lines by SKU; transaction advisory locks per limited (normalized email, SKU), count eligible orders; lock limited voucher row and check total/per-email usage; conditional stock update WHERE stock >= quantity, sorted SKU; insert order/items and event together. DB nonnegative/check constraints last defense. Unlimited stock is NULL; unlimited FLAT20 does not increment used_count. Failure rolls back all changes (savepoint used by idempotency wrapper). Expiry/failure release resources under compatible lock order; late capture re-reserves original quantities without repricing. Seed never resets counters.

## Alternatives
- In-process mutex fails across replicas/restarts.
- Redis distributed lock plus SQL writes introduces dual-write/crash ambiguity.
- SELECT stock then unchecked UPDATE loses concurrency safety. Conditional decrement + transaction avoids this.

## Consequences
Contention serializes limited resources; stable lock order reduces deadlocks, not a universal guarantee. Count rules currently status-based (REFUNDED excluded even for delivered item, but refund does not restore delivered inventory/voucher). No external network within create transaction. 500 concurrent requests → 100 orders, 400 OUT_OF_STOCK; 30 SAVE10 → 10 orders, 20 VOUCHER_EXHAUSTED; partial reservation rollback and email limits tested. See [P0.1](../P0-idempotency-test.md).
