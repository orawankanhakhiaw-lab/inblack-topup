# P4.2 — Test-only reset API / API ล้างข้อมูลทดสอบ

## Problem / ปัญหา
The assignment §8.1 requires POST /api/v1/_test/reset to restore the seed state only when APP_ENV=test. Development and any other mode must return 404. The previous scripts used direct SQL cleanup and did not implement this route.

โจทย์กำหนดให้กรรมการคืนระบบทดสอบสู่จุดเริ่มต้นด้วย API เดียว ไม่ใช่ล้าง Docker volume ด้วยมือ จึงต้องคืนสินค้า ราคา stock โค้ดส่วนลด และบัญชี admin ตาม seed รวมถึงลบออเดอร์และข้อมูลที่เกี่ยวข้อง แต่ห้ามนำ endpoint นี้ไปใช้กับข้อมูลจริง

## Design / การตัดสินใจ
- APP_ENV=test explicitly enables the route. Development does not register it (404); browser requests with Origin or Sec-Fetch-Site are denied (403). This is not a general authentication mechanism: **any non-browser client with network access to the isolated test API can reset it**. Compose published ports are loopback only. Never expose this test stack or reuse a main or real database. No undocumented token is required of the grader.
- ใช้ APP_ENV=test เป็นการเปิดโหมดทดสอบชั่วคราวและจำกัดเครือข่าย ไม่ใช่ระบบยืนยันตัวตน ห้ามเปิด test stack สู่ภายนอกและห้ามสลับ main stack เป็น test เพื่อล้างข้อมูล
- A separate pool holds a two-integer PostgreSQL advisory lock (184062901,1), distinct from business locks. Test-mode mutating API handlers, fulfillment/expiry/refund ticks and simulator POST/delivery work hold shared locks. Reset needs exclusive lock; tries for up to five seconds then 409 with Retry-After. Writes during exclusive reset get 503; background ticks skip. No changes to normal development work or business locking. Read-only requests/SSE are not held indefinitely; old streams/tokens lose authorization on reset. The gate is for cooperating test services, not arbitrary direct SQL or external clients acting after reset; use isolated test stack and sequential tests.
- Shared lock เหมือนกุญแจที่หลายคนใช้พร้อมกันได้ แต่ Reset ต้องได้กุญแจคนเดียว หากยังทำงานไม่เสร็จจะไม่ลบข้อมูลกลางคัน ใช้ pool แยกเพื่อไม่แย่ง connection ของงานธุรกิจ
- One SQL transaction truncates an explicit list of 19 tables, including mock provider ledger and pending callbacks, and runs the existing seed SQL. No CASCADE, no schema deletion, no migration history reset. Redis FLUSHDB clears the dedicated test database (tokens and rate limits). On Redis/SQL failure PostgreSQL rolls back; Redis and PostgreSQL are not a distributed atomic transaction, so a failure after Redis flush may still revoke test tokens. Mailpit historical emails and process metrics are not reset. No real money or secrets involved.
- SQL ใช้ TRUNCATE เฉพาะตารางที่ระบุ ไม่ลบ migration; คืน seed ใน transaction เดียว หาก Redis ล้มเหลว SQL rollback แต่ Redis กับ SQL ไม่ใช่ transaction เดียวกัน จึงต้องตรวจผลหลัง failure; Mailpit ไม่ถูกลบและตัวนับ metrics ของ process ไม่รีเซ็ต

## Test evidence / ผลตรวจจริง
- Workspace: API typecheck, lint and OpenAPI 3.1 validation (38 operations, 158 response schemas) passed. Node --import tsx --test 'src/**/*.test.ts' passed 116/116 (7 new unit tests). Standard npm test command invokes tsx CLI and was blocked by workspace IPC EPERM; equivalent Node loader test ran successfully. Docker unavailable; no live Docker/PG/Redis test run in this workspace.
- Workspace ตรวจ typecheck/lint/spec/Unit ผ่านจริง; Docker ไม่สามารถรันได้ ยังไม่อ้างว่าผ่าน integration หรือ GitHub Actions

## Run isolated verification / วิธีทดสอบบน Windows
Open PowerShell at repository root, Docker Desktop running. All alternate ports (18080, 18081, 18082, 15433, 18025, 11025) must be free. The runner constructs a fresh project and deletes its own volumes afterward. Do not manually set APP_ENV=test on the existing main stack.

```powershell
npm ci
npm ci --prefix apps/api
npm --prefix apps/api test
npm --prefix apps/api run typecheck
npm run contract:spec
node scripts/test-all.mjs --reset-only
```

Expected / ผลที่คาด (not yet observed on Docker):
- 116 API tests, zero failures; OpenAPI 38 operations / 158 response schemas.
- Browser denial, busy reset preserves rows; exclusive gate rejects API and simulator POST.
- Dirty seed (changed price, disabled admin), guest tracking token, idempotency key, game attempts, delayed payment ledger cleared; stock 100 and voucher usage 0; all operational tables empty; reusing the key creates new order; repeated reset restores baseline.
- ALL RESET CHECKS PASSED; ALL TARGETED RESET CHECKS PASSED and isolated shutdown.
- To verify disabled route in a rebuilt normal development stack, run `curl.exe -i -X POST http://localhost:8080/api/v1/_test/reset` only after confirming APP_ENV=development inside both API containers; expect HTTP 404. Do not issue this command on the main stack when configured as test.
- Full regression: `npm test` from root; includes targeted reset suite and live contract check of reset with 403/200. Then commit and push; verify Actions green for the exact new SHA.
