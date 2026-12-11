# P0.5 — Complete local Compose topology

## สรุปภาษาไทย / Thai reading guide

ทดสอบบริการ 10 ตัว ทั้ง project หลักและฐานข้อมูลใหม่ ตรวจ API 2 ตัวผ่าน Nginx, หน้า Next และ SMTP Mailpit. Windows host ยิง 500 คำขอพบ ECONNRESET สองครั้ง สาเหตุไม่ยืนยัน แต่รันใน Docker Network ผ่าน 100 ออเดอร์/400 ของหมด. ใช้ project แยกและไม่ลบ volume หลัก.

อ่านคำสั่ง PowerShell และผลทดสอบจริงด้านบน โดยไม่เปลี่ยนตัวเลขหรือหลักฐานเดิม. / Commands and observed evidence are preserved above.

Base commit: 27327f5. New web + mailpit, retaining the eight existing services.
The web is a read-only catalog scaffold, not checkout or tracking yet.
The Docker runtime is a non-root Next.js standalone server; all API calls
continue to use the same Nginx round-robin upstream. Server-side catalog
fetches use the internal proxy, and a failed API produces an explicit error.

## Main project (Windows PowerShell)
Extract patch ZIP in the existing repo root. Do not delete volumes.
Run each line separately, especially environment settings before Compose.

```powershell
cd D:\inblack-topup-step1\inblack-topup\apps\api
npm ci
npm test
npm run typecheck
cd ..\web
npm ci
npm run typecheck
npm run build
cd D:\inblack-topup-step1\inblack-topup
$env:FAIL_RATE = "0"; $env:TIMEOUT_RATE = "0"; $env:SUCCESS_BUT_TIMEOUT_RATE = "0"; $env:LATENCY_MS = "0"; $env:WORKER_FULFILLMENT_ENABLED = "true"
docker compose config --services
docker compose up -d --build
docker compose up -d --force-recreate proxy
docker compose ps
$env:P0_TEST_BASE_URL = "http://localhost:8080"; $env:P0_TEST_MAILPIT_URL = "http://localhost:8025"; $env:P0_TEST_SMTP_PORT = "1025"
node scripts/p0-compose-smoke.mjs
```

Expect 81 API unit tests pass, both typechecks pass, Web build succeeds,
10 services, both API replicas ready, live catalog and CSS, old API routes,
one synthetic Mailpit SMTP message, ALL COMPOSE SMOKE CHECKS PASSED.
Browse http://localhost:8080/ and http://localhost:8025/.
Mailpit is loopback-bound; no external email is sent. SMTP is available
inside Compose as mailpit:1025. OTP is not implemented yet.

## Fresh volumes without deleting the main database
Use a separate Compose project and separate host ports. Check the project
name has no existing containers or volumes first. If it does, pick a NEW
name and use that name consistently in all commands. Do not run down -v
on the main project.

```powershell
docker compose -p inblack-p05-clean ps -a
docker volume ls --filter "label=com.docker.compose.project=inblack-p05-clean"
$env:PROXY_HOST_PORT = "18080"; $env:POSTGRES_HOST_PORT = "15433"; $env:MOCK_PAY_HOST_PORT = "18081"; $env:MOCK_GAME_HOST_PORT = "18082"; $env:MAILPIT_WEB_HOST_PORT = "18025"; $env:MAILPIT_SMTP_HOST_PORT = "11025"
docker compose -p inblack-p05-clean up -d --build
docker compose -p inblack-p05-clean ps
$env:P0_TEST_BASE_URL = "http://localhost:18080"; $env:P0_TEST_MAILPIT_URL = "http://localhost:18025"; $env:P0_TEST_SMTP_PORT = "11025"
node scripts/p0-compose-smoke.mjs
docker compose -p inblack-p05-clean exec -T postgres psql -U inblack -d inblack -c "SELECT (SELECT count(*) FROM orders) AS orders, (SELECT count(*) FROM products) AS products, (SELECT stock FROM products WHERE sku='FLASH-SKIN-01') AS stock, (SELECT used_count FROM vouchers WHERE code='SAVE10') AS voucher;"
```

Expected 0 orders, 4 products, stock 100, voucher 0. The SMTP smoke message
does not affect PostgreSQL. For regressions against this fresh project only:

```powershell
$env:P0_TEST_DATABASE_URL = "postgres://inblack:inblack_dev_password@localhost:15433/inblack"; $env:P0_TEST_CONFIRM = "DISPOSABLE_DATABASE"; $env:P0_TEST_MOCK_URL = "http://localhost:18081"; $env:P0_TEST_GAME_URL = "http://localhost:18082"; $env:P0_TEST_WORKER_MODE = "success"
node apps/api/scripts/p0-refund.mjs
node apps/api/scripts/p0-worker.mjs
$env:WORKER_FULFILLMENT_ENABLED = "false"; $env:P0_TEST_WAIT_DELAY = "0"
docker compose -p inblack-p05-clean up -d --force-recreate worker
docker compose -p inblack-p05-clean exec -T worker printenv WORKER_FULFILLMENT_ENABLED
node apps/api/scripts/p0-payment.mjs
node apps/api/scripts/p0-concurrency.mjs
```

Expected ALL REFUND, WORKER, PAYMENT and P0 CHECKS PASSED.
Only run the regression suite on disposable data; scripts truncate test data.
Stop the isolated project (keep its volumes unless explicitly choosing to remove them).
Restore shell settings so future commands target main project.

```powershell
docker compose -p inblack-p05-clean down
Remove-Item Env:PROXY_HOST_PORT,Env:POSTGRES_HOST_PORT,Env:MOCK_PAY_HOST_PORT,Env:MOCK_GAME_HOST_PORT,Env:MAILPIT_WEB_HOST_PORT,Env:MAILPIT_SMTP_HOST_PORT
$env:WORKER_FULFILLMENT_ENABLED = "true"; $env:P0_TEST_BASE_URL = "http://localhost:8080"; $env:P0_TEST_DATABASE_URL = "postgres://inblack:inblack_dev_password@localhost:5433/inblack"; $env:P0_TEST_MOCK_URL = "http://localhost:8081"; $env:P0_TEST_GAME_URL = "http://localhost:8082"; $env:P0_TEST_MAILPIT_URL = "http://localhost:8025"; $env:P0_TEST_SMTP_PORT = "1025"
docker compose ps
git diff --check
git status --short
```

## Assistant testing and limitations
API unit tests, typecheck/build, fresh PG16 migrations and seed, Next.js production
build and standalone live catalog through a local HTTP proxy were tested.
All four refund, worker (success mode), payment (delay scheduled, not
waited), and concurrency regression scripts passed against the new local PG16.
Docker, Nginx, Redis readiness and actual Mailpit SMTP were not executable in
the assistant environment; the Windows checks above are required.

## Windows verification - 2026-12-10
- Main and clean Compose projects: all 10 services and smoke checks passed.
- Fresh DB: 0 orders, 4 products, stock 100, voucher usage 0.
- Refund, worker and payment regression passed.
- Windows host load test failed twice with ECONNRESET on port 18080.
- Same 500-request test inside Docker passed: 100 successful orders, 400 OUT_OF_STOCK, cleanup passed.
- Exact host networking cause remains unconfirmed.
