# InBlack Top-Up Platform

Full Stack Developer internship assignment · ระบบเติมเกมจำลองที่เน้นความถูกต้องของธุรกรรมและการกู้คืนเมื่อระบบล้มเหลว

**Final release candidate / ฉบับเตรียมส่ง — 11 ธันวาคม 2569 (2026):** tested code baseline `d21ee5a`. Windows full regression finished with `ALL CI CHECKS PASSED`, six built image tags verified and isolated cleanup 13/13. Product mobile Lighthouse 90/100/96/100. GitHub Actions for this baseline and the final documentation commit are not independently verified; verify the exact SHA after push. Local demo only, no real payments or public deployment.

ระบบจำลองเติมเกมครบเส้นทางหลัก ตั้งแต่เลือกสินค้า จ่ายเงินจำลอง ส่งใบเสร็จ เติมเกม ติดตามออเดอร์ จนถึงคืนเงินและตรวจยอดหลังบ้าน ผลทดสอบรวมบน Windows ผ่านแล้ว; ยังมีข้อจำกัด SSG/ISR และงานออกแบบแยก ไม่อ้างว่าครบทุกข้อหรือพร้อมใช้งานจริง.

**Figma / งานออกแบบแยก:** [Prototype 1](https://www.figma.com/proto/0yPKXrOpXoW0VYX6BA2iC5/EP01?node-id=27-2&t=N4p2DJ2TgM2IbvO9-1) · [Prototype 2](https://www.figma.com/proto/0yPKXrOpXoW0VYX6BA2iC5/EP01?node-id=27-774&t=N4p2DJ2TgM2IbvO9-1) (reviewer access pending).

**Start here / เริ่มอ่าน:** [Submission summary](docs/SUBMISSION.md) · [Demo guide](docs/DEMO.md) · [Final checklist](docs/FINAL-CHECKLIST.md) · [Release notes](docs/RELEASE-NOTES.md) · [Test evidence](docs/P4-final-evidence.md) · [Design status](design/README.md).

## Quick start
ต้องมี Git, Docker Desktop/Compose v2; Node.js 22+ และ npm สำหรับรัน tests บน host (ทดสอบบน Windows/Node 24 ด้วย; Node 22.19+ สำหรับ Lighthouse)
```sh
git clone https://github.com/orawankanhakhiaw-lab/inblack-topup.git
cd inblack-topup
docker compose up -d --build
docker compose ps
curl http://localhost:8080/readyz
```
บน Windows ใช้ `curl.exe`. รอ web/postgres/redis healthy และทั้งสอง API ready; ถ้า recreate API/web/mock-pay ให้ recreate proxy ด้วย `docker compose up -d --force-recreate proxy` (DNS upstream ถูก resolve ตอน Nginx start).

| Service | URL/host port |
|---|---|
| Web / API (Nginx) | http://localhost:8080/ |
| Tracking | http://localhost:8080/track |
| API health / readiness | http://localhost:8080/healthz และ /readyz |
| Mock-pay | http://localhost:8081/ |
| Mock-game | http://localhost:8082/healthz |
| Mailpit | http://localhost:8025/ (SMTP 1025) |
| PostgreSQL | localhost:5433 |

Compose 10 services: postgres, redis, api-1, api-2, proxy, worker, mock-pay, mock-game, web, mailpit. API replicas ใช้ฐานข้อมูลและ Redis ร่วมกัน; API, worker และ Redis ไม่มี published port. Published ports ทั้งหมด bind 127.0.0.1. หยุดด้วย `docker compose stop` หรือ `docker compose down` โดยไม่ใช้ -v เพื่อรักษาข้อมูล.

ค่า default ใน [.env.example](.env.example) ใช้ได้ทันที (ไม่ต้องสร้าง .env); หากเปลี่ยนค่าสร้าง .env ที่ไม่ commit. APP_ENV รองรับ development/test เท่านั้น. NODE_ENV=production ของ image เป็น optimized build ไม่ได้แปลว่า production-ready.

## Demo flow
1. เปิดหน้าร้าน เพิ่มสินค้า เช่น 1,000 Diamonds x2; ใส่ SAVE10 เลือก Credit Card: ยอด 669.80 บาท (66,980 สตางค์).
2. กรอก Game UID เช่น UID-123 และอีเมลทดสอบที่ไม่ซ้ำ เช่น demo1@example.test. ยืนยันคำสั่งซื้อ; เก็บ order ID.
3. เลือกจำลองจ่ายสำเร็จ/failed/duplicate/delayed/wrong amount. ไม่มีข้อมูลบัตรหรือเงินจริง.
4. ดู timeline สดจน COMPLETED; กลับมาค้นหา /track ด้วยเลขออเดอร์และอีเมลเดียวกัน.
5. Admin login/refund ผ่านหน้า /admin หรือ API; ดู spec และ runbook. partial refund คงสถานะเดิม; full refund ต้องรอ signed callback จึงเป็น REFUNDED.

| สินค้า | ราคา (บาท) | ข้อจำกัดตั้งต้น |
|---|---:|---|
| DIAMOND-1000 | 349.00 | ไม่จำกัด |
| DIAMOND-5000 | 1,590.00 | ไม่จำกัด |
| MONTHLY-PASS | 179.00 | 1 ต่อออเดอร์ |
| FLASH-SKIN-01 | 99.00 | 100 ชิ้น; 2 ต่ออีเมล |

SAVE10 ลด 10% สูงสุด 50 บาท ขั้นต่ำ 200 บาท ใช้ได้ 10 ครั้งรวมและ 1 ต่ออีเมล; FLAT20 ลด 20 บาท ขั้นต่ำ 100 บาท ไม่จำกัดจำนวน. Quote ไม่จองสิทธิ์; create order ตรวจและจองจริงใน transaction.

### บัญชีทดสอบ (seed เท่านั้น ไม่ใช่ credentials จริง)
| Role | Email | Password demo | สิทธิ์ที่มีจริง |
|---|---|---|---|
| viewer | viewer@example.com | Viewer#2026-test | อ่านออเดอร์แบบ mask PII และ dashboard |
| support | support@example.com | Support#2026-test | + PII เต็ม, audit, safe retry |
| finance | finance@example.com | Finance#2026-test | + refund |
| superadmin | superadmin@example.com | Super#2026-test | สิทธิ์ finance; จัดการสินค้า โค้ดส่วนลด และบัญชีผู้ดูแล |

Admin UI: [http://localhost:8080/admin](http://localhost:8080/admin). Login: POST /api/v1/admin/login (JSON email/password) คืน Bearer token อายุ 8 ชั่วโมง; session hash อยู่ใน PostgreSQL. Guest track token อายุ 900 วินาที. ไม่ใส่ token ใน URL/log. Refund ใช้ Idempotency-Key, reason และ amount_satang; HTTP 202 ยังไม่ยืนยันคืนเงิน. [OpenAPI](openapi.yaml) อธิบาย schema/status/headers.

Customer: เปิด [My Orders](http://localhost:8080/my-orders), ขอ OTP แล้วอ่านอีเมลที่ [Mailpit](http://localhost:8025). รหัส 6 หลัก อายุ 5 นาที, ผิด 5 ครั้งล็อก 15 นาที; session cookie อายุ 24 ชั่วโมง, logout ลบ session ใน DB. ใช้ localhost ตาม CUSTOMER_ORIGIN (HTTP loopback demo เท่านั้น).

## Test-only reset / ล้างข้อมูลทดสอบ
POST /api/v1/_test/reset is registered only for APP_ENV=test; development returns 404. It deletes test data and restores the original seed, including products/vouchers/admins and mock provider records. Browser requests denied; shared advisory gate protects active mutations. Use only an isolated disposable project with dedicated PostgreSQL and Redis. Never switch the main stack to test mode to reset it. Windows targeted verified; details: [P4.2](docs/P4-reset-test.md).

## Automated tests (one command)

จาก root repository ติดตั้ง Node.js 22+ และ Docker Compose v2; รัน:

```sh
npm ci
npm test
```

สร้าง Compose project ใหม่ชื่อ inblack-ci-* พร้อม port แยก 18080/18081/18082/15433/18025/11025; ลบเฉพาะ test project/volumes ของรอบนั้นเมื่อจบ. ไม่แตะข้อมูล main stack. Lint → typecheck → unit → integration/concurrency/contract → E2E → build images. GitHub Actions ใช้ suite เดียวกัน. ดู [P2.3 CI](docs/P2-ci-test.md).

## Test (host PowerShell)
จาก root:
```powershell
cd apps/api
npm ci
npm test
npm run typecheck
cd ../web
npm ci
npm run typecheck
npm run build
npx playwright install chromium
cd ../..
node scripts/p0-compose-smoke.mjs
node scripts/p1-security.mjs
```
API baseline 100 unit tests ผ่านฝั่งผู้ช่วย; P1.4 HTTP/browser/SSE/Compose ผ่าน Windows ตาม log. ใช้สคริปต์ด้านล่างกับ **ฐานข้อมูลทดสอบว่างที่อนุญาตให้ล้างได้เท่านั้น**; ห้ามใช้กับข้อมูลจริง. แต่ละคู่มือระบุ env, baseline, การหยุด worker เฉพาะกรณี และ cleanup. อย่ารัน suites ที่ truncate พร้อมกัน. หากล้มเหลวให้ตรวจสอบก่อนล้างข้อมูล.

| หัวข้อ | วิธีทดสอบ |
|---|---|
| Stock/voucher/idempotency | [P0.1](docs/P0-idempotency-test.md) |
| Payment/late/refund auto | [P0.2](docs/P0-payment-test.md) |
| Worker/retry/timeout | [P0.3](docs/P0-worker-test.md) |
| Admin refund concurrency | [P0.4](docs/P0-refund-test.md) |
| Clean Compose / SMTP | [P0.5](docs/P0-compose-test.md) |
| Tracking / IDOR / rate limit | [P1.1](docs/P1-tracking-test.md) |
| SSE normal/Redis down | [P1.2](docs/P1-sse-test.md) |
| Playwright checkout/refund | [P1.3](docs/P1-storefront-test.md) |
| Headers / logs / CSP | [P1.4](docs/P1-security-test.md) |
| OTP / My Orders / cookie + CSRF | [P2.1](docs/P2-otp-test.md) |
| Prometheus metrics (read-only) | [P2.2](docs/P2-metrics-test.md) |
| Contract + automated CI | [P2.3](docs/P2-ci-test.md) |
| TH/EN + SEO | [P2.4](docs/P2-seo-test.md) |
| Admin and 100k benchmark | [P3.1](docs/P3-admin-test.md) |
| Reconciliation / ตรวจยอด | [P3.2](docs/P3-reconciliation-test.md) |
| Superadmin management / จัดการระบบ | [P3.3](docs/P3-management-test.md) |
| Lighthouse & Accessibility / ตรวจประสิทธิภาพและการเข้าถึง | [P3.4](docs/P3-a11y-test.md) |
| Final regression / ตรวจงานก่อนส่ง | [P3.5](docs/P3-final-test.md) |

หลักฐาน: 500 requests → 100 orders/400 OUT_OF_STOCK; 20 same key → 1 order; SAVE10 30 requests → 10 accepted; refund concurrent pending balance; timeout after game success ไม่มี POST ซ้ำ; P1.2 Windows SSE 72/67ms, Redis-down 464ms; P1.4 Windows SSE 44ms; E2E 320px/noindex/checkout/refund และ CSP pass. Clean Compose test ผ่าน; Windows host port 18080 concurrency เคย ECONNRESET สองครั้ง (สาเหตุยังไม่ยืนยัน), same test ใน Docker network ผ่าน. ไม่ใช่ benchmark/SLA production.

**P1.5 document validation:** OpenAPI 3.0.3 ผ่าน Swagger Parser; ครบ Fastify routes 12/12, 20 paths/21 operations รวม web health และ simulator routes. ตรวจ live status/content-type/schema และ SSE frame 20 ตัวอย่างจาก stack แยก ผ่านทั้งหมด; ยังไม่ใช่ exhaustive contract suite หรือ CI. ลิงก์สัมพัทธ์ในเอกสารและ git diff --check ผ่าน.

## Scope / submission checklist
| Requirement | สถานะ ณ checkpoint |
|---|---|
| Pricing integer satang, order checksum, state machine | Implemented + tested |
| Atomic stock/voucher, idempotency, signed webhooks, late payments | Implemented + tested |
| Durable worker, retry, DLQ, safe uncertain outcomes, refund/RBAC | Implemented + tested |
| 10-service Compose, Mailpit SMTP smoke, load balance/failover | Implemented + tested |
| Guest track, masking, rate limit, SSE/replay | Implemented + tested |
| Customer storefront + mock payment + tracking UI | Implemented + tested |
| Security headers/log allowlist/loopback-only | Implemented + tested |
| README/architecture/ADR/OpenAPI/runbook/SEO/AI log | Maintained through P4.6; OpenAPI 3.1.0 |
| OTP + My Orders / customer cookie sessions | Implemented + tested on Windows with actual Mailpit |
| Admin UI/list/filter/audit read/manual reconciliation | Implemented admin list/filter/detail/dashboard/audit/safe retry and refund UI; Windows p95 37.02 ms verified; superadmin management implemented and tested on Windows |
| Reconciliation report | Implemented CSV report, finance/superadmin and audit; tested on Windows; full regression passed |
| Prometheus /metrics | Implemented + tested on Windows with both API replicas |
| Contract tests / GitHub Actions | P4.6 full npm test passed on Windows; Actions #8 historical only; latest SHA pending |
| Jaeger / distributed tracing | Not implemented |
| TH/EN, SSG/ISR, hreflang, JSON-LD/OG, sitemap/robots | TH/EN + hreflang + JSON-LD/OG + sitemap/robots implemented; SSR retained (full-page SSG/ISR pending); tested on Windows |
| Lighthouse and automated accessibility | Local before/after measured; Windows 16 axe/320px samples passed; Lighthouse P4.5 home 88, product 90 performance; 100 accessibility/SEO; 96 best practices |
| Full WCAG certification, native mobile, public deploy | Not implemented |
| design/ Claude Design export (HTML/PDF) | Figma prototype links supplied; Claude Design export not supplied; see [design](design/README.md) |

## เอกสาร / Documentation
- [P4.1 requirements audit / ตรวจโจทย์ต้นฉบับ](docs/P4-requirements-audit.md)
- [Final submission checklist / รายการตรวจงานก่อนส่ง](docs/FINAL-CHECKLIST.md)
- [ARCHITECTURE.md](ARCHITECTURE.md): diagram, invariants, data flow
- [ADR index](docs/adr/README.md): technical decisions
- [openapi.yaml](openapi.yaml): implemented Fastify routes and local simulator contract
- [RUNBOOK.md](RUNBOOK.md): diagnostics, DLQ, refund, reconciliation
- [SEO.md](SEO.md): implemented SEO and gaps
- [AI_LOG.md](AI_LOG.md): AI use and verified corrections

**Production warning:** seeded test credentials, simulated providers, shared DB privileges, no TLS, no admin login rate limiting/OTP; cannot use for real payments. No secrets from real systems should enter repo. No public deploy is claimed.

### P4.3 — Reliability and security / กู้คืนงานและความปลอดภัย
See [P4.3 test instructions](docs/P4-reliability-test.md). Targeted suite: `node scripts/test-all.mjs --reliability-only`. Windows targeted passed (9739067); current final CI pending. / ผ่าน Windows แล้ว รอตรวจ CI ของ commit สุดท้าย

### P4.5 — Receipt and SEO / ใบเสร็จและ SEO
Durable bilingual receipt job and single-product SSR fetch implemented. Unit/lint/type/spec and web build passed; Windows targeted and full runner passed; product Lighthouse 90/100/96/100. Full-page SSG/ISR remains open to preserve nonce CSP. See [P4.5](docs/P4-remaining-test.md). / เพิ่มระบบใบเสร็จและลดข้อมูลที่ดึง ไม่รื้อ UI; ผ่านชุดทดสอบ Windows แล้ว

- Receipt / ใบเสร็จ: unique transactional receipt job, frozen prices and inclusive VAT; SMTP retry, not exactly-once mailbox delivery. See [P4.5](docs/P4-remaining-test.md).
