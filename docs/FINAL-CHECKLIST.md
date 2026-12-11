# Final submission checklist / รายการตรวจงานก่อนส่ง

Status as of 11 Dec 2026 / สถานะ ณ 11 ธ.ค. 2569: P4.5 targeted and P4.6 full Windows regression passed (d21ee5a); Actions #8 on 3a71ae2 historical only. Latest hosted CI unverified. This is not a claim that every original requirement has been satisfied.
การทดสอบรายส่วนและ Full Regression P4.6 ผ่านบน Windows; Actions #8 เป็นหลักฐานเก่าเท่านั้น ยังไม่ถือว่าครบทุกข้อของโจทย์เดิม

| Area / หัวข้อ | Evidence / หลักฐาน | Status / สถานะ |
|---|---|---|
| Integer satang pricing, checksum, transitions / ราคาเลขจำนวนเต็ม | API unit tests 122/122 local P4.5; [pricing and state implementation](../apps/api/src/domain) | Tested / ผ่าน |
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
| Accessibility/Lighthouse / การเข้าถึง | [P3.4](P3-a11y-test.md): 16 Windows samples, zero violations, product 90/100/96/100 (P4.5) | Automated sample only |
| Final integration/E2E + API contract / ทดสอบรวม | [P3.5](P3-final-test.md) | Windows P4.6 passed; hosted latest SHA pending |
| GitHub CI | [.github workflow](../.github/workflows/ci.yml) | f5062a5 failed at image listing; 3a71ae2 #8 passed (owner screenshot, 5m 04s) |
| Design export / ไฟล์ออกแบบ | Claude Design HTML/PDF in design/ | Figma separate; genuine Claude Design export still missing |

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
See [P4.1 requirements audit](P4-requirements-audit.md) for historical requirement audit; latest status below. Jaeger/native app/public deployment are optional bonuses.

- Test-only reset: implemented, local unit/type/spec/lint passed; isolated Windows test passed (1f57ff6), final CI pending. / ผ่าน Docker บน Windows แล้ว: [P4.2](P4-reset-test.md).

## Final sign-off / ตรวจครั้งสุดท้าย
- [x] Full Windows `npm test` and clean isolated shutdown passed (6 images, 13 cleanup resources).
- [ ] Final commit pushed; GitHub Actions verified for same SHA.
- [ ] Real Claude Design export added and reviewed.
- [ ] Review AI_LOG for authentic corrections and be ready to explain invariants.
- [ ] Developer verifies repository access and sends application personally.

- [x] P4.3 targeted reliability on real Docker: actual kill/restart, exact provider attempt count, stored XSS, correlation and HSTS header. / ผ่าน Windows ไม่ใช่การรับรอง HTTPS

## P4.5 / รายการตรวจเพิ่มเติม
- [x] P4.3 Windows targeted reliability (9739067, 8345ms).
- [x] Receipt Mailpit suite completed (inferred from successful runner; individual lines not supplied) / ผ่านชุดรวม
- [ ] Full-page SSG/ISR unresolved (nonce CSP retained) / ยังไม่ครบ
- [x] Product Lighthouse threshold in one Windows run / 90/100/96/100
- [ ] Confirm Figma evidence meets brief format / ตรวจรูปแบบงานออกแบบ
See [P4.5](P4-remaining-test.md).


## Current requirements and submission gates / สถานะล่าสุด
| Requirement / ข้อกำหนด | Status / สถานะ |
|---|---|
| §3, §5.2 Receipt SMTP and frozen VAT | Tested via successful full runner; [evidence](P4-final-evidence.md) |
| §3, §5.4.2, §7 crash recovery and no repeat fulfillment | Targeted 4188ms, one provider attempt; no universal fault guarantee |
| §8.1 test-only reset | Tested; no development reset |
| §8.4 stored XSS, HSTS, PII | Tested samples; loopback HTTP is not TLS |
| §8.6 trace correlation | Tested; Jaeger bonus not implemented |
| §9.1/11 genuine Claude Design HTML/PDF | Missing; [design status](../design/README.md) |
| §9.2 full-page SSG/ISR | Partial, SSR retained |
| §9.3 product Lighthouse | Meets target in measured sample, manual accessibility review remains |
| §10 full Windows regression | Passed, image 6/6 and cleanup 13/13 |
| §10 hosted green CI final SHA | Pending verification |
| §11 docs and source history | Present; final access/share and genuine design pending |
| §12 bonuses | Jaeger, native app, public deploy not implemented |

- [x] Add both actual Figma prototype URLs / ใส่ลิงก์จริงทั้งสอง
- [ ] Verify reviewer access to both links / ตรวจสิทธิ์เข้าชม
- [ ] Check repository reviewer access; review tracked files/history for accidental secrets (not a certified scan).
- [ ] Smoke demo on main stack using disposable demo data; do not reset primary DB.
- [ ] Final push and verify exact SHA on Actions, then create release if desired.
- [ ] Fill actual final SHA/release and Figma URL in [HR draft](HR-SUBMISSION.md); send personally.
