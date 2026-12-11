# P4.6 verification evidence / หลักฐานทดสอบก่อนส่ง
Date / วันที่: 2026-12-11 (11 ธันวาคม 2569). Tested code baseline: `d21ee5a59c8e7686c512b88c30be8953a78eee70`. This documentation patch changes no executable code.

## Windows full regression / ผลทดสอบรวม
Source: developer-provided transcript “Pasted text(4).txt”, lines 118–158, paired with the preceding clean commit/push record. The supplied tail does not print the SHA itself; association is based on that record. It explicitly shows six tag inspections, ALL CI CHECKS PASSED and cleanup. It does not show every earlier assertion individually.
หลักฐานคือ Log ช่วงท้ายที่ผู้พัฒนาส่งมา ไม่ใช่การรันใหม่จากเครื่องผู้ช่วย; ผูกกับ commit ตามประวัติการ Push ก่อนหน้า

| Image tag suffix (project inblack-ci-6676-0c2cd1f4) | Observed result |
|---|---|
| api-1:latest | PASS built image |
| api-2:latest | PASS built image |
| worker:latest | PASS built image |
| mock-game:latest | PASS built image |
| mock-pay:latest | PASS built image |
| web:latest | PASS built image |

```text
[+] build 6/6
ALL CI CHECKS PASSED
[+] down 13/13
```
Cleanup: ten containers, two volumes, one network removed. The runner exits on a failed child command; successful final marker supports completion of lint/spec, typecheck, unit, isolated integration, reset, receipt, reliability, concurrency, payment/worker/refund, tracking/SSE, contract, E2E, admin, SEO and axe checks in its full branch. See [runner](../scripts/test-all.mjs). This is not a hosted GitHub Actions result.

## Separate targeted P4.5 / การทดสอบเฉพาะส่วน
Owner transcript: ALL TARGETED REMAINING CHECKS PASSED; worker SIGKILL 137, recovered in 4188 ms, one provider attempt, no refund. Stored product HTML rendered as text; correlated trace without raw UID/product payload. Axe: 16 route/theme samples at 320px, zero violations, zero keyboard/layout issues. Receipt and SEO scripts precede the final marker; their individual lines were not included in the supplied tail. Receipt assertions include frozen price/VAT, five duplicate callbacks and one Mailpit receipt, failed/wrong amount no receipt. See [receipt test](../apps/api/scripts/p4-receipt.mjs).

| Mobile Lighthouse route | Performance | Accessibility | Best practices | SEO |
|---|---:|---:|---:|---:|
| Home /th earlier P3 | 76 | 100 | 96 | 100 |
| Home /th P4.5 | 88 | 100 | 96 | 100 |
| Product earlier P3 | 87 | 100 | 96 | 100 |
| Product /en/products/diamond-1000 P4.5 | 90 | 100 | 96 | 100 |
Product meets target 90/95/95/100 in this sample. P4.5 product LCP 864.46 ms, TBT 417 ms, CLS 0. Lab readings vary; no WCAG certification/SLA or causal proof from two samples. / คะแนนผ่านในรอบนี้ ไม่รับประกันทุกรอบ

## Hosted CI / GitHub Actions
Historical #8 green on 3a71ae2 per owner screenshot. Current d21ee5a not independently verified: GitHub CLI lacks authentication. Final documentation commit must be checked after push. [Actions](https://github.com/orawankanhakhiaw-lab/inblack-topup/actions). Record actual run URL and SHA only after observing completion.
