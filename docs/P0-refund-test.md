# P0.4 — Admin refund (partial + concurrency)

## สรุปภาษาไทย / Thai reading guide

ตรวจสิทธิ์ finance/superadmin เหตุผล จำนวนเงินและ key; 20 key เดียวคืนหนึ่งครั้ง; 20 key ต่างกันรับหนึ่ง ปฏิเสธ 19 เมื่อยอดไม่พอ. คืนบางส่วนรักษาสถานะ คืนครบเมื่อ callback ยืนยัน; ไม่คืนสต็อกสินค้าที่ส่งแล้ว.

อ่านคำสั่ง PowerShell และผลทดสอบจริงด้านบน โดยไม่เปลี่ยนตัวเลขหรือหลักฐานเดิม. / Commands and observed evidence are preserved above.

Base commit: `0db1c57`. ZIP contains only new/changed files; extract into repository root.
Use a disposable local database with no orders, mock ledger, fulfillment records,
keys or audit records, stock=100 and SAVE10 used_count=0. The scripts truncate test
data after successful checks. Never run against real data.

## Windows PowerShell
Run each line separately (set environment variables BEFORE recreating containers).

```powershell
cd D:\inblack-topup-step1\inblack-topup\apps\api
npm ci
npm test
npm run typecheck
cd D:\inblack-topup-step1\inblack-topup
$env:FAIL_RATE = "0"
$env:TIMEOUT_RATE = "0"
$env:SUCCESS_BUT_TIMEOUT_RATE = "0"
$env:LATENCY_MS = "0"
$env:WORKER_FULFILLMENT_ENABLED = "true"
docker compose up -d --build
docker compose up -d --force-recreate proxy
docker compose ps
curl.exe -s http://localhost:8080/readyz
docker compose exec -T worker printenv WORKER_FULFILLMENT_ENABLED
docker compose exec -T mock-game printenv FAIL_RATE TIMEOUT_RATE SUCCESS_BUT_TIMEOUT_RATE
$env:P0_TEST_BASE_URL = "http://localhost:8080"
$env:P0_TEST_DATABASE_URL = "postgres://inblack:inblack_dev_password@localhost:5433/inblack"
$env:P0_TEST_CONFIRM = "DISPOSABLE_DATABASE"
$env:P0_TEST_MOCK_URL = "http://localhost:8081"
node apps/api/scripts/p0-refund.mjs
```

Expected: 81 unit tests, typecheck no errors, readyz ready, worker true,
mock-game 0/0/0, ALL REFUND CHECKS PASSED. Script creates a real mock payment,
waits for COMPLETED, checks RBAC and over-refund errors, sends 20 identical and
20 distinct concurrent requests, verifies partial/full status, signed replay,
provider ledger and audit rows, then resets test data.

Regression (worker fulfillment off temporarily for the payment assertions):
```powershell
$env:P0_TEST_GAME_URL = "http://localhost:8082"
$env:P0_TEST_WORKER_MODE = "success"
node apps/api/scripts/p0-worker.mjs
$env:WORKER_FULFILLMENT_ENABLED = "false"
docker compose up -d --force-recreate worker
docker compose exec -T worker printenv WORKER_FULFILLMENT_ENABLED
$env:P0_TEST_WAIT_DELAY = "0"
node apps/api/scripts/p0-payment.mjs
node apps/api/scripts/p0-concurrency.mjs
$env:WORKER_FULFILLMENT_ENABLED = "true"
docker compose up -d --force-recreate worker
docker compose exec -T worker printenv WORKER_FULFILLMENT_ENABLED
git diff --check
git status --short
```

Expected: ALL WORKER CHECKS PASSED, ALL PAYMENT CHECKS PASSED,
ALL P0 CHECKS PASSED, cleanup PASS throughout; final worker true.

## API examples

- POST /api/v1/admin/login with JSON email/password (development seeds in seed.sql).
  Returns access_token. Never log tokens/passwords.
- POST /api/v1/admin/orders/{id}/refund with Authorization: Bearer token and
  Idempotency-Key; JSON `{"amount_satang":1000,"reason":"customer request"}`.
  Accepted: HTTP 202 with reference, state PENDING and available_refund_satang.
  401 no session, 403 viewer/support, 422 changed key body, 409 insufficient balance.
  The signed provider callback changes confirmed balance; a 202 does not itself
  mean the money has been returned.

## Assistant-side test evidence
On 2026-12-10: 81 unit tests passed, TypeScript/build passed, real PostgreSQL
16.16, two Fastify replicas with a local round-robin proxy, mock-pay, mock-game,
worker: refund suite, worker success suite, payment regression (60-second event
scheduled, not waited), and 500-request concurrency suite passed. Docker/Windows
execution is still for the user to verify. No real payment or real credentials used.
