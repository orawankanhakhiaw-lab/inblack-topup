# Final submission checklist / รายการตรวจงานก่อนส่ง

Status as of 11 Dec 2026 / สถานะ ณ 11 ธ.ค. 2569: targeted Windows checks and P3.5 full regression passed; Actions #8 on 3a71ae2 green per developer screenshot. Later commits require new CI evidence. This is not a claim that every original requirement has been satisfied.
การทดสอบรายส่วนและ P3.5 ผ่านบน Windows; Actions #8 ผ่านบน 3a71ae2 ตามภาพผู้พัฒนา ยังไม่ถือว่าครบทุกข้อของโจทย์เดิม

| Area / หัวข้อ | Evidence / หลักฐาน | Status / สถานะ |
|---|---|---|
| Integer satang pricing, checksum, transitions / ราคาเลขจำนวนเต็ม | API unit tests 109/109 local; [pricing and state implementation](../apps/api/src/domain) | Tested / ผ่าน |
| No oversell or voucher overuse / ไม่ขายเกิน | [P0.1](P0-idempotency-test.md): 500 requests → 100 accepted, 400 OUT_OF_STOCK; SAVE10 10 uses | Targeted passed |
| Atomic idempotency / ไม่สร้างซ้ำ | [P0.1](P0-idempotency-test.md): 20 same keys → one order, identical bytes | Targeted passed |
| Signed payments, expiry / ลายเซ็นและหมดอายุ | [P0.2](P0-payment-test.md) | Targeted passed |
| No duplicate game fulfillment / ไม่เติมซ้ำ | [P0.3](P0-worker-test.md): provider success-timeout, retry/DLQ | Targeted passed; not a mathematical guarantee for every fault |
| No over-refund / ไม่คืนเกิน | [P0.4](P0-refund-test.md): concurrent balance reservation | Targeted passed |
| Ten-service Compose / บริการครบ | [P0.5](P0-compose-test.md): clean DB, SMTP, two API replicas | Targeted passed |
| Guest IDOR/rate limit, SSE / สิทธิ์และเรียลไทม์ | [P1.1](P1-tracking-test.md), [P1.2](P1-sse-test.md) | Targeted passed |
| Storefront, security / หน้าร้านและความปลอดภัย | [P1.3](P1-storefront-test.md), [P1.4](P1-security-test.md) | Targeted passed |
| OTP/My Orders / เข้าสู่ระบบลูกค้า | [P2.1](P2-otp-test.md) | Targeted passed |
| Metrics / ตัวชี้วัด | [P2.2](P2-metrics-test.md) | Targeted passed |
| Thai/English SEO / สองภาษา | [P2.4](P2-seo-test.md) | Targeted passed; SSR only |
| Admin roles, queries and retry / หลังบ้าน | [P3.1](P3-admin-test.md) | Targeted passed |
| Settlement / ตรวจยอด | [P3.2](P3-reconciliation-test.md): six discrepancy categories, read-only report | Targeted passed |
| Superadmin / จัดการระบบ | [P3.3](P3-management-test.md) | Targeted passed |
| Accessibility/Lighthouse / การเข้าถึง | [P3.4](P3-a11y-test.md): 16 Windows samples, zero violations, real scores | Automated sample only |
| Final integration/E2E + API contract / ทดสอบรวม | [P3.5](P3-final-test.md) | Windows P3.5 passed; CI #8 green on 3a71ae2 |
| GitHub CI | [.github workflow](../.github/workflows/ci.yml) | f5062a5 failed at image listing; 3a71ae2 #8 passed (owner screenshot, 5m 04s) |
| Design export / ไฟล์ออกแบบ | Claude Design HTML/PDF in design/ | Pending developer export |

## Required deliverables / ไฟล์ส่งงาน
- [README](../README.md), [ARCHITECTURE](../ARCHITECTURE.md), [RUNBOOK](../RUNBOOK.md), [SEO](../SEO.md), [AI_LOG](../AI_LOG.md), [OpenAPI 3.1](../openapi.yaml), [ADR index](adr/README.md) (12 numbered decisions).
- GitHub repository: preserve actual commit history. Check final `git status` and SHA; no real secrets, .env, node_modules, DB dumps or personal data.
- design/: export actual Claude Design material yourself; do not substitute invented design provenance.
- ก่อนส่งให้ตรวจว่าผู้รับเข้าถึง repository ได้ตามโจทย์ และแนบเฉพาะไฟล์หรือ URL ที่ต้องส่งจริง

## Limits / ข้อจำกัดที่ต้องแจ้ง
- Full-page SSG/ISR not implemented: dynamic SSR retained for request-specific nonce CSP and live data. See [SEO](../SEO.md).
- Jaeger distributed tracing, native app and public production deployment not implemented.
- Lighthouse lab samples are not real-user metrics or WCAG certification; Windows scores differ from local environment.
- Local demo seeded credentials, mock providers and loopback HTTP are not suitable for production or real money. No guarantee of disaster recovery or compliance.
- ไม่ปกปิดข้อจำกัดข้างต้นหรืออ้างคะแนนเต็มทั้งโจทย์โดยอาศัยเพียงจำนวนงานตามแผน

## P4 audit / ตรวจโจทย์ต้นฉบับ
See [P4.1 requirements audit](P4-requirements-audit.md) for outstanding mandatory gaps (reset route, crash evidence, log correlation, HSTS, design, SSG/ISR and product performance). Jaeger/native app/public deployment are optional bonuses.

- Test-only reset: implemented, local unit/type/spec/lint passed; isolated Windows test passed (1f57ff6), final CI pending. / ผ่าน Docker บน Windows แล้ว: [P4.2](P4-reset-test.md).

## Final sign-off / ตรวจครั้งสุดท้าย
- [ ] Full Windows `npm test` and clean isolated shutdown passed.
- [ ] Final commit pushed; GitHub Actions verified for same SHA.
- [ ] Real Claude Design export added and reviewed.
- [ ] Review AI_LOG for authentic corrections and be ready to explain invariants.
- [ ] Developer verifies repository access and sends application personally.

- [x] P4.3 targeted reliability on real Docker: actual kill/restart, exact provider attempt count, stored XSS, correlation and HSTS header. / ผ่าน Windows ไม่ใช่การรับรอง HTTPS

## P4.5 / รายการตรวจเพิ่มเติม
- [x] P4.3 Windows targeted reliability (9739067, 8345ms).
- [ ] Receipt actual Mailpit verification / ทดสอบใบเสร็จจริง
- [ ] Full-page SSG/ISR unresolved (nonce CSP retained) / ยังไม่ครบ
- [ ] New product Lighthouse threshold / ตรวจคะแนนใหม่
- [ ] Confirm Figma evidence meets brief format / ตรวจรูปแบบงานออกแบบ
See [P4.5](P4-remaining-test.md).
