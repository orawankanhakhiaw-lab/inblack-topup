# Reviewer demo / คู่มือสาธิต (10–15 นาที)
Prerequisites: Docker Desktop/Compose v2, Git, Node 22+ for tests. No real customer or payment data. / ใช้ข้อมูลจำลองเท่านั้น.

## Start / เปิดระบบ
```powershell
git clone https://github.com/orawankanhakhiaw-lab/inblack-topup.git
cd inblack-topup
docker compose up -d --build
docker compose ps
curl.exe -s http://localhost:8080/readyz
```
Wait for ready; if proxy has stale DNS after recreating upstreams, run docker compose up -d --force-recreate proxy. Do not reset the main stack.

| Minute | Action / สิ่งที่ทำ | Expected / สิ่งที่อธิบาย |
|---|---|---|
| 0–2 | Open http://localhost:8080/th then /en | Four products, bilingual routes, locale, live stock |
| 2–5 | Select DIAMOND-1000 ×2, SAVE10, Credit Card, UID-123, a fresh demo email @example.test | Quote 669.80 THB; 43.82 VAT included; create order and save ID |
| 5–6 | Mock checkout duplicate payment | Five signed callbacks but one logical order/fulfillment; timeline becomes COMPLETED |
| 6–7 | Open http://localhost:8025; inspect receipt | Frozen amounts, bilingual body, no UID in receipt; demo only |
| 7–8 | /track using same ID/email, then /my-orders OTP via Mailpit | Guest privacy, live timeline, customer-scoped order history |
| 8–10 | /admin, login with finance demo account in README | Filter orders, view timeline, partial refund with reason and confirmation; pending until callback |
| 10–12 | Admin reconciliation and /metrics | CSV comparison by exact satang, audit history, queue and latency metrics |
| 12–15 | Explain architecture and show test evidence, Figma if supplied | Distinguish functional implementation, prototype and limitations |

For repeat demo use a new email; SAVE10 has a global cap. Never use SQL to force statuses or clear reservations. If the voucher is exhausted, use another eligible voucher or omit it and show the resulting quote. Admin sample passwords are documented in [README](../README.md).

## Regression / ทดสอบแยก
```powershell
npm ci
npm test
```
Creates isolated inblack-ci-* stack on distinct ports and removes only its volumes. Do not run concurrent test runners. For receipts, performance and recovery: node scripts/test-all.mjs --remaining-only. Show recorded evidence rather than intentionally killing the reviewer demo stack.

Stop the demo with docker compose stop, or docker compose down (without -v). / ปิดระบบโดยเก็บข้อมูลเดิม
