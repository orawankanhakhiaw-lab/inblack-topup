# P3.5 — Final verification / ทดสอบรวมก่อนส่ง

## Scope / ขอบเขต
Review the actual final revision derived from commit 86c40e1; no new business functionality is introduced. OpenAPI 3.1.0 and JSON Schema 2020-12 replace legacy nullable syntax; the request/response behavior remains unchanged. Final verification must exercise the combined system, not just earlier targeted runs.

ตรวจทั้งระบบจากฐาน commit 86c40e1 ไม่เพิ่มกฎธุรกิจใหม่ ปรับ OpenAPI ให้เป็น 3.1.0 และตรวจด้วย JSON Schema 2020-12 โดยคงพฤติกรรม API เดิม การทดสอบรายส่วนที่ผ่านแล้วไม่ใช่หลักฐานว่าชุดรวมล่าสุดผ่าน

## Local evidence / ผลที่ตรวจแล้วใน workspace
- Swagger Parser + Ajv 2020: 37 operations, 153 response schemas compiled.
- Lint, API and web typecheck passed.
- API unit tests 109/109 passed. Next.js production build passed.
- Docker unavailable in this workspace; final live contract, Docker image build and entire regression await Windows. GitHub Actions final run not verified.

## Windows final gate / ขั้นตอนบน Windows
Open PowerShell at the repository root. Ensure Docker Desktop is running and alternate ports 18080,18081,18082,15433,18025,11025 are unused.
เปิด PowerShell ที่ root ให้ Docker Desktop ทำงาน และไม่ใช้ port ทดสอบซ้ำกับ project อื่น

```powershell
git diff --check
npm ci
npm run contract:spec
npm test
```

Expected / ผลที่คาด:
- OpenAPI 3.1.0, 37 operations, 153 response schemas.
- Lint, typecheck, 109 API tests; fresh Compose stack.
- 500 request test, idempotency, stock/voucher, payment, worker success/timeout/failure, refund, tracking, SSE normal/down, contract tests covering all 37 operations with selected response statuses.
- Browser checkout, OTP, localization, admin, reconciliation, management and axe checks.
- Six app images build, `ALL CI CHECKS PASSED`, then isolated cleanup.
- หากคำสั่งใดล้มเหลว ให้เก็บ log ตั้งแต่ PASS สุดท้ายและ error แรก ไม่แก้ข้อมูลจริงหรือข้ามการทดสอบเพื่อให้ผลเป็นสีเขียว

The runner creates its own named project and disposes only its own resources. Never run destructive test scripts against real data. It checks occupied alternate ports before startup.

## CI / ตรวจ GitHub Actions
After committing and pushing, open https://github.com/orawankanhakhiaw-lab/inblack-topup/actions and inspect the run for the exact final SHA. A green earlier commit does not prove the latest is green. Record the run URL and result; if unavailable or queued, say so.
หลัง push ตรวจที่ Actions เลือก commit เดียวกับงานที่ส่ง บันทึกลิงก์และผลจริง หากยังไม่มีผลให้ระบุว่ายังไม่ยืนยัน

## Evidence to record / หลักฐานที่ต้องเพิ่มหลังรัน
- Windows full regression: pending.
- Final live contract: pending.
- GitHub Actions final SHA/run URL: pending.
- Claude Design export: pending developer's export.
