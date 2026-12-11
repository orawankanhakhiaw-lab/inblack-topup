# P1.2 — SSE, Redis Pub/Sub, durable replay

## สรุปภาษาไทย / Thai reading guide

ตรวจสิทธิ์ SSE และ cursor, ส่ง event ข้าม replica, reconnect ด้วย Last-Event-ID และ seq ต่อเนื่อง. ปิด Redis แล้ว guest fail closed แต่ admin อ่าน DB fallback ได้; เปิด Redis คืนและตรวจ subscriber 2 ตัว.

อ่านคำสั่ง PowerShell และผลทดสอบจริงด้านบน โดยไม่เปลี่ยนตัวเลขหรือหลักฐานเดิม. / Commands and observed evidence are preserved above.

Base commit: 892fea4. Extract patch into repository root. Migration 009 is
additive; do not edit migrations 001–008 or delete Docker volumes.
Rebuild both API containers AND worker. Nginx buffering is already disabled.

## Run on Windows PowerShell
Run each line separately; run only on a disposable local development stack.
Close other tabs/processes that actively call the proxy during the cross-replica test.

```powershell
cd D:\inblack-topup-step1\inblack-topup\apps\api
npm ci
npm test
npm run typecheck
cd D:\inblack-topup-step1\inblack-topup
$env:FAIL_RATE = "0"; $env:TIMEOUT_RATE = "0"; $env:SUCCESS_BUT_TIMEOUT_RATE = "0"; $env:LATENCY_MS = "0"; $env:WORKER_FULFILLMENT_ENABLED = "true"
docker compose up -d --build api-1 api-2 worker
docker compose up -d --force-recreate proxy
docker compose ps
curl.exe -s http://localhost:8080/readyz
docker compose exec -T worker printenv WORKER_FULFILLMENT_ENABLED
docker compose exec -T redis redis-cli PUBSUB NUMSUB inblack:order-events
```

Expected: 91 unit tests, successful typecheck, API ready, worker true, two
Redis subscribers (allow a few seconds after startup). Verify test baseline:
```powershell
docker compose exec -T postgres psql -U inblack -d inblack -c "SELECT (SELECT count(*) FROM orders) AS orders, (SELECT count(*) FROM idempotency_keys) AS keys, (SELECT count(*) FROM mock_game.attempts) AS game, (SELECT count(*) FROM mock_pay.ledger) AS ledger, (SELECT stock FROM products WHERE sku='FLASH-SKIN-01') AS stock, (SELECT used_count FROM vouchers WHERE code='SAVE10') AS voucher;"
```
Expected 0,0,0,0,100,0. Stop if nonempty. Test creates two orders and truncates
order-related tables only after success. It leaves data for inspection on
failure. Do not run alongside other users.

```powershell
$env:P0_TEST_BASE_URL = "http://localhost:8080"; $env:P0_TEST_DATABASE_URL = "postgres://inblack:inblack_dev_password@localhost:5433/inblack"; $env:P1_TEST_CONFIRM = "DISPOSABLE_DATABASE"; $env:P1_SSE_MODE = "normal"
node apps/api/scripts/p1-sse.mjs
```

Expected SSE IDOR and cursor checks pass; cross-replica response under 2000ms;
cursor replay from seq 2 gives seq 3–5 exactly; duplicated webhook produces no
new event; cleanup pass; ALL SSE CHECKS PASSED (normal).
Synthetic signed webhook is used to deterministically target the opposite API;
the actual worker fulfills through mock-game.

## Redis outage test
Only on the disposable stack, after normal mode passes. Redis outage is
intentional and /readyz will temporarily return 503. Do not stop PostgreSQL.
```powershell
docker compose stop redis
$env:P1_SSE_MODE = "redis-down"
node apps/api/scripts/p1-sse.mjs
docker compose start redis
```
Always restart Redis even if the test fails. Expected tracking 503, valid admin
SSE receives PAYMENT_FAILED within 2 seconds through DB fallback, replay and
duplicate-event checks pass, cleanup pass, ALL SSE CHECKS PASSED (redis-down).

After restarting Redis, wait for both replicas and subscriber reconnect:
```powershell
curl.exe -s http://localhost:8080/readyz
docker compose exec -T redis redis-cli PUBSUB NUMSUB inblack:order-events
$env:P1_SSE_MODE = "normal"
node apps/api/scripts/p1-sse.mjs
Remove-Item Env:P1_TEST_CONFIRM,Env:P1_SSE_MODE -ErrorAction SilentlyContinue
$env:P0_TEST_MAILPIT_URL = "http://localhost:8025"; $env:P0_TEST_SMTP_PORT = "1025"
node scripts/p0-compose-smoke.mjs
git diff --check
git status --short
```
If rate-limited by previous guest lookup, wait 60s before creating new test
orders. Do not repeatedly rerun a failed script with residual orders.

## Assistant-side evidence
87 prior + 4 SSE tests = 91 pass. Typecheck and build pass.
Real PostgreSQL 16.16, Redis 7.2.10, two Fastify server processes and local
round-robin HTTP proxy: normal cross-replica update 9ms, 5 observed Redis
notifications, Redis stopped: admin fallback 496ms, guest tracking 503,
ordered replay and duplicate checks passed. Redis restarted and tracking and
P0 refund/worker success/payment/concurrency regression all passed.
The local environment does not have Docker/Nginx. Local test bound Fastify
to loopback because the sandbox disallows network-interface enumeration
(the delivered source remains 0.0.0.0 for Docker). Windows tests are pending.
