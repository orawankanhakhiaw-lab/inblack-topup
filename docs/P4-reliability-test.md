# P4.3 Reliability and security / ความทนทานและความปลอดภัย

## Why / ทำไปเพื่ออะไร
- A worker can die after the game provider has actually delivered a top-up, before receiving an HTTP reply. The durable DISPATCHING job must be reconciled by provider GET before another POST. / Worker อาจดับหลังเกมเติมสำเร็จ แต่ก่อนรับคำตอบ ระบบจึงเก็บเจตนาที่จะส่งไว้ใน PostgreSQL และตรวจผลเดิมก่อนส่งซ้ำ
- Trace ID connects order creation, payment webhook, worker and providers. It is a deterministic truncated SHA-256 of a namespaced order ID, not an authentication token or an OpenTelemetry trace. Do not treat this hash as anonymous against someone who already has the order ID. Logs contain neither raw UID, email nor payload. / ใช้รหัสเชื่อมเหตุการณ์เพื่อตามปัญหาข้ามบริการ ไม่ใช่รหัสเข้าถึงข้อมูล และไม่ได้เป็นการทำข้อมูลนิรนามโดยสมบูรณ์
- Stored XSS: malicious product names must remain plain text, not HTML elements. / ชื่อสินค้าที่ฝังคำสั่ง HTML ต้องแสดงเป็นข้อความ ไม่ใช่คำสั่งที่ทำงานจริง
- Nginx supplies HSTS max-age=31536000 on normal/error responses. Browsers ignore this header on HTTP; the demo is still loopback HTTP, not HTTPS deployment. / เพิ่มหัวข้อ HSTS แต่เบราว์เซอร์บังคับใช้เฉพาะ HTTPS ไม่ได้เปลี่ยนระบบจำลองเป็น HTTPS

## How to run / วิธีทดสอบ
From the repository root in PowerShell:
```powershell
npm ci
node scripts/test-all.mjs --reliability-only
```
This uses an isolated Compose project with dedicated ports and deletes only that project on exit. Do not run the inner reliability script against the main DB. / สร้างระบบทดสอบแยกและล้างเฉพาะระบบนั้น ห้ามนำสคริปต์ย่อยไปรันกับฐานข้อมูลหลัก

The test-only pause (25 seconds after submit) is explicitly rejected outside APP_ENV=test. It creates a deterministic opportunity to kill the worker while a game success is committed and the local job is still DISPATCHING. It defaults to zero and is restored before further tests. / ตัวหน่วงเฉพาะการทดสอบช่วยให้หยุด Worker ได้ตรงจุด ไม่เปิดใช้ใน development

Expected evidence (not yet observed in this workspace) / ผลที่คาดหวัง ยังไม่ได้ยืนยันในสภาพแวดล้อมนี้:
- Actual worker kill and restart; order reaches COMPLETED within 120 seconds after restart, one provider POST, no refund, exact timeline.
- HTML payload is text in legacy/Thai/English catalog and cart, product detail/JSON-LD, admin management and order detail; no injected image or alert.
- Same trace ID in all five log events; API request IDs present, no synthetic UID or malicious payload leaked.
- HSTS header, previous security and metrics regressions, reset and cleanup.
- ALL TARGETED RELIABILITY CHECKS PASSED.

## Evidence / ผลทดสอบ
Static checks and unit tests are separate from live integration. Docker unavailable in authoring workspace; real Docker kill, browser XSS, HSTS HTTP response and cross-service logs require Windows or GitHub CI execution. No claim of passing final CI or universal recovery SLA. / ยังต้องยืนยันการหยุดโปรเซสจริง การทดสอบเบราว์เซอร์ และ log ข้ามบริการบน Windows หรือ CI ก่อนปิดงาน

### Authoring verification / ผลตรวจในเครื่องจัดทำ
- PASS: 117 API unit tests; API and web typecheck; lint.
- PASS: OpenAPI 3.1, 38 operations, 158 response schemas; 2 image verification tests.
- PASS: JavaScript syntax and git diff check.
- PENDING: live targeted suite, full regression and final GitHub Actions.

### Worker exit polling fix / แก้จังหวะตรวจสถานะ Worker (2026-12-11)

Windows first attempt observed `running` immediately after `docker compose kill worker`, then reported `Exited (137)` in diagnostics. The original one-shot assertion raced with Docker's state update.
บน Windows การตรวจทันทีหลัง Kill ยังเห็น running แต่ log วินิจฉัยภายหลังรายงาน Exited (137) จึงแก้เฉพาะการรอให้สถานะปรากฏ ไม่ได้เปลี่ยนกลไกเติมเกม

- Poll every 250 ms (plus command duration), maximum 15 seconds; each Compose ps subprocess has a remaining-time timeout. / ตรวจซ้ำทุก 250 มิลลิวินาทีหลังคำสั่งเสร็จ ภายในกรอบ 15 วินาที
- Require State=exited and numeric ExitCode=137 before restarting; fail on other exit codes, multiple rows, invalid JSON or timeout. / ต้องยืนยันการหยุดด้วยรหัส 137 จริง ไม่ข้าม assertion
- Keep IN_PROGRESS, elapsed recovery under 120 seconds from before restart, one successful provider attempt, one job attempt, exact timeline, zero refund, XSS, trace and cleanup checks unchanged. / รักษาเกณฑ์เดิมทั้งหมด ไม่ขยายเวลา recovery

PowerShell from repo root, after applying the patch over the existing uncommitted P4.3 files:
```powershell
node --test apps/web/scripts/wait-worker-exit.test.mjs
node --check apps/web/scripts/p4-reliability.mjs
node scripts/test-all.mjs --reliability-only
git diff --check
git status
```

Authoring evidence / ผลตรวจจริง: six new polling unit tests passed (running→empty→exited 137, NDJSON, incorrect code, timeout, late exit, invalid/multiple rows); JS syntax and diff checks passed. These tests use simulated Compose output, not Docker. Live Docker/Windows and GitHub Actions remain pending. / ยังต้องรันบน Windows จริงก่อน Commit/Push
