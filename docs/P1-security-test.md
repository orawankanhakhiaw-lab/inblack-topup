# P1.4 Security hardening

## สรุปภาษาไทย / Thai reading guide

ทดสอบ CSP nonce ไม่ซ้ำ ไม่มี unsafe-inline/eval, headers หน้า/API/404, request ID และ problem response ปลอดภัย. Browser ปฏิเสธ inline script ไม่มี nonce; ตรวจ log canary ไม่รั่ว; พอร์ต local bind เฉพาะ loopback.

อ่านคำสั่ง PowerShell และผลทดสอบจริงด้านบน โดยไม่เปลี่ยนตัวเลขหรือหลักฐานเดิม. / Commands and observed evidence are preserved above.

Base: `f7836fd` (Windows P1.3 E2E and smoke passed). No schema or business state-machine changes.

## Changes
- Nginx: hide version (Server: nginx is acceptable), remove X-Powered-By, add nosniff, DENY, no-referrer, Permissions-Policy and CSP on all responses including errors. API CSP denies all content; Next document CSP is forwarded once, preserving its nonce. Existing XFF overwrite, round-robin and SSE buffering off retained.
- Next 16 proxy generates random per-response CSP nonce; request header passed to Next renderer for hydration scripts, response header sent to browser. Dynamic rendering (including tracking/404) and private/no-store; no unsafe-inline or unsafe-eval in production build. Next dev tooling only permits unsafe-eval and WebSocket in dev. No HSTS or upgrade-insecure-requests on localhost HTTP.
- API: headers and no-store by default except explicit public product cache; hijacked SSE gets explicit headers. Invalid JSON/schema response is generic; business machine-readable code preserved. Unknown SKU errors no longer echo raw user-supplied SKU. Error logs only safe SQLSTATE-like code, never error detail, stack, raw query or body.
- Access log only generated request ID, method, status, duration; API additionally route template. No request URL, query, IP, referrer or raw headers, token, email, game UID, idempotency keys. Worker log allowlist and provider error logs sanitized. Nginx critical errors may still include diagnostic data; review all logs before sharing. DB/audit/provider ledgers contain necessary data and are not log exports.
- Compose published ports (including dev Postgres and providers) bind loopback; API/worker/Redis not published. Mock game no longer receives payment HMAC secret. API/worker/mock providers refuse APP_ENV other than development/test. NODE_ENV=production means optimized Node build, not production environment.
- Existing P1.1 auth/rate limit, masked order response, P1.2 replay, P1.3 cart preserved. No claim of comprehensive penetration test. Demo credentials, shared DB, simulator unauthenticated top-up endpoints, admin login brute-force protection and production HTTPS/secret provisioning/rotation still require work before any public deployment; do not expose this stack on the Internet. No HSTS on HTTP localhost.
- CSP design follows Next.js official Content Security Policy nonce/dynamic rendering documentation: https://nextjs.org/docs/app/guides/content-security-policy and https://nextjs.org/docs/app/getting-started/proxy

## Windows PowerShell
From repository root, ensure APP_ENV=development and normal mock rates.
```powershell
cd apps/api
npm ci
npm test
npm run typecheck
cd ../web
npm ci
npm run typecheck
npm run build
cd ../..
$env:APP_ENV = "development"
$env:WORKER_FULFILLMENT_ENABLED = "true"
$env:FAIL_RATE = "0"
$env:TIMEOUT_RATE = "0"
$env:SUCCESS_BUT_TIMEOUT_RATE = "0"
$env:LATENCY_MS = "0"
docker compose up -d --build
docker compose up -d --force-recreate proxy
docker compose exec -T proxy nginx -t
docker compose ps
curl.exe -s http://localhost:8080/readyz
$env:P0_TEST_BASE_URL = "http://localhost:8080"
node scripts/p1-security.mjs
docker compose logs --since 10m proxy api-1 api-2 worker mock-pay mock-game 2>&1 | Select-String "P1_SECURITY_CANARY_20261210"
```
Expect ALL SECURITY HTTP CHECKS PASSED, nginx syntax ok, and no matching canary log lines.
The canary is synthetic, no order writes. The test also verifies status 403 for GET to the checkout proxy (only POST supported).
For e2e, ensure disposable DB baseline exactly empty (see docs/P1-storefront-test.md). The script checks this and truncates test rows only on success. Never against real orders.
```powershell
$env:P0_TEST_DATABASE_URL = "postgres://inblack:inblack_dev_password@localhost:5433/inblack"
$env:P0_TEST_MOCK_URL = "http://localhost:8081"
$env:P0_TEST_GAME_URL = "http://localhost:8082"
$env:P1_TEST_CONFIRM = "DISPOSABLE_DATABASE"
node apps/web/scripts/p1-storefront.mjs
$env:P1_SSE_MODE = "normal"
node apps/api/scripts/p1-sse.mjs
Remove-Item Env:P1_TEST_CONFIRM,Env:P1_SSE_MODE -ErrorAction SilentlyContinue
node scripts/p0-compose-smoke.mjs
git diff --check
git status
```
Expect browser blocks parser-inserted script without nonce, actual checkout and refund timeline pass, cleanup passes. If any fail, stop and inspect; no automatic destructive cleanup on failure.

## Local verification 2026-12-10
- 94/94 unit tests; API typecheck/build and Next typecheck/standalone production build passed.
- Nginx 1.27.5 compiled locally with actual configuration (only upstream addresses/listen port/log paths adapted to loopback); actual PostgreSQL 16.16, Redis 7.2.10, API replicas, worker and mock providers.
- HTTP security checks, synthetic canary absent in API/worker/provider/Nginx logs; browser CSP negative test and full storefront/refund live timeline passed.
- SSE normal (7ms) and Redis-down fallback (499ms) passed; admin refund concurrency, worker success, payment regressions and 500-request concurrency passed. Each suite reported cleanup passed.
- APP_ENV=production rejected before database connection. Docker/Windows still needs confirmation. Local API compiled JS bound to loopback due sandbox limitation; production source unchanged.
