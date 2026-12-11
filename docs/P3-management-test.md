# P3.3 — Superadmin management / ระบบจัดการหลังบ้าน

## Scope / ขอบเขต
Only superadmin can list or mutate catalog, vouchers and admin accounts. No deletion of records used by historical orders; use active=false. Existing product SKU/slug, stock mode and limits, and existing voucher usage limits are immutable to protect existing reservations. Create a new SKU/code for a new reservation policy.
เฉพาะ superadmin เท่านั้นที่จัดการสินค้า โค้ดส่วนลด และบัญชีผู้ดูแลได้ ไม่ลบรายการที่มีประวัติออเดอร์ ให้ปิด active แทน ไม่เปลี่ยน SKU/slug รูปแบบสต็อกและเพดานของสินค้าเดิม หรือเพดานการใช้ voucher เดิม เพื่อให้การคืนสิทธิ์ย้อนหลังถูกต้อง หากต้องการนโยบายใหม่ให้สร้าง SKU/โค้ดใหม่

- Product create: SKU, slug, name, integer satang price, stock (null unlimited), limits, active. Update: name/price/active and signed stock_delta (not absolute stock). / สร้างสินค้าใหม่ได้; การแก้สต็อกใช้จำนวนเพิ่ม/ลดไม่ใช่ยอดทดแทน
- Voucher create: code, kind, percent/cap or fixed amount, minimum subtotal, limits, active. Update discount terms and active, never used_count. / สร้างหรือแก้ส่วนลดและเปิดปิดไม่แก้ยอดใช้จริง
- Admin create: email, role, active, password 12–72 bytes; update by UUID, role, active and optional password. No hash exposed. Revoke existing sessions on password/role/active change. Cannot demote or deactivate own account. / สร้างและเปลี่ยนบทบาท/รหัสผ่าน/สถานะ ยกเลิก session เดิม ห้ามลดสิทธิ์หรือปิดบัญชีตัวเอง
- Every mutation uses reason and expected config_version (0 creates). Same version racing: one wins, other 409. Changes and append-only audit commit together. / ใช้ version และเหตุผล บันทึกก่อน/หลังใน transaction เดียว ไม่บันทึกรหัสผ่านหรือ hash

## API examples / ตัวอย่าง
GET /api/v1/admin/management with superadmin Bearer; GET returns up to 1000 of each resource and 100 audit entries.
POST /api/v1/admin/management/products:
```json
{"target":"FLASH-SKIN-01","version":1,"reason":"restock","values":{"name":"Flash Skin","price_satang":9900,"stock_delta":5,"active":true}}
```
Use actual version/price from GET; example is not a command to execute against main data.
ใช้ version และราคาจริงจาก GET ตัวอย่างมีไว้ศึกษาเท่านั้น ไม่ควรรันโดยไม่ตรวจข้อมูล

## Windows / ทดสอบบน Windows
From repository root, with existing dependencies and browser installed:
```powershell
npm run lint
npm run contract:spec
cd apps/api
npm test
npm run typecheck
cd ../..
node scripts/test-all.mjs --stack-only --management-only
```
The runner creates a dedicated project and removes only its own volumes. Never run destructive fixture cleanup against the main stack. / สคริปต์ใช้ project แยกและลบเฉพาะ volume ทดสอบ ไม่รัน fixture บนฐานข้อมูลหลัก
Expected: RBAC, create/update, stale version and ten concurrent real orders, session revocation, browser confirmation, 320px, cleanup.
ผลที่คาดหวัง: ผ่านสิทธิ์ การสร้าง/แก้ไข version ที่ชนกัน ออเดอร์จริงพร้อมกันสิบรายการ การยกเลิก session การยืนยันสองขั้นใน browser หน้าจอ 320px และ cleanup

## Evidence / หลักฐาน
Local PostgreSQL 16.16, Fastify, standalone Next.js, Chromium and HTTP proxy: management API and browser tests passed, including ten actual order creates racing a stock adjustment. API unit tests 109/109, API and web build, OpenAPI 37 operations/153 schemas. Actual Windows Docker Compose/full live contract remain pending.
ทดสอบฐานข้อมูลจริงและ browser ใน workspace ผ่าน รวมการสร้างออเดอร์จริงสิบรายการขณะแก้สต็อก Unit 109/109 และ build ทั้งสองแอปผ่าน ยังรอ Docker Compose บน Windows และ Full Contract
The first local harness printed all PASS and cleanup; its PostgreSQL shutdown emitted a connection termination error after the suite. This was a local harness teardown issue, not a business assertion failure; A fresh rerun with corrected harness teardown passed all assertions, direct audit UPDATE was rejected, and PostgreSQL stopped cleanly. Verify Windows isolated cleanup independently.
ครั้งแรกชุดทดสอบผ่านทุก assertion และ cleanup แต่ตัว harness ภายในมีข้อความ connection termination ตอนปิด PostgreSQL หลังจบ เมื่อแก้การปิด harness และทดสอบซ้ำผ่านทั้งหมด รวมป้องกัน UPDATE audit และปิดฐานข้อมูลสะอาดแล้ว ยังต้องตรวจ Windows แยกอีกครั้ง

## Boundaries / ข้อจำกัด
Global advisory lock serializes configuration edits with HTTP order creation. Normal order requests share the lock. Reservation modes remain immutable. Stock addition uses a conservative historical-quantity bound to avoid integer overflow on future release. Existing orders retain original price snapshots. Catalog management is local-demo only; no scheduled promotions, real gateway, or production administrator security claim.
ล็อกการแก้ config กับการสร้างออเดอร์ แต่คำขอสร้างหลายรายการยังทำพร้อมกันได้ การเพิ่มสต็อกมีขอบเขตเผื่อการคืนในอนาคต ออเดอร์เดิมเก็บราคาเดิม ไม่มีการตั้งโปรโมชั่นตามตารางเวลา และไม่ใช่ระบบสำหรับเงินจริง
