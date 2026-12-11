# P4.5 — SEO, receipt and remaining requirements / SEO ใบเสร็จ และข้อกำหนดที่เหลือ

Baseline: `9739067`. Original brief §3, §5.2, §9.2–9.3. No redesign: Figma work remains separate.
ยึดโจทย์เดิมและโค้ดจริง ไม่เปลี่ยนหน้าตาเว็บ เนื่องจากเจ้าของกำลังออกแบบ Figma แยกเอง

## Required first / ข้อบังคับก่อนโบนัส

| Requirement / ข้อกำหนด | Status / สถานะ |
|---|---|
| Payment receipt via Mailpit, inclusive VAT | Implemented; unit tested, real SMTP integration pending / เพิ่มแล้ว รอทดสอบ SMTP จริง |
| Home/catalog full-page SSG/ISR | Open: SSR retained for fresh CSP nonce / ยังไม่ครบ ไม่ลดความปลอดภัย |
| Mobile product Lighthouse ≥90 performance, ≥95 accessibility and best practices, 100 SEO | Prior Windows product 87/100/96/100; new isolated measurement pending / ยังไม่ยืนยันเป้าหมาย Performance |
| Genuine design evidence | Owner's Figma separate; confirm original deliverable format / ยังต้องเทียบรูปแบบที่โจทย์กำหนด |
| Final full regression and same-SHA CI | Pending / รอผลจริง |
| Jaeger, native app, public deployment | Optional, deferred / โบนัส ยังไม่ทำ |

## Receipt / ใบเสร็จ
A verified payment moving to PAID inserts a unique receipt job in the same PostgreSQL transaction. The worker leases due jobs with SKIP LOCKED, delivers bilingual plain text via configured SMTP and records SENT. Duplicate webhook cannot enqueue a second logical receipt. The email uses frozen order items and monetary fields, including inclusive VAT, not current catalog prices. Failed or wrong-amount payments do not enqueue. No backfill of historic orders. No UID in the receipt, no raw recipient/body in application logs. Invalid single-mailbox addresses are DEAD; SMTP failures retry (up to eight attempts), with a 60-second lease and bounded backoff. SMTP acceptance and database commit are not atomic: a crash in between can replay an email with the same Message-ID; mailbox exactly-once is NOT guaranteed. This is a demo payment receipt, not a tax invoice or refund credit note.

เมื่อ webhook ที่ตรวจลายเซ็นแล้วทำให้ออเดอร์เข้า PAID ระบบจะสร้างงานส่งใบเสร็จใน transaction เดียวกัน เลขออเดอร์เป็น primary key จึงไม่สร้างงานซ้ำ จากนั้น Worker ส่งอีเมลผ่าน SMTP และบันทึก SENT ใช้ราคา ชื่อสินค้า ส่วนลด ค่าธรรมเนียมและ VAT ที่ล็อกไว้ตั้งแต่สั่งซื้อ ไม่ใช้ราคาปัจจุบัน ไม่สร้างงานเมื่อจ่ายล้มเหลวหรือยอดผิด ไม่ส่งย้อนหลังออเดอร์เก่า และไม่ใส่ UID ในใบเสร็จ ระบบลองใหม่ได้ไม่เกิน 8 ครั้ง หาก Worker ตายหลัง SMTP รับอีเมลแต่ก่อนบันทึก SENT อาจได้รับซ้ำแม้ Message-ID เดิม จึงไม่รับประกันการส่งถึงกล่องจดหมายเพียงครั้งเดียว ไม่ใช่ใบกำกับภาษีจริง

Inspect only / ตรวจสอบอย่างเดียว:
```powershell
docker compose exec -T postgres psql -U inblack -d inblack -c "SELECT state, count(*) FROM receipt_jobs GROUP BY state;"
```

## SEO and performance / SEO และความเร็ว
Next.js nonce CSP requires dynamic rendering: each HTML response carries its own nonce, including framework and JSON-LD scripts. Full-page static HTML reuse would either reuse a nonce or break the policy. Keep no-store and SSR, including private routes. No unsafe-inline/eval, no shared HTML caching and no weakening of XSS tests. Product detail and OG now fetch a single slug rather than the full catalog; React request-scoped cache shares one detail fetch between metadata and body. No change to layout, route URLs, checkout or live stock. This reduces unnecessary data transfer; does not prove a Lighthouse score or implement SSG/ISR.
Official explanation: https://nextjs.org/docs/app/guides/content-security-policy

Nonce ต้องสุ่มใหม่ทุก response จึงไม่สามารถนำ HTML เต็มหน้าที่สร้างไว้ล่วงหน้ามาใช้ซ้ำได้อย่างปลอดภัยเมื่อใช้กลไกเดิม เรายังคง SSR และ no-store ไม่เปิด unsafe-inline/eval หน้า Product และ OG ดึงเฉพาะสินค้าที่ต้องการ ไม่ดึงรายการทั้งหมด และแชร์ข้อมูลระหว่าง metadata กับเนื้อหาเฉพาะ request เดียว ไม่เปลี่ยน UI และไม่อ้างว่า SSG/ISR สำเร็จหรือคะแนนเพิ่มขึ้นแล้ว

## Actual local evidence / ผลทดสอบที่ทำจริง
- API unit: 122 passed; helper units: 8 passed; lint, API and web typecheck, OpenAPI 3.1 contract (38 operations, 158 schemas), Next.js production build passed.
- No Docker/PostgreSQL binaries in this workspace. Actual Mailpit, signed webhook, recovery, full integration and fresh Lighthouse are not verified here. Local Next server startup encountered OS network-interface permission error. No new score claimed.
- Prior P4.3 Windows evidence: worker exited 137; recovery 8345ms, one provider attempt and no refund; XSS and correlated trace passed (owner transcript; commit 9739067).
- Prior P3 Windows product scores: performance 87, accessibility 100, best practices 96, SEO 100. Home 76/100/96/100. These are historical, not new P4.5 results.

## Windows / วิธีทดสอบจริง
Extract the ZIP into repository root at 9739067. Keep Docker Desktop running. Target creates its own isolated Compose volumes, runs reset, receipt, SEO, reliability and accessibility/Lighthouse tests, then removes only those isolated volumes. Existing full suite remains available and now includes receipt.
```powershell
cd D:\inblack-topup-step1\inblack-topup
git log -1 --oneline
git status --short
npm ci
node scripts/test-all.mjs --remaining-only
```
Expected output includes ALL RECEIPT CHECKS PASSED, ALL SEO AND LOCALIZATION CHECKS PASSED, ALL RELIABILITY CHECKS PASSED, Lighthouse scores and ALL TARGETED REMAINING CHECKS PASSED. The last line is not a performance-threshold guarantee. Check product scores separately; if below target, record actual score and keep gap open.
Run full `npm test` before final release and verify GitHub Actions for final SHA only after push.

## Windows verification / ผล Windows — 2026-12-11
See [final evidence](P4-final-evidence.md). Targeted and full runner completed successfully; the receipt and SEO scripts are required steps in both. Product 90/100/96/100 meets the four targets for this sample. Full-page SSG/ISR remains unresolved. / ผ่านชุดทดสอบจริงตาม Log ผู้พัฒนา คะแนนหน้าสินค้าถึงเป้าหมาย แต่ยังไม่ทำ SSG/ISR เต็มหน้า
