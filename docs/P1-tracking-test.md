# P1.1 Order tracking + IDOR + enumeration protection

## สรุปภาษาไทย / Thai reading guide

ตรวจค้นหาด้วยเลขออเดอร์+อีเมลที่ normalize, mask PII, รูปแบบ 404 เดียวและ timing floor, ปิด IDOR. จำกัด 5 ครั้ง/ออเดอร์/นาที และ 10 ครั้ง/IP/นาทีร่วมกันทั้ง replica; ปลอม XFF ไม่หลบ limit.

อ่านคำสั่ง PowerShell และผลทดสอบจริงด้านบน โดยไม่เปลี่ยนตัวเลขหรือหลักฐานเดิม. / Commands and observed evidence are preserved above.

Base: 7868d35. Extract patch into repository root. No migrations/new dependencies.
Requires Redis and both API replicas.

## Endpoints
POST /api/v1/orders/track
```json
{"order_id":"ORD-2587965432159-229","email":"alice@example.test"}
```
Correct pair: 200 order snapshot, masked email/UID, status/badge, totals (integer
satang), items, public timeline, tracking_token, token_type Bearer, expires_in 900.
A wrong pair/unknown or malformed ID: 404 ORDER_NOT_FOUND (same message and
minimum lookup duration). Incorrect body shape: 400. 429 with Retry-After when
either rate limit reached. Redis unavailable: 503.

GET /api/v1/orders/{id}: Authorization: Bearer TRACKING_TOKEN (scoped to one
order), or existing active admin bearer token. Correct: 200; other/unknown
order, missing/invalid/expired credential: 404. All views send no-store.
Never put token in URL. OTP customer account sessions and SSE are later tasks.

## Windows PowerShell
Run each line separately. Rebuild both APIs; recreate proxy to apply XFF config
and refresh upstream addresses.
```powershell
cd D:\inblack-topup-step1\inblack-topup\apps\api
npm ci
npm test
npm run typecheck
cd D:\inblack-topup-step1\inblack-topup
docker compose up -d --build api-1 api-2
docker compose up -d --force-recreate proxy
curl.exe -s http://localhost:8080/readyz
docker compose ps
```
Expected 87 tests, typecheck successful, both API containers running and ready.

Run integration script ONLY on empty disposable local database. Previous P0
scripts reset this development stack, but verify first:
```powershell
docker compose exec -T postgres psql -U inblack -d inblack -c "SELECT (SELECT count(*) FROM orders) AS orders, (SELECT count(*) FROM idempotency_keys) AS keys, (SELECT stock FROM products WHERE sku='FLASH-SKIN-01') AS stock, (SELECT used_count FROM vouchers WHERE code='SAVE10') AS voucher;"
```
Expected 0,0,100,0. If non-empty, do not run against this database; use a new
isolated Compose project and use corresponding host ports. The script checks
baseline, then truncates test tables on success; on failure it leaves data
for inspection. No Redis FLUSHDB. Rate keys expire within 60 seconds, tokens
within 15 minutes. Do not repeatedly run within a minute.
```powershell
$env:P0_TEST_BASE_URL = "http://localhost:8080"; $env:P0_TEST_DATABASE_URL = "postgres://inblack:inblack_dev_password@localhost:5433/inblack"; $env:P1_TEST_CONFIRM = "DISPOSABLE_DATABASE"
node apps/api/scripts/p1-tracking.mjs
Remove-Item Env:P1_TEST_CONFIRM -ErrorAction SilentlyContinue
```
Expected:
```
PASS guest lookup, normalized email/id, masked PII, uniform 404 and timing floor
PASS guest A/B IDOR blocked, missing/invalid token 404, viewer authorized but PII masked
PASS 5 attempts per order per minute, shared across replicas
PASS 10 attempts per IP per minute, spoofed XFF cannot evade limit, Retry-After present
CLEANUP PASS; tracking tokens and rate keys expire automatically
ALL TRACKING CHECKS PASSED
```

Regression smoke:
```powershell
$env:P0_TEST_MAILPIT_URL = "http://localhost:8025"; $env:P0_TEST_SMTP_PORT = "1025"
node scripts/p0-compose-smoke.mjs
git diff --check
git status --short
```
The complete P0 regression was also run by the assistant using two Fastify
replicas, PostgreSQL 16, Redis 7.2 and a local HTTP proxy. Actual Nginx and
Docker Desktop must be verified on Windows.
