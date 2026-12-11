# P2.1 — Customer OTP and My Orders

## สรุปภาษาไทย / Thai reading guide

Mailpit รับ OTP จริงในระบบจำลอง; OTP hash, ใช้ครั้งเดียวแม้ส่งพร้อมกัน, หมดอายุ 5 นาที, พลาดห้าครั้งล็อก 15 นาที, resend ไม่หลบล็อก. Cookie/session ป้องกัน IDOR/CSRF, My Orders แสดงของตนพร้อม SSE, logout revoke และ 320px.

อ่านคำสั่ง PowerShell และผลทดสอบจริงด้านบน โดยไม่เปลี่ยนตัวเลขหรือหลักฐานเดิม. / Commands and observed evidence are preserved above.

Windows, from repository root (empty disposable test DB only). First npm ci in apps/api and apps/web, npm test/typecheck in API, npm run build in web, npx playwright install chromium if not installed. Rebuild API replicas, worker and web; recreate proxy. Use localhost as configured CUSTOMER_ORIGIN, default http://localhost:8080.

```powershell
docker compose up -d --build api-1 api-2 worker web mailpit
docker compose up -d --force-recreate proxy
curl.exe -s http://localhost:8080/readyz
$env:P0_TEST_BASE_URL = "http://localhost:8080"
$env:P0_TEST_MAILPIT_URL = "http://localhost:8025"
$env:P0_TEST_DATABASE_URL = "postgres://inblack:inblack_dev_password@localhost:5433/inblack"
$env:P2_TEST_CONFIRM = "DISPOSABLE_DATABASE"
node apps/web/scripts/p2-otp.mjs
Remove-Item Env:P2_TEST_CONFIRM -ErrorAction SilentlyContinue
```

Script requires zero existing orders, creates two unique test orders, uses Mailpit HTTP inbox to read codes. Advances expiry timestamps in isolated DB instead of waiting 5/15 minutes. On successful run cleans orders and only its OTP/session rows; if failed does not automatically truncate. Mailpit test emails remain local. Wait 60 seconds before repeat to avoid IP quotas.

Expected: SMTP, hash, concurrent one-time verification, cookie flags, IDOR on details/SSE, CSRF, logout revocation, expiry, failed attempts, lock/resend, browser 320px, tabs, live detail, reload, logout, cleanup, ALL OTP AND MY ORDERS CHECKS PASSED.

Local validation: API typecheck/build and 96 Node test cases; Next production build; isolated PostgreSQL 16, Redis 7, Nginx 1.27.5 and Chromium. SMTP captured by local test sink with Mailpit-compatible read API, not actual Mailpit container. Windows actual Mailpit verification pending. Existing storefront regression passed.

## Windows verification - 2026-12-10
- All 10 Compose services running and API ready.
- Migration 010 verified.
- Actual Mailpit SMTP, OTP security, My Orders, SSE, responsive browser and logout tests passed.
- Cleanup passed.
