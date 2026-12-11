# AI usage log

เครื่องมือที่ใช้: ChatGPT (ออกแบบ/เขียนโค้ด ทดสอบ อธิบาย และจัดทำเอกสาร); Claude Design export ยังไม่รวมใน repo ณ checkpoint นี้.

### 2026-12-09 AI คาดว่า api ที่ถูก docker kill จะฟื้นเอง
- AI บอกว่า: ตั้ง `restart: unless-stopped` แล้ว api-1 ที่ถูก `docker kill` ต้องกลับมาเองภายในไม่กี่วินาที
- ผิดตรงไหน: ทดสอบจริงแล้ว api-1 ไม่กลับมาเลยเกิน 10 นาที (`docker compose ps` ไม่เห็น api-1)
- จับได้ด้วยวิธี: รันตามขั้นตอนทดสอบ `docker kill` แล้วส่งผล `docker compose ps` ให้ AI ดู
- แก้เป็น: ไม่พึ่ง restart policy; ปรับ nginx ให้ย้ายไป api ตัวที่เหลือภายใน ~1 วินาที และบันทึกใน README ว่ากรณี docker kill ต้องสั่งเปิดกลับเอง

### 2026-12-09 nginx แบ่งโหลดไม่สลับและค้างเมื่อ api ตัวหนึ่งตาย
- AI เขียนตั้งค่า nginx ที่ใช้ค่าเริ่มต้น โดยไม่ได้เตือนว่าแต่ละ worker นับคิวแยกกัน และ timeout ต่อ api เริ่มต้น 60 วินาที
- ผลจริง: ยิง 6 ครั้งได้ api-1 ล้วน, หลัง kill api-1 คำขอแรกค้างเกิน 15 วินาที
- จับได้ด้วยวิธี: ทดสอบแบบกรรมการ (ยิงซ้ำ, kill, ยิงอีก) และดูเวลาตอบ
- แก้เป็น: เพิ่ม `zone` และ `proxy_connect_timeout 1s` แล้วทดสอบซ้ำ ได้สลับสม่ำเสมอและช้าแค่ครั้งเดียว 1 วินาที

### 2026-12-10 การใช้ AI ใน P0.4
- เครื่องมือ: ChatGPT ช่วยออกแบบ migration 008, session/RBAC, การล็อกยอดคืนเงิน,
  signed callback, audit log, สคริปต์ทดสอบ และ ADR
- ตรวจด้วย unit tests 81 เคส, TypeScript และการยิง API สองตัวร่วมกับ PostgreSQL จริง
  และ mock services; ผู้พัฒนาจะตรวจ Docker/Windows ซ้ำก่อน commit
- กรณีที่ตรวจพบจากการทดสอบ P0.3 บน Windows: fail mode ได้ COMPLETED แทน REFUNDED
  เพราะตัวแปร environment ถูกตั้งหลัง recreate mock-game; ยืนยันด้วย printenv
  และตั้งตัวแปรก่อน recreate แล้วทดสอบทั้ง fail/success-timeout ใหม่จนผ่าน

### 2026-12-10 การใช้ AI ใน P0.5
- เครื่องมือ: ChatGPT ช่วยสร้างโครง Next.js App Router, Dockerfile standalone,
  เพิ่ม Mailpit และ Nginx routing, จัดทำ smoke test และคู่มือ clean-volume test
  แยก project/port โดยไม่ลบข้อมูลเดิม
- ตรวจด้วย API unit tests/typecheck/build, Web production build และฐานข้อมูล PG16 ใหม่
- ข้อจำกัด: ยังไม่ได้รัน Docker/Nginx/Mailpit จริงในสภาพแวดล้อม AI
  จึงต้องให้ผู้พัฒนาทดสอบบน Windows ก่อนยืนยัน P0.5

### 2026-12-10 การใช้ AI ใน P1.1
- ChatGPT ช่วยอ่านโจทย์ข้อ 8.1/8.4, ออกแบบ guest capability token, uniform 404,
  Redis sliding-window rate limiting, proxy trust boundary, masked DTO และชุดทดสอบ
- TypeScript พบว่า trustProxy แบบ number ไม่ตรง type ของ Fastify ที่ติดตั้ง
  จึงใช้ trust function ที่รับเฉพาะ hop แรก และทดสอบผ่าน proxy ที่เขียนทับ XFF
- ทดสอบ 87 unit tests และ integration ด้วย PostgreSQL 16 + Redis 7.2 จริง
  ผ่าน HTTP proxy สอง API; รอตรวจ Docker/Nginx บน Windows
- คืน README ที่ตัวอักษรไทยเพี้ยนจากการอ่าน encoding บน PowerShell ในรอบก่อน
  โดยรักษาผล P0.5 และข้อจำกัด ECONNRESET ตามหลักฐานเดิม

### 2026-12-10 การใช้ AI ใน P1.2
- ChatGPT ช่วยออกแบบ SSE + Redis Pub/Sub โดยใช้ order_events เป็น durable
  replay source, PostgreSQL trigger หลัง commit, worker notification bridge
  และ authorization/replay tests
- ตรวจ 91 tests, TypeScript/build; ใช้ PG16 และ Redis 7.2 จริง ทดสอบสอง API
  ผ่าน local round-robin proxy ทั้งโหมดปกติและหยุด Redis จริง
- สภาพแวดล้อม AI ไม่อนุญาตให้ Fastify enumerate network interfaces เมื่อ bind
  0.0.0.0 จึงรันเฉพาะ local build ที่ bind loopback; source สำหรับ Docker ไม่เปลี่ยน
- ข้อจำกัด: ยังต้องตรวจ Docker/Nginx และผลหลัง restart Redis บน Windows

### 2026-12-10 การใช้ AI ใน P1.3
- ChatGPT ช่วยเชื่อม Next.js storefront กับ API quote/create/tracking/SSE; ใช้ราคา integer satang
  จาก backend, stable idempotency key/body ขณะผลไม่แน่ชัด, token อยู่ใน memory เท่านั้น
- สร้าง CSS tokens และ responsive UI ของรอบนี้เอง ยังไม่ได้ใช้ Claude Design handoff;
  ต้องปรับให้ตรง design export ของผู้พัฒนาภายหลัง
- Typecheck/build ผ่าน; Playwright ทดสอบจริงกับ PG16, Redis7, API สองตัว, worker และ mock providers
  ผ่าน local HTTP proxy (ไม่ใช่ Docker/Nginx); Chromium ระบบขาด binary จึงใช้ bundled headless Chromium
- Browser ตรวจ lost-response retry, payment duplicate, live COMPLETED/REFUNDED, checksum,
  noindex และ 320px; ยังไม่ใช่ผล Lighthouse/WCAG audit หรือ Admin UI

### 2026-12-10 การใช้ AI ใน P1.4
- ตรวจพบ Fastify default request logging อาจมี raw URL/IP และ error serializer อาจมี PG detail;
  เปลี่ยนเป็น allowlist route/status/request ID, ตัด credential/PII จาก error และ log
- เพิ่ม Nginx headers รวม error response, CSP nonce ผ่าน Next Proxy, dynamic rendering,
  loopback-only ports และ fail-closed APP_ENV guard สำหรับ mock stack
- TypeScript พบ Fastify serializer contract ต้องมี type/message/stack;
  แก้โดยใช้ค่าคงที่ redacted แทน raw error (ไม่ cast ข้าม type)
- การทดสอบ CSP รอบแรกใช้ CDP evaluate แทรก script ซึ่งรันได้แม้มี CSP;
  เปลี่ยนเป็น parser-inserted script จาก HTML response เดิมพร้อม CSP header จริง จึงตรวจได้ถูกต้อง
- ไม่อ้างว่า production-ready; TLS, real secrets/provider, แยกสิทธิ์ DB และ admin login hardening ยังต้องทำ
- Local Nginx 1.27.5 + PG16 + Redis7 + Chromium: 94 unit tests, CSP/HTTP checks, checkout/refund SSE,
  normal/Redis-down replay, refund concurrency, worker/payment and 500 requests regression ผ่าน; canary ไม่ปรากฏใน logs.
  ทดสอบ local Nginx ด้วยการแทน upstream เป็น loopback เท่านั้น ยังต้องยืนยัน Docker บน Windows

### 2026-12-10 P1.5 — Audit เอกสารและหลักฐาน
- ChatGPT ตรวจ repository commit 4f3f676, routes/DTO/schema, migrations, Compose, ADR และผล Windows; เพิ่ม README, architecture, OpenAPI, runbook, SEO และ ADR ที่ขาด โดยไม่แก้ runtime.
- กรณีผู้พัฒนาจับความผิดพลาดเพิ่มเติม (นอกเหนือจาก Docker kill และ Nginx ด้านบน): P0.3 Windows fail-mode test รายงาน COMPLETED ไม่ใช่ REFUNDED; คำสั่งเดิมตั้ง FAIL_RATE หลัง recreate ทำให้ container ยังใช้ค่าเก่า. ผู้พัฒนาส่งผล assertion, printenv และ rerun หลังตั้ง env ก่อน recreate; ผ่าน fail-mode และ timeout-success. เป็นหลักฐานกรณีแก้คำแนะนำด้านลำดับคำสั่ง ไม่ใช่หลักฐานบั๊ก worker.
- กรณี git email ผิดรูปแบบมีระบุในบันทึกผู้พัฒนา Pasted text ข้อ 9 แต่ไม่มี transcript รายละเอียดใน repo นี้ จึงไม่สร้างรายละเอียดหรืออ้างผลที่ตรวจไม่ได้.
- Windows verification ที่ผู้พัฒนาส่งจริง: P1.2 normal 72/67ms, Redis-down 464ms; P1.3 Playwright และ Compose pass; P1.4 security/CSP/log canary (ไม่พบ), SSE 44ms, cleanup และ Compose pass; push 4f3f676. P0.5 Windows host ECONNRESET สองครั้ง ทดสอบใน Docker network ผ่าน ไม่ยืนยันว่าแก้ root cause แล้ว.
- เอกสารแยกสิ่งที่ยังไม่ได้ทำ (OTP, My Orders, Admin UI, reconciliation report, SEO/language/CI/Lighthouse, production, design export) จากผลทดสอบจริง. สเปกไม่ใช่การรับรอง contract test ครบทุก response.
- P1.5 validation: Swagger Parser ตรวจ OpenAPI 3.0.3 ผ่าน, ตรวจพบ Fastify routes ครบ 12/12,
  20 paths/21 operations เมื่อรวม web health และ simulator routes; เปรียบเทียบ status/content-type/schema
  จาก live stack 20 ตัวอย่าง (รวม SSE status frame, payment/refund, guest tracking) ผ่านทั้งหมด
  โดยใช้ PG16/Redis7/Nginx 1.27.5 และ compiled app จาก checkpoint P1.4 ในฐานข้อมูลชั่วคราวแยก.
  ไม่ใช่ exhaustive contract/CI suite; ไม่เปลี่ยน runtime หรือข้อมูลบนเครื่องผู้พัฒนา.

### 2026-12-10 P2.1 — Customer OTP / My Orders
- ChatGPT built migration 010, OTP HMAC/expiry/lock/resend/atomic consumption, customer cookie + CSRF, owner-only order list/detail/SSE, responsive My Orders UI, E2E script and docs against 8afa53b.
- Local API typecheck/build, 96 tests, Next build, dedicated two-API PG16/Redis7/Nginx/Chromium integration passed. SMTP sink compatible with Mailpit read API, not real Mailpit image; Windows verification pending. Existing guest storefront checkout/refund regression passed.
- No production deployment or external email delivery. Developer approved moving subsequent work earlier when checkpoints pass.

### 2026-12-10 P2.2 — Prometheus metrics
- P2.1 Windows actual Mailpit/Playwright all passed, commit 7619e7e pushed and clean. ChatGPT added bounded per-replica request histograms and PostgreSQL shared gauges, deterministic proxy scrape paths, read-only smoke and docs. No schema/data mutation in metrics.
- Local 100 tests, TypeScript and actual PostgreSQL/two Fastify HTTP instances with synthetic nonzero fixture + empty baseline, test proxy; no Docker/Nginx execution claimed for this checkpoint. Windows validation required.

### 2026-12-10 P2.3 — Contract and CI
- P2.2 Windows Nginx/metrics pass, commit d763b91 pushed. ChatGPT implemented root lint/spec checks, 44 HTTP response cases across 27/27 OpenAPI operations, isolated single-command Compose test runner and GitHub Actions.
- Local lint, OpenAPI 3.0.3 (99 response schemas), API/web typecheck, 100 unit tests and Next production build passed. Live contract cases passed using actual PostgreSQL 16, Fastify routes, Next, simulators and worker functions; local test proxy, Redis test stub, SMTP sink. This was not the full Docker CI run.
- Detected README Thai mojibake introduced in prior Windows PowerShell replacement; restored original Thai from P2.1 patch and retained latest verified status. Next standalone host build needed explicit web root after adding root lockfile; fixed and rebuilt.
- GitHub CI must still run green on final commit; do not claim success before observing it.

## 2026-12-10 — P2.4 localized storefront and SEO
- AI implemented localized Thai/English routes and labels with legacy routes retained, explicit language switching, canonical/hreflang, live Product/Offer JSON-LD, dynamic OG image, sitemap and robots, plus read-only HTTP and Playwright regression checks in CI.
- Decision: preserve request-specific nonce CSP and live SSR instead of falsely claiming SSG/ISR or relaxing script permissions. No public deployment or Lighthouse score claimed.
- Windows verification pending.

## 2026-12-11 — P3.1 Admin dashboard
- Implemented indexed keyset pagination, viewer masking and search restrictions, live dashboard, detail/audit/webhook/game history, in-memory admin session/logout, conservative manual retry and two-step refund. Added isolated 100k benchmark and API/browser tests.
- Recovered README Thai text corrupted by Windows PowerShell encoding; UTF-8 BOM retained.
- Actual local DB/Fastify/Next/Chromium verification passed; Windows Compose pending. No claim of superadmin management CRUD or reconciliation.

## 2026-12-11 — P3.2 Reconciliation
AI assisted implementation, tests, API specification and bilingual documentation. Actual local PostgreSQL and Chromium passed; Windows Compose and full provider contract remain pending.
AI ช่วยเขียนระบบตรวจยอด ทดสอบและอธิบายสองภาษา ผลทดสอบฐานข้อมูลและ browser ใน workspace ผ่าน ยังรอผล Docker Compose และ contract ทั้งระบบบน Windows.

## 2026-12-11 — P3.3 Superadmin management
AI implemented the versioned management endpoints, audit and UI and tested actual PostgreSQL/Chromium. Conservative reservation policy remains fixed for existing records. Windows verification pending.
AI ช่วยสร้าง API, UI และ audit พร้อมทดสอบ DB/browser จริง เลือกไม่เปลี่ยนรูปแบบการจองเดิมเพื่อป้องกันยอดผิด ยังรอ Windows.

## 2026-12-11 — P3.4 Lighthouse and accessibility
AI ran actual Lighthouse/axe before and after on a local production build. Corrected label-content mismatch, keyboard skip and focus, heading/landmark semantics. 16 post-change samples had zero selected axe violations; Lighthouse 98/100 and 100/100 performance. Windows and manual WCAG audit pending.
AI วัดจริงก่อนและหลัง แก้ชื่อปุ่ม ลำดับการเข้าถึงและ focus รวมทั้ง semantic heading/landmark ตรวจอัตโนมัติ 16 ชุดผ่าน รอผล Windows และการตรวจ WCAG ด้วยตนเอง.

## 2026-12-11 — P3.5 final verification
- AI identified an outdated OpenAPI 3.0.3 specification and converted nullable schemas to JSON Schema 2020-12 union types under OpenAPI 3.1.0; no API business logic changed. Swagger Parser and Ajv 2020 compiled 153 response schemas across 37 operations; lint, API/web typecheck, 109 unit tests and Next.js production build passed locally.
- AI corrected stale documentation about reconciliation and P3.4 Windows results. Actual Windows audit: sixteen axe samples with zero violations; Lighthouse performance 76 (TH home), 87 (EN product); both accessibility and SEO 100.
- Full Docker regression and GitHub Actions of final revision are not yet observed. Do not use targeted tests as proof of the full suite. Claude Design export remains the developer's responsibility.
- AI ช่วยแก้สัญญา API จาก 3.0.3 เป็น 3.1.0 โดยไม่เปลี่ยน logic ธุรกิจ ตรวจ schema 153 รายการใน 37 operations และ unit test 109 รายการผ่านใน workspace. แก้เอกสารสถานะที่ล้าสมัยและบันทึกคะแนน Windows ตามจริง ยังไม่อ้างผล full regression หรือ GitHub Actions จนกว่าจะตรวจยืนยัน และผู้พัฒนาต้อง export Claude Design เอง.


## 2026-12-11 — GitHub Actions image inspection correction / แก้ CI

AI previously appended `docker compose images` after a rebuild. Windows passed, but the developer's GitHub Actions #7 log for f5062a5 showed a missing image ID referenced by an existing container. AI replaced that listing with strict inspection of six current project-scoped image tags after the unchanged build; no earlier test was removed. Added simulated positive and negative tests. Root cause of old image removal is not confirmed; remote fix has not yet been verified.

AI เคยเพิ่มคำสั่งแสดง image ผ่าน Docker Compose หลัง build ซ้ำ แม้ Windows ผ่าน แต่ผู้พัฒนาพบ Log GitHub Actions #7 ระบุว่า image ID ของ container เดิมไม่พบ จึงแก้ให้ตรวจ tag ใหม่ครบ 6 รายการโดยตรงและเพิ่ม test จำลองกรณีหาย ไม่ข้ามการทดสอบเดิม ยังไม่ยืนยันสาเหตุที่ image เดิมหายและยังไม่อ้างว่า CI ผ่าน

## 2026-12-11 — P4.1 requirements audit / ตรวจเทียบโจทย์
- AI reviewed the original ten-page brief and baseline source at 3a71ae2, mapped requirements to prior test evidence, identified missing reset endpoint, cross-service correlation and other partial requirements, and distinguished optional bonuses. / AI ช่วยตรวจโจทย์จริง 10 หน้า เทียบโค้ด หลักฐาน และจัดลำดับงานที่เหลือ ไม่อ้างว่าทดสอบใหม่
- Developer supplied screenshot of Actions #8 green for 3a71ae2 (5m 04s). Updated stale README/checklist statements; no new application code or test result claimed. See docs/P4-requirements-audit.md. / อ้างผล CI จากภาพจริงของผู้พัฒนา ไม่สร้างกรณี AI ผิดเพิ่มเติมขึ้นเอง

## 2026-12-11 — P4.2 test-only reset / API ล้างข้อมูลทดสอบ
- AI implemented explicit test-mode route, shared/exclusive advisory gate across cooperating mutators, isolated SQL reseed and Redis flush; documented that test-mode access is network-scoped, not authentication, and SQL/Redis are not atomically distributed. / AI ช่วยเพิ่ม endpoint พร้อมประตูล็อกข้าม service และข้อจำกัดการล้างสองระบบ
- Typecheck/lint/OpenAPI (38 operations, 158 schemas) and 116 API cases passed in workspace using Node loader because tsx CLI IPC returned EPERM. Docker unavailable; new target and full CI not verified until developer runs them. / บันทึกผลจริง ไม่อ้างผล Docker หรือ CI ล่วงหน้า

## P4.3 — 2026-12-11 / การกู้คืน Worker และความปลอดภัย
AI added a test-only bounded pause, a real container kill/restart test, product-name XSS browser checks, a stable order correlation ID, and HSTS header. Existing suites remain in the runner. / AI เพิ่มชุดทดสอบการหยุด Worker จริงและตรวจว่าไม่เติมซ้ำ เพิ่มรหัสเชื่อม log พร้อมตรวจการแสดง HTML เป็นข้อความ โดยไม่ลดความเข้มงวดของ CSP
Limitation / ข้อจำกัด: Docker unavailable in authoring workspace; Windows/CI results pending. HSTS on loopback HTTP is not TLS enforcement.

## P4.5 — 2026-12-11
Added transactional receipt outbox and focused product fetch; retained nonce SSR and UI. Local checks/build passed; no real Docker or Lighthouse result claimed. / เพิ่มงานใบเสร็จแบบ durable และลดการดึงข้อมูล คง CSP เดิม ไม่อ้างผล Docker ที่ยังไม่ได้รัน

## P4.6 — 2026-12-11 / เตรียมส่งงาน
AI reviewed exact baseline d21ee5a, actual runner/workflow and developer-supplied Windows tail. Corrected stale receipt/Lighthouse/full regression status; distinguished successful local runner from hosted Actions, and Figma from required Claude Design provenance. Documentation-only patch; no new live tests or remote publication claimed. / AI ตรวจโค้ดจริงและ Log ล่าสุด แก้สถานะเอกสารตามหลักฐาน ไม่เปลี่ยนระบบหรือ UI ไม่อ้างผล CI ล่าสุดที่ยังไม่ได้ตรวจ ผู้พัฒนาต้องตรวจสิทธิ์และส่งงานเอง
