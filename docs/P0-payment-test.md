# P0.2 — Mock-pay + Payment Webhook

## สรุปภาษาไทย / Thai reading guide

ตรวจ HMAC bytes จริงและเวลา, webhook ซ้ำ/ผิดลำดับ, ยอดผิดไป NEEDS_REVIEW, payment failed คืนการจอง, จ่ายช้าจองใหม่หรือคืนเงิน. Mock-pay ส่งซ้ำห้าครั้งและหน่วง 60 วินาทีได้. ทดสอบโดยหยุด fulfillment ไม่ให้แย่งสถานะ PAID; เปิดคืนหลังจบ.

อ่านคำสั่ง PowerShell และผลทดสอบจริงด้านบน โดยไม่เปลี่ยนตัวเลขหรือหลักฐานเดิม. / Commands and observed evidence are preserved above.

Base commit ec38ab4 (P0.1 tested in Windows). 2026-12-10.

## Install
Extract ZIP into repository root, copy files preserving path. New migration 006 only, no edits to previous migrations.
New: apps/api/migrations/006_payments.sql, src/payments/*, src/routes/payment-webhook.ts,
apps/api/scripts/p0-payment.mjs, apps/mock-pay/*, docs/adr/004-late-payment.md, docs/P0-payment-test.md.
Replace: docker-compose.yml, apps/api/src/config.ts, apps/api/src/server.ts, apps/api/src/http/problem.ts.
No new API dependency. mock-pay is a separate Node service with its own package-lock.

## Windows verification
From repository root (PowerShell):
```powershell
cd apps\api
npm ci
npm test
npm run typecheck
cd ..\..
docker compose up -d --build
docker compose up -d --force-recreate proxy
docker compose ps
curl.exe -s http://localhost:8080/readyz
curl.exe -s http://localhost:8081/healthz
```
Expected 76 tests pass, no TypeScript error; 6 services running; ready=true checks; mock-pay status=ok.
Mock checkout: http://localhost:8081/checkout (enter order ID and integer amount returned by create order).
Mock service returns 202 after durable enqueue, not a confirmation that backend has processed webhook.
The mock checkout is only for demonstration, no real money, port 8081.

## Automated tests
Only use an empty disposable development database and the corresponding local mock/API stack. This script TRUNCATEs orders, payments, idempotency, mock ledger and delivery tables and restores stock/voucher. Do not run against data you need or while other users are active. It refuses nonlocal URLs or nonempty baseline.
```powershell
$env:P0_TEST_CONFIRM = "DISPOSABLE_DATABASE"
$env:P0_TEST_DATABASE_URL = "postgres://inblack:inblack_dev_password@localhost:5433/inblack"
$env:P0_TEST_BASE_URL = "http://localhost:8080"
$env:P0_TEST_MOCK_URL = "http://localhost:8081"
$env:P0_TEST_WAIT_DELAY = "1"
node apps/api/scripts/p0-payment.mjs
```
If your .env has a custom PAYMENT_WEBHOOK_SECRET, also set that environment variable in PowerShell to the same value.
Expect elapsed at least 60s (delay mode). Remove P0_TEST_WAIT_DELAY or set 0 to check scheduling without waiting.
```text
PASS HMAC raw bytes, stale/future rejection, 20 duplicate events => 1 PAID, changed event => 422, failed-after-success ignored
PASS wrong amount => NEEDS_REVIEW
PASS failed releases reservation; success-after-failed => NEEDS_REVIEW
PASS expired order with stock => reacquire and PAID
PASS expiry releases voucher; late payment reacquires voucher
PASS expired order without stock => real mock refund + signed confirmation; stock stays 0
PASS mock-pay 5 duplicate deliveries => 1 recorded event
PASS mock-pay 60-second delivery scheduled and delivered
CLEANUP PASS
ALL PAYMENT CHECKS PASSED
```
Then rerun P0.1 regression if desired:
```powershell
node apps/api/scripts/p0-concurrency.mjs
```
Expected ALL P0 CHECKS PASSED, cleanup. No need to truncate again.
```powershell
Remove-Item Env:P0_TEST_CONFIRM, Env:P0_TEST_DATABASE_URL, Env:P0_TEST_BASE_URL, Env:P0_TEST_MOCK_URL, Env:P0_TEST_WAIT_DELAY -ErrorAction SilentlyContinue
```

## Examine mock-pay delivery logs
```powershell
docker compose logs --tail=50 mock-pay
```
Look for JSON logs with event_id, attempt, delivered. For a transient receiver failure, attempt=1 delivered=false and a later attempt delivered=true (tested using an injected 503 in local test proxy; real Docker kill/restart remains to be checked). Each attempt signs fresh timestamp but same event ID/body.

## Known scope
PAID is not IN_QUEUE yet (worker next). No mock-game, general admin/partial refund, or reconciliation UI yet. Payment event ledger + mock settlement CSV provide groundwork. Scheduled expiry and automatic late-refund dispatcher currently run in both APIs with PG locking and leases; move to worker later. Mock provider supports one capture, not real payments.
No changes pushed from assistant workspace. After Windows checks and review:
```powershell
git status --short
git diff --check
git add docker-compose.yml apps/api/migrations/006_payments.sql apps/api/src/config.ts apps/api/src/server.ts apps/api/src/http/problem.ts apps/api/src/routes/payment-webhook.ts apps/api/src/payments apps/api/scripts/p0-payment.mjs apps/mock-pay docs/adr/004-late-payment.md docs/P0-payment-test.md
git commit -m "feat(payments): verify webhooks and handle late payments"
git push origin main
```

## Actual local test evidence (assistant)
- Unit tests 76/76 via `node --import tsx --test "src/**/*.test.ts"` (tsx CLI IPC blocked in this environment), typecheck/build passed.
- PostgreSQL 16.16, 2 Fastify instances with independent pools and a local round-robin HTTP proxy, actual mock-pay server. No Docker/Nginx in workspace.
- Full 60-second delay tested and delivered. Injected transient 503 returned to first provider delivery; log showed attempt 1 delivered=false, attempt 2 delivered=true.
- Final regression run with latest code: all payment checks (60s scheduling verified without full wait), voucher release/reacquisition, all prior 596-request P0 tests passed. HTTP proxy forwarded 346/345 requests to the two instances.
- Test schema/data cleaned. The shutdown of embedded PG may log connection termination after successful tests; not a request failure.
- Max 8-attempt code path implemented but not exercised all the way to DEAD after repeated failures; Docker restart/fault-injection and real Windows/Nginx checks remain.
