# P3.1 Admin console / queries / safe retry

## สรุปภาษาไทย / Thai reading guide

ทดสอบ RBAC, dashboard, list/filter/keyset, detail/audit, retry แบบปลอดภัยและคืนเงิน. Benchmark ฐานข้อมูลจำลอง 100,000 ออเดอร์บน Windows p95 37.02 ms ตามหลักฐานเดิม. ใช้ isolated project เท่านั้น ไม่ส่งคำสั่ง retry เมื่อผล provider ไม่ชัด.

อ่านคำสั่ง PowerShell และผลทดสอบจริงด้านบน โดยไม่เปลี่ยนตัวเลขหรือหลักฐานเดิม. / Commands and observed evidence are preserved above.

Local development only: http://localhost:8080/admin. Four seeded roles in README. Viewer: masked PII, read orders/dashboard, exact order-ID search; support+: full PII, audit and safe retry; finance+: refund; superadmin inherits finance. Catalog/voucher/admin management and reconciliation are separate remaining work. All admin API requests require Bearer except login. Browser keeps token only in memory and revokes on logout; reload requires login. No localStorage or URL token; existing customer cookie/CSRF remains unchanged. No admin production login hardening claimed.

## Test on Windows
From repo root:
```powershell
cd apps/api
npm ci
npm test
npm run typecheck
cd ../web
npm ci
npm run typecheck
$env:NEXT_TELEMETRY_DISABLED = "1"
npm run build
npx playwright install chromium
cd ../..
npm run contract:spec
node scripts/test-all.mjs --stack-only --admin-only
```
The targeted runner creates its own empty test project and uses alternate loopback ports 18080/18081/18082/15433/18025/11025. Ensure those ports are free. The worker is paused ONLY inside that project for synthetic mutation fixtures. The runner automatically destroys its isolated containers/volumes (never the primary stack). Do not run the mutation suite against another database. It performs TRUNCATE on disposable fixture tables.
After tests:
```powershell
docker compose up -d --build api-1 api-2 worker web
docker compose up -d --force-recreate proxy
curl.exe -s http://localhost:8080/readyz
node scripts/p1-security.mjs
```
Open /admin and log in with demo account. Main DB is not seeded with the 100k test records.

## Expected checks
- Signed-in four roles, unauthenticated rejection, viewer list/detail masking and restricted PII search; finance-only refund, support+ retry, logout revocation.
- Cursor page uses (created_at DESC,id DESC) at exact database microseconds, no OFFSET. Scope binds filters; new normally timestamped orders inserted above the cursor do not shift later pages. This is live keyset pagination, not an immutable snapshot if existing orders change filter membership.
- Filter status, inclusive dates in Asia/Bangkok and exact ID/email/UID (viewer ID only), bounded page size. p95 < 200ms target measured on 100,000 synthetic orders, 60 sequential HTTP requests (status filter, limit 50). Not a production load/SLA.
- Dashboard polling every 5 seconds: orders last minute, gross accepted payment events received today ICT (not net sales), outstanding orders, DLQ.
- Detail shows item snapshots, order timeline, webhook records, fulfillment jobs, mock-game attempts, audit; viewer does not receive raw reason/event ID or PII.
- Refund two-step confirmation, accepted only after explicitly confirmed. UI shows requested not confirmed, backend retains idempotency and balance reservation.
- Safe retry: only retained paid partial order with confirmed failure; no pending/refunded payment, no uncertain dispatch, no new successful line retry. Existing successful job unchanged; audit and order event committed together. Retry uses same worker advisory lock. Other cases return 409, require reconciliation; no administrator override.
- Browser noindex, logout, 320px overall layout (desktop table scrolls within its own region), viewer masking, finance confirmation.
- OpenAPI response schemas and CI coverage updated.

## Verification
Assistant: PostgreSQL 16.16 + Fastify + standalone Next.js + Chromium isolated local harness passed p95 4.10ms (60 sequential filtered requests); role/PII/cursor, safe retry/replay/audit, browser two-step refund and cleanup passed. Unit tests 102/102 (Node --import tsx), typecheck, production build, lint and OpenAPI validation passed. Retry fixture tested durable transaction, not a real provider call. Nginx/Docker Compose Windows verification pending. No real money.

## Windows verification - 2026-12-11
- All targeted admin checks passed.
- 100,000 orders, 60 sequential filtered HTTP requests, p95=37.02ms (target 200ms).
- RBAC, PII masking, cursor pagination, safe retry, two-step refund and audit passed.
- Browser 320px, security, metrics and Compose smoke passed.
- Isolated Compose cleanup passed 13/13.
