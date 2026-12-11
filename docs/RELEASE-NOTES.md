# Release notes / บันทึกฉบับส่งมอบ — v1.0.0 candidate
Planned 12 Dec 2026 / 12 ธันวาคม 2569. Tag and release are not yet created. Tested code baseline d21ee5a.

## Included / สิ่งที่ส่งมอบ
- Transactional integer-satang pricing, stock/voucher constraints, idempotency, signed payment callbacks, expiry and late payment handling.
- Durable worker, retries/DLQ, provider reconciliation, refunds, guest/customer tracking and live SSE.
- TH/EN storefront, OTP, admin console RBAC, finance reconciliation, product/voucher/admin management.
- Prometheus metrics, security headers/CSP, privacy-safe traces, test-only reset, receipt outbox and targeted SEO fetch.
- Source, migrations, seed, ten-service Compose, OpenAPI 3.1, architecture, ADR, runbook, AI log and tests.
- ระบบจำลองครบเส้นทางหลัก ด้านลูกค้า หลังบ้าน ความถูกต้องของเงิน การติดตามสถานะ และเอกสารสองภาษา

## Verification / หลักฐาน
Windows full runner passed 2026-12-11, six images verified, cleanup 13/13; product Lighthouse 90/100/96/100; worker recovery 4.188 s. See [evidence](P4-final-evidence.md). Hosted latest SHA CI not yet independently verified.

## Known limits / ข้อจำกัด
Full-page SSG/ISR omitted to retain per-request nonce CSP; Separate Figma prototypes supplied ([design links](../design/README.md)); genuine Claude Design export not supplied; SMTP crash ambiguity; development/test only. Jaeger, native app and deployment optional and not implemented. / ไม่อ้างว่าครบโจทย์หรือพร้อม production

## Release instructions / วิธีสร้าง Release
After final documentation, Figma and access review, push and verify successful Actions for the exact final SHA. Create GitHub Release with tag v1.0.0 (or another unused tag) targeting that verified commit. Use these notes and add the observed run URL. Do not tag an unverified SHA or upload secrets/logs with PII. No release is published by this patch.
