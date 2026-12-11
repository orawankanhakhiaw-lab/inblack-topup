# InBlack Top-Up — Submission summary / สรุปส่งมอบ
Candidate: อรวรรณ กัณหาเขียว · Full Stack Developer internship assignment · planned submission 12 Dec 2026 / 12 ธันวาคม 2569.

Repository: https://github.com/orawankanhakhiaw-lab/inblack-topup
Tested code: d21ee5a; final documentation revision and hosted CI: confirm after push.
Design: [Prototype 1](https://www.figma.com/proto/0yPKXrOpXoW0VYX6BA2iC5/EP01?node-id=27-2&t=N4p2DJ2TgM2IbvO9-1) · [Prototype 2](https://www.figma.com/proto/0yPKXrOpXoW0VYX6BA2iC5/EP01?node-id=27-774&t=N4p2DJ2TgM2IbvO9-1); see [design status](../design/README.md). Reviewer access pending.

## ภาษาไทย
ระบบเติมเกมจำลองที่มุ่งความถูกต้องของเงินและการทำงานเมื่อบริการล้มเหลว ลูกค้าเลือกสินค้า ตรวจราคาและส่วนลด จ่ายผ่าน mock gateway รับใบเสร็จผ่าน Mailpit และติดตามออเดอร์แบบ SSE หรือดูประวัติผ่าน OTP ผู้ดูแลมีสิทธิ์ตามบทบาท จัดการสินค้าและคูปอง คืนเงินและตรวจยอด CSV ได้ ระบบใช้ Next.js, Fastify/TypeScript, PostgreSQL, Redis, Nginx, Worker และ Docker Compose 10 services.

หลักการสำคัญ: จำนวนเงินเป็นสตางค์จำนวนเต็ม; Transaction จองสต็อกและสิทธิ์คูปอง; Idempotency ป้องกันสร้างออเดอร์ซ้ำ; HMAC ตรวจ webhook; Worker ตรวจผลผู้ให้บริการก่อน retry; กันคืนเงินเกิน; ใบเสร็จใช้ราคาที่ล็อกไว้.

ผลทดสอบ Windows 11 ธ.ค. 2569: Full Regression ผ่าน, ตรวจ image 6/6, cleanup 13/13; Worker recovery 4.188 วินาที; Lighthouse หน้าสินค้า 90/100/96/100, axe 16 ตัวอย่างไม่พบ violations. ดู [หลักฐาน](P4-final-evidence.md). ไม่ใช่ผล GitHub Actions ของ SHA ล่าสุด.

## English
A local game top-up platform demonstrating transactional correctness, asynchronous fulfillment and recovery. Customers browse, quote and pay through a simulated provider, receive receipts via Mailpit, track events with SSE and access My Orders through OTP. Role-based admins manage products/vouchers/accounts, explicitly authorize refunds and reconcile settlement CSVs. Stack: Next.js, Fastify/TypeScript, PostgreSQL, Redis, Nginx, worker and ten Compose services.

Financial safety relies on integer satang, atomic reservations, idempotency, signed callbacks, durable dispatch intent and provider reconciliation, refund balance reservation, and a receipt outbox with frozen amounts. Windows full regression completed successfully on 11 Dec 2026; six images verified, isolated cleanup 13/13. Product Lighthouse sample met all four targets. Hosted CI for the latest SHA remains unverified.

## Scope / ข้อจำกัด
- Full-page SSG/ISR not implemented: SSR retained for fresh nonce CSP. / ไม่ลดความปลอดภัยเพื่อทำ static rendering
- Figma separate; genuine Claude Design HTML/PDF missing unless owner adds it. / ไม่อ้างว่าเป็นผลงานจาก Claude Design
- SMTP delivery at least once under crash ambiguity; no universal exactly-once mailbox guarantee. / อีเมลอาจซ้ำในกรณีพิเศษ
- Mock providers, dev seed accounts and loopback HTTP only; not a real payment system. No public deploy, native app or Jaeger (bonuses). Manual accessibility and formal security/privacy certification not claimed.
- No grade or complete original-brief compliance claimed.

## Reviewer navigation / เส้นทางอ่าน
[Quick start](../README.md) • [Demo](DEMO.md) • [Architecture](../ARCHITECTURE.md) • [OpenAPI](../openapi.yaml) • [Runbook](../RUNBOOK.md) • [SEO](../SEO.md) • [ADR](adr/README.md) • [AI log](../AI_LOG.md) • [Checklist](FINAL-CHECKLIST.md) • [Release notes](RELEASE-NOTES.md)
