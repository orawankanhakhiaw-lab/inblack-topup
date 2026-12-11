# P0 — Idempotency-Key / concurrency

## สรุปภาษาไทย / Thai reading guide

ทดสอบ key เดิม 20 คำขอได้ออเดอร์เดียวและ bytes ตรงกัน เปลี่ยน payload ได้ 422; key หมดอายุใช้ใหม่ได้. ยิง 500 คำขอได้ 100 สำเร็จ 400 ของหมด สต็อกไม่ติดลบ; SAVE10 จำกัด 10 ครั้งและสิทธิ์อีเมล. ใช้เฉพาะฐานข้อมูลทดสอบที่ยินยอมให้ล้าง.

อ่านคำสั่ง PowerShell และผลทดสอบจริงด้านบน โดยไม่เปลี่ยนตัวเลขหรือหลักฐานเดิม. / Commands and observed evidence are preserved above.

ฐานโค้ด: 7f964fa | 2026-12-10

## การติดตั้ง
คัดลอกไฟล์ใน ZIP ตาม path เดิมจาก root repo (มีเฉพาะไฟล์ที่เปลี่ยนและไฟล์ใหม่)
ไม่แก้ migration, package-lock หรือ .env. ไม่มี dependency ใหม่ในโปรเจกต์.

- ทับ: apps/api/src/routes/orders.ts, apps/api/src/orders/create-order.ts
- ใหม่: apps/api/src/http/idempotency.ts, apps/api/src/http/idempotency.test.ts,
  apps/api/scripts/p0-concurrency.mjs, docs/adr/002-idempotency-postgres.md, docs/P0-idempotency-test.md
- script นี้ยิงไปที่ Nginx :8080 โดย default และตรวจจาก PostgreSQL :5433 โดยตรงผ่าน pg.

## PowerShell (จาก root repo)
1. ก่อน build:
   ```powershell
   cd apps\api
   npm ci
   npm test
   npm run typecheck
   cd ..\..
   ```
   คาดหวัง: 73 pass, 0 fail, typecheck ไม่มี error.
   ถ้า tsx ถูกปิดกั้น IPC ให้ใช้ `node --import tsx --test "src/**/*.test.ts"` แทน (ผลชุดเดียวกัน)

2. ใช้ disposable development stack เท่านั้น (ห้ามใช้กับฐานข้อมูล production หรือข้อมูลที่ต้องเก็บ)
   ตรวจว่า orders, items, events, keys เป็น 0, stock=100, SAVE10 used_count=0 ก่อนรัน
   ถ้ามีข้อมูลเก่า ให้หยุดและตรวจข้อมูลก่อน ห้าม truncate โดยไม่แน่ใจ
   ```powershell
   docker compose up -d --build
   docker compose up -d --force-recreate proxy
   docker compose ps
   curl.exe -s http://localhost:8080/readyz
   ```
   คาดหวัง: api-1, api-2, proxy, postgres, redis ทำงาน; readiness ready พร้อม postgres/redis true.
   ตรวจ base DB:
   ```powershell
   docker compose exec -T postgres psql -U inblack -d inblack -c "SELECT (SELECT count(*) FROM orders) AS orders, (SELECT count(*) FROM idempotency_keys) AS keys, (SELECT stock FROM products WHERE sku='FLASH-SKIN-01') AS stock, (SELECT used_count FROM vouchers WHERE code='SAVE10') AS voucher;"
   ```
   คาดหวัง orders=0 keys=0 stock=100 voucher=0. ถ้า user/password/database ใน .env ต่างจากค่า default ให้ปรับคำสั่งกับ URL.

3. ยิง test พร้อมกัน (ไม่เปิดเว็บ/ยิงคำขออื่นระหว่าง test):
   ```powershell
   $env:P0_TEST_CONFIRM = "DISPOSABLE_DATABASE"
   $env:P0_TEST_DATABASE_URL = "postgres://inblack:inblack_dev_password@localhost:5433/inblack"
   $env:P0_TEST_BASE_URL = "http://localhost:8080"
   node apps/api/scripts/p0-concurrency.mjs
   Remove-Item Env:P0_TEST_CONFIRM, Env:P0_TEST_DATABASE_URL, Env:P0_TEST_BASE_URL
   ```
   คาดหวังตามผลด้านล่าง. สคริปต์หยุดถ้า baseline ไม่ว่าง และ reset หลังแต่ละกรณี/ตอนจบ.
   ถ้า test ล้มเหลว ส่ง output ทั้งหมด อย่า commit/push จนกว่าตรวจสอบแล้ว.
   สคริปต์ใช้ TRUNCATE รวม idempotency_keys ด้วย (เฉพาะ DB ทดสอบที่ยืนยันแล้ว).

## ผลจริงใน workspace
- npm ci สำเร็จ
- npm test ผ่าน CLI tsx ไม่ได้เพราะ Unix IPC EPERM; ใช้ node --import tsx --test "src/**/*.test.ts" ได้ 73 pass, 0 fail.
- npm run typecheck และ npm run build สำเร็จ
- PostgreSQL 16.16 จริง + Fastify 2 instances (pool แยก 10 connections) + local round-robin HTTP proxy; ไม่ใช้ Docker/Nginx/Redis ใน harness นี้
- log:

```
PASS missing key -> 400, no writes
PASS 20 same key -> 1 order, identical bytes; changed body -> 422
PASS expired key can be reused
PASS 500 requests -> 100 orders, 400 OUT_OF_STOCK, stock=0
PASS business error replay matches original bytes
PASS failed stock reservation rolls back voucher usage and order writes
PASS 30 SAVE10 requests -> 10 orders and 20 VOUCHER_EXHAUSTED
PASS one email SAVE10 -> 1 order
PASS one email flash skin -> 2 orders
CLEANUP PASS: orders/items/events/keys=0, stock=100, voucher=0
ALL P0 CHECKS PASSED
Requests per Fastify instance: [ 298, 298 ]
```

## สิ่งที่ยังไม่ได้ยืนยัน
Docker Compose/Nginx ของเครื่อง Windows, crash ขณะ COMMIT จริง, scheduled expiry purge (งาน worker ถัดไป).
การ rollback ของ unexpected error ตรวจด้วย unit test; การคืน voucher เมื่อ stock หมดตรวจด้วย PostgreSQL จริง.
ยังไม่ push GitHub. หลังเทสต์ Windows ผ่าน ให้ตรวจ git diff และ commit/push ตามจริง.

```powershell
git status --short
git diff --check
git add apps/api/src/http/idempotency.ts apps/api/src/http/idempotency.test.ts apps/api/src/orders/create-order.ts apps/api/src/routes/orders.ts apps/api/scripts/p0-concurrency.mjs docs/adr/002-idempotency-postgres.md docs/P0-idempotency-test.md
git commit -m "feat(api): make order creation idempotent across replicas"
git push origin main
```

AI_LOG: ยังไม่มีเหตุการณ์ AI พลาดที่ผู้ใช้จับได้ใน P0 นี้ จึงไม่สร้างเหตุการณ์สมมติขึ้นมา.
