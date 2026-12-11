# P1.3 Customer storefront

## สรุปภาษาไทย / Thai reading guide

ตรวจ catalog/product, quote เป็นสตางค์ตรง backend, lost response retry ได้หนึ่งออเดอร์, duplicate mock payment, timeline SSE ถึง COMPLETED และคืนเงินผ่าน admin. ตรวจ checksum, re-lookup, noindex และหน้า 320px.

อ่านคำสั่ง PowerShell และผลทดสอบจริงด้านบน โดยไม่เปลี่ยนตัวเลขหรือหลักฐานเดิม. / Commands and observed evidence are preserved above.

Base: `1d755db`. ไม่มี migration หรือการแก้กฎธุรกิจ Backend

## ขอบเขต
- หน้า / แสดงสินค้าและตะกร้า; /products/[slug] แสดงรายละเอียดและสต็อกสดทุก 5 วินาที
- ราคา checkout เรียก quote ทุกครั้งที่รายการ/โค้ด/วิธีจ่ายเปลี่ยน (debounce 250ms + abort stale requests); ไม่คำนวณส่วนลด/fee/VAT เอง
- Game UID, email, quantity checks; Backend ตัดสินสิทธิ์จริงเมื่อ create order
- คำขอสร้างออเดอร์ใช้ Idempotency-Key และ body เดิมเมื่อผลไม่ทราบแน่ชัด; ล็อกการแก้ตะกร้าระหว่างนั้น
- Mock payment (เฉพาะ development) ผ่าน Nginx POST /mock-pay/checkout; ไม่เปิด refund/settlement ผ่าน path นี้
- Tracking /track noindex,nofollow, ตรวจ checksum ฝั่ง browser, masked PII, fetch SSE bearer header และ Last-Event-ID, deduplicate seq + reconnect backoff, aria-live
- Light/dark ตาม OS, keyboard focus, reduced motion, responsive 320px
- Cart, credential และ retry context อยู่ใน memory ของหน้าเท่านั้น; ไม่เก็บ PII/token ใน storage/URL. อย่า reload ขณะผล create ไม่แน่ชัด (มี beforeunload warning); หลังสร้างสำเร็จให้เก็บเลขออเดอร์เพื่อกลับมาค้นหาด้วยอีเมล. การนำทาง/รีโหลดทำให้ตะกร้าหาย
- ยังไม่ทำ TH/EN /th /en, SSG/ISR, hreflang, JSON-LD, OG image, sitemap/robots, OTP, My Orders, admin UI, Lighthouse/WCAG audit และ design export (ต้องทำต่อแยกตามลำดับ). /track มี noindex แล้ว; หน้า catalog SSR dynamic เพื่อข้อมูลสดในรอบนี้

## Windows (PowerShell) จาก repo root
```powershell
cd apps/web
npm ci
npm run typecheck
npm run build
npx playwright install chromium
cd ../..
docker compose up -d --build
docker compose up -d --force-recreate proxy
docker compose ps
curl.exe -s http://localhost:8080/readyz
docker compose exec -T worker printenv WORKER_FULFILLMENT_ENABLED
docker compose exec -T mock-game printenv FAIL_RATE TIMEOUT_RATE SUCCESS_BUT_TIMEOUT_RATE
```
Worker ต้อง true และ rates ทั้งสาม 0; ตั้ง env ก่อน recreate หากไม่ตรง.
ทดสอบ E2E **เฉพาะ disposable DB ที่ว่าง**; สคริปต์ตรวจ baseline และล้างข้อมูลทดสอบเมื่อผ่านเท่านั้น
(หาก fail ให้ inspect ก่อน ห้าม truncate โดยไม่ตรวจ):
```powershell
$env:P0_TEST_BASE_URL = "http://localhost:8080"
$env:P0_TEST_DATABASE_URL = "postgres://inblack:inblack_dev_password@localhost:5433/inblack"
$env:P1_TEST_CONFIRM = "DISPOSABLE_DATABASE"
node apps/web/scripts/p1-storefront.mjs
Remove-Item Env:P1_TEST_CONFIRM -ErrorAction SilentlyContinue
node scripts/p0-compose-smoke.mjs
git diff --check
git status
```
ติดตั้ง dependencies ใน apps/api ด้วย npm ci หากยังไม่มี pg.
คาดหวัง ALL STOREFRONT CHECKS PASSED และ CLEANUP PASS.
สคริปต์สร้างออเดอร์จริงใน DB ทดสอบ, จำลอง response หายหลัง commit ผ่าน Playwright route, จ่าย webhook ซ้ำ, รับ SSE, refund ผ่าน admin API, ตรวจ guest lookup + checksum + 320px + noindex.
ไม่ใช่การทดสอบ Admin UI (ยังไม่ได้ทำ). หากทดสอบด้วยตนเองที่ http://localhost:8080 จะมีออเดอร์ทดสอบค้างใน DB; อย่ารัน destructive suite จนกว่าจะตรวจว่าฐานข้อมูลว่าง.

## ผลฝั่ง AI
- Next.js production build และ typecheck ผ่าน; API typecheck/build และ unit tests 91/91 ผ่าน
- Playwright Chromium (headless) ใช้ Next production server, PostgreSQL 16.16, Redis 7.2.10, API 2 replicas, worker, mock-pay/game จริง ผ่าน local HTTP round-robin proxy
- Browser: หน้า catalog/product, 320px, Credit Card + SAVE10 จำนวน 2 DIAMOND-1000 = 66980 สตางค์ ตรง API; lost-response retry หนึ่ง order; duplicate mock payment; SSE COMPLETED และ REFUNDED; lookup/checksum/noindex; cleanup ผ่าน
- ไม่มี Docker/Nginx จริงในสภาพแวดล้อม AI; Windows ต้องทดสอบ Compose และ Nginx routing จริง
