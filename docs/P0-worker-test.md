# P0.3 Mock-game + Worker

## สรุปภาษาไทย / Thai reading guide

ทดสอบโหมด success, success-timeout และ fail. สำเร็จแล้ว timeout ต้องดู provider GET ไม่ POST ซ้ำ; ล้มเหลวแน่นอน 5 ครั้งเข้า DLQ และคืนเงิน; ผลไม่ชัดห้าม retry แบบเดา. ตั้ง FAIL_RATE/TIMEOUT_RATE/SUCCESS_BUT_TIMEOUT_RATE ก่อน recreate แล้วตรวจ printenv.

อ่านคำสั่ง PowerShell และผลทดสอบจริงด้านบน โดยไม่เปลี่ยนตัวเลขหรือหลักฐานเดิม. / Commands and observed evidence are preserved above.

Base e2bb17c, 2026-12-10.

## Install
Extract ZIP into repository root. Copy everything preserving path. New apps/mock-game is sibling of apps/api and apps/mock-pay, not inside apps/api. Migration 007 is new; do not edit migration 001–006. API dependencies unchanged.
Worker reuses apps/api Dockerfile, runs dist/worker.js; no separate apps/worker folder.
After copying:
```powershell
Test-Path .\apps\mock-game\Dockerfile
Test-Path .\apps\mock-game\server.mjs
Test-Path .\apps\api\migrations\007_fulfillment.sql
Test-Path .\apps\api\src\worker.ts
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
curl.exe -s http://localhost:8082/healthz
```
Expect four True; 80 unit tests, no failures; 8 running services (postgres, redis, api-1, api-2, proxy, mock-pay, mock-game, worker). API ready, both providers status=ok.

## Test
ONLY disposable empty development DB. Test script TRUNCATEs all test order/payment/job/provider data and restores stock/voucher, but checks empty baseline first; if failure leaves active/unknown order, no automatic destructive cleanup. Do not run alongside other users. Set environment BEFORE Node:
```powershell
$env:P0_TEST_CONFIRM = "DISPOSABLE_DATABASE"
$env:P0_TEST_DATABASE_URL = "postgres://inblack:inblack_dev_password@localhost:5433/inblack"
$env:P0_TEST_BASE_URL = "http://localhost:8080"
$env:P0_TEST_MOCK_URL = "http://localhost:8081"
$env:P0_TEST_GAME_URL = "http://localhost:8082"
$env:FAIL_RATE = "0"
$env:TIMEOUT_RATE = "0"
$env:SUCCESS_BUT_TIMEOUT_RATE = "0"
$env:LATENCY_MS = "0"
$env:WORKER_FULFILLMENT_ENABLED = "true"
docker compose up -d --force-recreate mock-game worker
$env:P0_TEST_WORKER_MODE = "success"
node apps/api/scripts/p0-worker.mjs
```
Expected: COMPLETED, 2 lines each exactly 1 success, duplicate payment no duplicate fulfillment, cleanup, ALL WORKER CHECKS PASSED.

Next case (provider commits grant but response is too late):
```powershell
$env:SUCCESS_BUT_TIMEOUT_RATE = "1"
docker compose up -d --force-recreate mock-game
$env:P0_TEST_WORKER_MODE = "success-timeout"
node apps/api/scripts/p0-worker.mjs
```
Expected: same result, COMPLETED with exactly one POST/success per SKU. This catches the duplicate topup bug.

Failure case:
```powershell
$env:SUCCESS_BUT_TIMEOUT_RATE = "0"
$env:FAIL_RATE = "1"
docker compose up -d --force-recreate mock-game
$env:P0_TEST_WORKER_MODE = "fail"
node apps/api/scripts/p0-worker.mjs
```
Expected: 5 attempts, DLQ, no granted item, signed refund, stock/voucher restored. Wait ~20–40s.
Optional timeout-without-grant:
```powershell
$env:FAIL_RATE = "0"
$env:TIMEOUT_RATE = "1"
docker compose up -d --force-recreate mock-game
$env:P0_TEST_WORKER_MODE = "timeout"
node apps/api/scripts/p0-worker.mjs
```
Expected same failure result (~30–50s).

## Regression
P0.2 expects order stays at PAID, whereas normal worker now advances immediately. Disable ONLY fulfillment for the regression, keep expiry/refund running.
```powershell
$env:FAIL_RATE = "0"
$env:TIMEOUT_RATE = "0"
$env:SUCCESS_BUT_TIMEOUT_RATE = "0"
$env:WORKER_FULFILLMENT_ENABLED = "false"
docker compose up -d --force-recreate mock-game worker
$env:P0_TEST_WAIT_DELAY = "0"
node apps/api/scripts/p0-payment.mjs
node apps/api/scripts/p0-concurrency.mjs
```
Expect ALL PAYMENT CHECKS PASSED, ALL P0 CHECKS PASSED. Delay scheduling checked (full 60s already tested in P0.2).
Restore normal worker:
```powershell
$env:WORKER_FULFILLMENT_ENABLED = "true"
docker compose up -d --force-recreate worker
docker compose ps
```
No need to truncate again. Do not leave worker paused.

## Diagnostic commands
```powershell
curl.exe -s http://localhost:8082/stats
docker compose logs --tail=100 worker mock-game
```
Stats map reference -> successful grant count. After script cleanup {} expected.
If test fails, send whole output. Do not commit/push or delete volume.

## Git
Only after Windows tests reviewed:
```powershell
git status --short
git diff --check
git add docker-compose.yml apps/api/migrations/007_fulfillment.sql apps/api/src/config.ts apps/api/src/server.ts apps/api/src/worker.ts apps/api/src/payments/background.ts apps/api/src/payments/process-payment.ts apps/api/src/fulfillment apps/api/scripts/p0-worker.mjs apps/mock-pay/server.mjs apps/mock-game docs/adr/005-fulfillment-uncertain-outcomes.md docs/P0-worker-test.md
git commit -m "feat(worker): reconcile game topups before retry and recover durable jobs"
git push origin main
```

## Actual assistant test results
- 80/80 unit tests via node --import tsx --test "src/**/*.test.ts" (workspace CLI uses restricted IPC); typecheck and build succeeded.
- PostgreSQL 16.16, 2 HTTP Fastify instances / round-robin test proxy, actual mock-pay and mock-game processes, separate actual Worker child process.
- success: both SKUs exactly 1 successful grant, no duplicate POST; duplicate payment event ignored.
- success-timeout: detected provider SUCCESS committed while job still DISPATCHING, sent actual SIGKILL to Worker, verified persisted DISPATCHING, restarted Worker; order COMPLETED with exactly one success per SKU. Second SKU also simulated success-with-timeout.
- fail and timeout-no-grant: actual 5 attempts each with no successful grant, DLQ + signed full refund and stock/voucher restored.
- Both P0.2 (delay scheduling mode) and P0.1 concurrency suites passed after switching worker fulfillment off for payment regression.
- ALL LOCAL WORKER + REGRESSION CHECKS PASSED; all test data cleaned.
- No Docker/Nginx in assistant environment, no Windows test yet. Permanent ambiguous 404 to 90s NEEDS_REVIEW and partial-success mixed fault are covered by policy/implementation but not end-to-end fault tested here. No real money or game services used. DB termination logs occurred at shutdown after successful tests.
