# ADR 013 — Versioned management / จัดการข้อมูลด้วย version
Status: accepted / ยอมรับ

## Decision / การตัดสินใจ
Only active superadmin sessions can perform bounded catalog, voucher and account changes. Use expected config_version, one transaction, a separate append-only audit without credentials, and server-side validation. Serialize configuration edits against HTTP order creation via an exclusive/shared transaction advisory lock. Stock updates are relative and row locked; do not change reservation mode or existing eligibility limits. Use a new SKU/code for changed limits. Admin password hashes use bcrypt; role/password/active changes revoke sessions. Login locks the account row until session issuance.
ให้ superadmin ที่ยังมี session ถูกต้องเท่านั้นดำเนินการ ตรวจ version และข้อมูลที่ backend ทำ transaction เดียวกับ audit ซึ่งไม่เก็บรหัสผ่าน ใช้ advisory lock แบบ exclusive/shared แยกการแก้ config จากการสร้างออเดอร์ ปรับสต็อกแบบเพิ่ม/ลดและล็อกแถว ห้ามเปลี่ยนรูปแบบการจองและเพดานเดิม สร้าง SKU/โค้ดใหม่เมื่อเปลี่ยนนโยบาย รหัสผ่านใช้ bcrypt และยกเลิก session เมื่อสิทธิ์หรือรหัสเปลี่ยน

## Alternatives / ทางเลือก
Rejected absolute stock overwrite, mutable reservation modes, hard delete, and unaudited direct SQL because they can corrupt in-flight reservations or lose history. The change is intentionally local-demo bounded; administrative writes may wait for concurrent checkouts, and management lists are bounded.
ไม่เลือกเขียนทับสต็อก เปลี่ยนรูปแบบจอง ลบถาวร หรือแก้ SQL ตรงโดยไม่มี audit เพราะอาจทำให้การจองผิดหรือประวัติหาย ข้อแลกเปลี่ยนคือการแก้ config อาจต้องรอ checkout และรายการจัดการมีจำนวนจำกัด
