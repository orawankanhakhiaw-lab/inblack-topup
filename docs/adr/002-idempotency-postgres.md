# ADR 002 — Idempotency ผ่าน PostgreSQL transaction

## สรุปภาษาไทย / Thai reading guide

เก็บ key ตาม scope และ hash payload พร้อม HTTP status/body เดิมใน transaction เดียว; ใช้ savepoint เก็บ deterministic business error แต่ unexpected error rollback. Key เดิม payload ต่างตอบ 422; หมดอายุ 48 ชั่วโมงใช้ใหม่ได้. English: PostgreSQL provides durable cross-replica replay and atomic business writes; errors are cached only when deterministic.

สถานะ: Accepted | 2026-12-10

## บริบท
ลูกค้าส่ง POST /api/v1/orders ซ้ำเมื่อไม่ได้รับคำตอบ หรือกดซ้ำพร้อมกันผ่าน API สอง replica. ต้องไม่สร้างออเดอร์หรือตัด stock/voucher ซ้ำ และ body เดิมต้องตอบ status/body เดิมอย่างน้อย 24 ชั่วโมง

## การตัดสินใจ
- ใช้ตาราง migration 004 ที่มีอยู่แล้ว ไม่แก้ migration ที่เคยรัน; PK (scope, idem_key), scope คงที่ orders.create ไม่รวมอีเมลหรือข้อมูล body.
- บังคับ header เป็น opaque token 1–255 visible ASCII ไม่รวม comma (รองรับ UUID; ปฏิเสธ missing/invalid 400).
- SHA-256 จาก JSON body ที่ผ่าน schema แล้ว โดยเรียง object keys ทุกระดับแต่ไม่เรียง array; เปลี่ยนค่าหรือ array order ถือว่าคนละ body.
- INSERT ... ON CONFLICT ใช้ unique index ให้คำขอซ้ำรอกัน; คีย์ครบ 48 ชม. เปลี่ยนเจ้าของได้อย่าง atomic. เก็บ 48 ชม. หลังบันทึกผล.
- BEGIN → claim key → SAVEPOINT → createInTransaction (ล็อกอีเมล+สินค้า → voucher → SKU ตามลำดับเดิม) → เก็บ status และ response JSON เป็น text → COMMIT → ส่งคำตอบ.
- หาก body ต่างในอายุคีย์ ตอบ 422 IDEMPOTENCY_KEY_REUSED โดยไม่ทำงานเดิมซ้ำ.
- DomainError: rollback ถึง savepoint เพื่อคืนทรัพยากร แล้วบันทึก 4xx เดิม; หากลูกค้าต้องการลองใหม่หลังแก้ปัญหาทางธุรกิจให้ใช้ key ใหม่. คำขอไม่ผ่าน JSON schema/header ยังไม่ claim key. 5xx / SQL error ไม่ cache: rollback ทั้งธุรกรรม.
- การ replay ส่งข้อความ JSON เดิมทุกไบต์และ status เดิม รวม request_id เดิมใน problem body; x-request-id ของ HTTP retry เป็น request ID ของคำขอปัจจุบัน.
- เก็บแถวหมดอายุไว้จนมีการ reuse หรือ worker ล้างในอนาคต; ยังไม่มี scheduled purge ใน P0 ขั้นนี้.

## ทางเลือกที่ไม่เลือก
- memory cache ของ API: ข้าม replica ไม่ได้และหายเมื่อ restart.
- Redis lock + เขียน PostgreSQL แยกกัน: กระบวนการล่มระหว่าง commit และ cache อาจสร้างออเดอร์ซ้ำ.
- เรียก createOrder (ธุรกรรมแยก): ไม่ atomic กับการบันทึกผล idempotency.

## ผลกระทบ
คำขอ key เดียวกันต้องรอ; ไม่มีการเรียก provider/network ใน transaction นี้. ถ้า crash ก่อน commit ทั้งคีย์และธุรกิจ rollback; หลัง commit retry อ่านคำตอบเดิม. ไม่ใช้ float หรือแก้กฎราคาเดิม.
ต้องทดสอบ SQL จริงพร้อมกันและกำหนด purge ของ key หมดอายุในงาน worker. สำหรับ refund ต้องใช้ scope แยกตาม operation/resource ที่เหมาะสม และตรวจ auth ก่อน replay.
