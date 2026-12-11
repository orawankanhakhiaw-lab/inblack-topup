# P3.2 — Settlement reconciliation / ตรวจสอบยอดเงิน

## วิธีใช้งาน / Usage
1. Sign in at `http://localhost:8080/admin` as finance or superadmin. / เข้าระบบด้วยบัญชีฝ่ายการเงินหรือผู้ดูแลสูงสุด (บัญชี seed สำหรับทดสอบเท่านั้น).
2. Export the complete mock provider ledger / ดาวน์โหลดบัญชีรายการจำลองทั้งหมด:
   ```powershell
   curl.exe -f -H "X-Mock-Secret: whsec_test_inblackm_2026" http://localhost:8081/settlement.csv -o settlement.csv
   ```
3. Select the CSV and click ตรวจสอบ CSV. Review paid/refunded totals in integer satang, filter discrepancies, and inspect audit history. / เลือกไฟล์และอ่านยอดชำระ ยอดคืนเงิน ผลต่างเป็นสตางค์ รวมทั้งกรองความคลาดเคลื่อนและดูประวัติย้อนหลัง.
4. Do not upload an excerpt or a date-filtered export. / ห้ามใช้ไฟล์เฉพาะช่วงเวลา เพราะระบบเปรียบเทียบกับข้อมูลทั้งหมด.
5. Report does not adjust balances, retry or refund. / รายงานไม่แก้ยอดเงิน ไม่เติมเกมซ้ำ และไม่คืนเงินอัตโนมัติ.

## Isolated tests / ทดสอบในฐานข้อมูลแยก
```powershell
npm run contract:spec
node scripts/test-all.mjs --stack-only --recon-only
```
Requires previously installed dependencies and Chromium. This script creates its own named Compose project and removes only its disposable volumes. / ต้องติดตั้ง dependencies และ Chromium ไว้ก่อน สคริปต์สร้าง Compose project แยกและลบเฉพาะ volume ของชุดทดสอบเอง ไม่ลบฐานข้อมูลหลัก.
For full contract and regression coverage / หากต้องการทดสอบทุกส่วนรวม contract: `npm test`.

## Evidence / หลักฐาน
- 106/106 API unit tests passed; API and Next.js builds passed. / Unit test ผ่าน 106 ข้อ และ build ทั้งสองแอปสำเร็จ.
- OpenAPI validation: 35 operations and 142 response schemas compiled. / ตรวจรูปแบบสัญญา API ผ่าน.
- Actual embedded PostgreSQL with migrations and seed, Fastify and Next.js, local HTTP proxy and Chromium: role access, invalid CSV, all six discrepancy classes, no financial writes, audit hash, finance upload/filter and 320px layout passed. / ทดสอบด้วยฐานข้อมูลและ browser จริงใน workspace ผ่านทุกกรณีดังกล่าว.
- Windows Docker Compose and full live contract with actual mock provider CSV: pending verification. / ยังรอผลบนเครื่อง Windows และ contract ทั้งระบบ.

## Boundaries / ข้อจำกัด
Maximum 1 MiB, 10,000 CSV rows and 20,000 internal events/nonzero balance orders; 50 audit summaries retained in the displayed history. Audit stores actor, time, SHA-256 and summary, not file or detailed issues. The ledger export and database snapshot are not atomic across systems; in-flight webhooks may produce temporary discrepancies. CSV event IDs are deduplicated for totals, with duplicates reported. A clean report is not proof of settlement by a real payment processor.
รองรับไฟล์ไม่เกิน 1 MiB หรือ 10,000 แถว และข้อมูลภายในไม่เกิน 20,000 รายการต่อชุด แสดงประวัติ 50 ครั้งล่าสุด บันทึกผู้ตรวจ เวลา hash และสรุป ไม่เก็บไฟล์ดิบหรือรายละเอียดทั้งหมด หาก webhook ยังเดินทางอยู่ อาจพบผลต่างชั่วคราว ให้รอและส่งออกใหม่ รายการซ้ำถูกแจ้งและนับยอดครั้งแรกเท่านั้น ผลรายงานไม่ใช่หลักฐานการชำระเงินจริง.
