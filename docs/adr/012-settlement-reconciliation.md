# ADR 012 — Read-only settlement reconciliation / ตรวจสอบยอดเงินแบบไม่แก้ข้อมูล
Status: accepted / ยอมรับ

## Context / บริบท
Provider delivery and internal processing may differ; an operator needs evidence without introducing new monetary changes.
ข้อมูลผู้ให้บริการและ webhook ภายในอาจไม่ตรงกัน ฝ่ายการเงินต้องเห็นความแตกต่างโดยไม่เพิ่มความเสี่ยงการเปลี่ยนยอด.

## Decision / การตัดสินใจ
Finance and superadmin upload strict bounded UTF-8 full-ledger CSV. Compare event ID/order/type/amount/outcome and per-order paid/refunded totals within a PostgreSQL repeatable-read snapshot. Record actor, timestamp, SHA-256 and summary in append-only reconciliation_runs; do not store raw CSV. Return six discrepancy categories and a paginated client-side list.
ให้ finance และ superadmin อัปโหลด CSV ฉบับเต็มที่ตรวจรูปแบบและจำกัดขนาด เทียบรหัส event ออเดอร์ ชนิด ยอดผลลัพธ์ และยอดสะสมต่อออเดอร์ใน snapshot เดียว บันทึกผู้ตรวจ เวลา hash และสรุปแบบเพิ่มอย่างเดียว ไม่เก็บไฟล์ดิบ แสดงความคลาดเคลื่อนหกประเภทโดยแบ่งหน้าใน UI.

## Alternatives and consequences / ทางเลือกและผลกระทบ
Rejected automatic balance corrections (unsafe), spreadsheet execution (untrusted input) and period-filtered comparison without matching cutoffs. Full snapshot reports bounded data only; rerun after pending webhooks finish. No distributed atomic snapshot; no real payment reconciliation claim.
ไม่เลือกแก้ยอดอัตโนมัติ ไม่ประมวลผลสูตร spreadsheet และไม่เทียบเฉพาะช่วงโดยไม่มีจุดตัดเวลาเดียวกัน หาก webhook ค้างให้ทดสอบซ้ำหลังประมวลผลเสร็จ ไม่มี snapshot แบบ atomic ข้ามระบบ และไม่อ้างว่าเป็นระบบเงินจริง.
