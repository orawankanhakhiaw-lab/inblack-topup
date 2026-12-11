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
- Windows full regression on P3.5 before the CI fix: PASS — ALL CI CHECKS PASSED, 6 builds, cleanup 13/13. / ผ่านบน Windows ก่อนแก้ CI.
- Final live contract: runner reached ALL CI CHECKS PASSED after the contract stage; individual response-count log not supplied. / ชุดรวมผ่านหลังขั้น contract แต่ไม่ได้รับ log จำนวน response แยก.
- GitHub Actions f5062a5: failed at post-build image listing (No such image); fix verified by owner screenshot of Actions #8 on 3a71ae2 (green, 5m 04s). / ภาพจากผู้พัฒนายืนยัน Actions #8 ผ่านบน 3a71ae2.
- Claude Design export: pending developer's export.


## CI image inspection fix — 2026-12-11 / แก้การตรวจ Image ใน CI

- Evidence: GitHub Actions #7 on f5062a5 reached the final build step, then `docker compose images` returned `No such image: sha256:...`. An existing container referenced the reported image ID. The exact mechanism removing that image is not confirmed.
- หลักฐาน: GitHub Actions #7 มาถึงขั้น build สุดท้ายแล้ว แต่คำสั่งแสดง image ผ่าน container รายงานว่าไม่พบ image ID เดิม ยังไม่ยืนยันกลไกที่ทำให้ ID นั้นหายไป
- Fix: keep `docker compose build` and inspect all six current project-scoped tags with `docker image inspect --format '{{.Id}}' <project>-<service>:latest`. Existing containers may refer to older images. Any failed inspection still fails CI. All previous integration, E2E, build and cleanup commands remain intact except the image-listing command.
- วิธีแก้: ตรวจ tag ที่ build ล่าสุดโดยตรงทั้ง api-1, api-2, worker, mock-game, mock-pay, web ไม่อ้างอิง container เดิม ไม่ข้าม test หรือซ่อน error; ถ้าขาด image ใด CI ต้องล้มเหลว
- Local verification: `node --test scripts/verify-build-images.test.mjs` (2 tests, including a missing-image simulation for every service), syntax, lint, OpenAPI spec and diff checks pass. Docker is unavailable locally; these are simulated command tests, not a real build.
- ผลตรวจ workspace: ผ่าน test จำลอง 2 รายการ รวมกรณี image หายทีละตัวครบ 6 ตัว, syntax, lint, OpenAPI และ diff; ยังไม่ได้ทดสอบ Docker จริงใน workspace
- Run `npm test` on Windows, then push the fix and verify a green GitHub Actions run for the new SHA. / รันชุดรวมบน Windows และตรวจ Actions ของ commit ใหม่ก่อนสรุปว่าผ่าน

- P4.1 evidence update: the owner supplied the green Actions #8 screenshot for 3a71ae2, 5m 04s. Later commits need a new run. / ผู้พัฒนาส่งภาพ CI ผ่านจริงบน commit นี้ ต้องตรวจ commit ถัดไปอีกครั้ง.
