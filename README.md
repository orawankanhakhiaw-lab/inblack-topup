# InBlack Top-Up Platform

## วิธีรัน (development)
```sh
docker compose up --build
```
- Web: http://localhost:8080/
- API health: http://localhost:8080/healthz และ http://localhost:8080/readyz
- Mock-pay: http://localhost:8081/
- Mock-game: http://localhost:8082/
- Mailpit UI: http://localhost:8025/ (SMTP port 1025)
- PostgreSQL host port 5433

Compose มี postgres, redis, api-1, api-2, proxy, worker, mock-pay, mock-game,
web และ mailpit. Web เรียก API ผ่าน proxy; API ทั้งสองใช้ฐานข้อมูลเดียวกัน.
รหัสผ่าน/secret ตั้งต้นเป็นค่า development เท่านั้น ไม่ใช่ระบบเงินจริง.
พอร์ตที่เผยแพร่ bind 127.0.0.1 เท่านั้น; APP_ENV รองรับ development/test; ห้ามเปิด stack นี้สู่ Internet.

## สถานะงาน
- [x] ระบบธุรกรรมหลัก P0.1–P0.4 (ผ่าน Windows regression tests)
- [x] โครง Next.js App Router และ Mailpit ใน Compose
- [x] ยืนยัน Compose 10 services, SMTP และ clean-volume test บน Windows (P0.5); concurrency ผ่านภายใน Docker Network (Windows host port 18080 พบ ECONNRESET สองครั้ง ยังไม่ทราบสาเหตุ)
- [x] เพิ่ม guest order tracking API, IDOR protection และ Redis rate limiting (ผ่านการทดสอบบน Windows และ push 892fea4)
- [x] เพิ่ม SSE + Redis Pub/Sub และ replay (ผ่าน Windows normal/Redis down/recovery และ push 1d755db)
- [x] Customer Storefront, checkout, mock payment, tracking UI (Playwright และ Compose ผ่าน Windows; push f7836fd)
- [x] P1.4 Security headers, nonce CSP, safe logs และ localhost-only demo (รอ Windows verification)
- [ ] OTP, Admin UI, reconciliation report, SEO/TH-EN, production deployment hardening และเอกสารส่งงานฉบับเต็ม

ขั้นตอนทดสอบ: [P0.5 Compose](docs/P0-compose-test.md)

ขั้นตอนทดสอบ: [P1.1 Order tracking](docs/P1-tracking-test.md)

ขั้นตอนทดสอบ: [P1.2 SSE](docs/P1-sse-test.md)

ขั้นตอนทดสอบ: [P1.3 Customer Storefront](docs/P1-storefront-test.md)

ขั้นตอนทดสอบ: [P1.4 Security](docs/P1-security-test.md)
