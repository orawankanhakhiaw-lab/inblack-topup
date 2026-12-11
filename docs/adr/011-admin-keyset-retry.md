# ADR 011: Admin keyset pagination and conservative manual retry

## สรุปภาษาไทย / Thai reading guide

ใช้ keyset (created_at,id) และ index ไม่ใช้ OFFSET ขนาดใหญ่. RBAC ปิด PII สำหรับ viewer; support+ อ่าน audit และ retry เฉพาะผลล้มเหลวแน่นอน; ใช้ advisory lock/row lock เดียวกับ worker และคงบรรทัดที่สำเร็จ; finance+ จองยอดคืนเงิน.

Use database indexes and opaque cursors containing the exact UTC microsecond timestamp, ID and hash of filter scope (no PII in cursor). Order ID uniqueness breaks ties. New ordinary inserts above cursor do not shift pages; edits to existing rows can change live filter membership. Viewer receives masked PII and cannot probe exact email or UID via search.

Both admin retry and worker serialize with the same advisory lock. Retry takes a transaction-scoped nonblocking lock, then locks the order, checks retained full payment and no refund jobs. A partial order with a successful line and a provider-confirmed exhausted-failure dead line can retry; halted lines were not dispatched. Reuse original references, preserve success, reset only safe DEAD jobs. Clear current resolved DLQ entries after append-only audit; worker still checks provider before any POST. Uncertain outcomes, fully failed/refunded orders, multiple successes or absent evidence are never manually replayed. No override or synthetic payment confirmation.

Admin API uses existing opaque bearer sessions, kept only in browser memory (no cookies/storage for admin); logout revokes server session. Existing customer cookie/CSRF policy remains. Admin production login hardening and management CRUD remain out of scope for this checkpoint.
