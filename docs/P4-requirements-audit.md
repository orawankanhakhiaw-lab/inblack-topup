# P4.1 — Requirements audit / ตรวจความครบถ้วนก่อนส่ง

Baseline: `3a71ae2` on 11 Dec 2026 / เทียบโจทย์ PDF ต้นฉบับทั้ง 10 หน้า กับโค้ดและหลักฐานเดิม ไม่ใช่การรับรองผลสอบหรือการรัน suite ใหม่. The owner supplied a green screenshot for GitHub Actions run #8 on this exact commit (5m 04s). A later commit requires a new green run.

Status: **E** = implemented with existing test evidence (มีหลักฐานเดิม); **P** = partial or evidence incomplete (ยังไม่ครบ); **M** = missing (ยังไม่มี); **B** = optional bonus (โบนัส). Evidence is sampled and does not prove all possible failure cases.

| Brief section | Requirement / ข้อกำหนด | Status | Evidence / สิ่งที่ตรวจและงานค้าง |
|---|---|---|---|
| 2–3 | Next App Router, strict TS, separate API and worker, PostgreSQL, Redis, 10 Compose services / สถาปัตยกรรม | E | [Compose](../docker-compose.yml), [Architecture](../ARCHITECTURE.md), [clean stack](P0-compose-test.md) |
| 2, 5.2 | Integer satang all layers, exact 3 price examples; locked order prices / เงินและล็อกราคา | E | API domain pricing, create-order, snapshot columns; unit and storefront tests. Recheck locked price after admin edit in final regression. |
| 2, 12 | No real secrets / ไม่มี secret จริง | P | .env.example and demo credentials; no tracked .env in baseline tree. Full history secret review still needed; no guarantee from filename check. |
| 3 | Kill/recovery without loss / กู้คืนเมื่อบริการถูก kill | P | Durable DB jobs and restart policy; earlier manual API failover passed, Docker kill does not automatically restart explicitly killed containers. Actual kill/restart during game POST and backlog recovery within 2 minutes require a fault test. |
| 4 | Four required SKUs, limits, SAVE10/FLAT20, four seeded roles / ข้อมูลตั้งต้น | E | API seed, README, concurrency, admin tests. |
| 5.1 | 13 random digits, mod 997, reject invalid checksum client/server / เลขออเดอร์ | E | Domain unit, tracking and storefront checks. |
| 5.3 | State machine domain enforcement, immutable events, TTL 900 configurable, release stock/voucher, customer badges / สถานะและหมดอายุ | E | State tests, append-only DB events, payment and tracking checks. Extensions documented in ADR. |
| 5.4.1 | No oversell / ห้ามขายเกิน | E | 500 requests: 100 accepted, 400 rejected, in Docker network; [test](P0-idempotency-test.md). |
| 5.4.2 | No duplicate topup even crash/timeout / ห้ามเติมซ้ำ | P | Persisted dispatch intent and provider lookup; success-timeout tested. Actual kill while provider has committed not yet demonstrated by supplied logs; prioritize. |
| 5.4.3 | No over-refund / ห้ามคืนเกิน | E | [Refund concurrency](P0-refund-test.md), reserved pending balance, same-key replay. |
| 5.4.4 | Voucher caps global/per-email / ห้ามใช้เกินสิทธิ์ | E | [Concurrency](P0-idempotency-test.md), SAVE10 30 requests → 10 orders, one-email limit. |
| 5.4.5 | Reconciliation to exact satang / ตรวจยอดทุกสตางค์ | E | [Reconciliation](P3-reconciliation-test.md), exact integer comparison and discrepancy categories. |
| 6 | Mock checkout five outcomes, signed raw-body HMAC, freshness 300s, retry max 8, duplicate/out-of-order/late/wrong amount / จำลองจ่ายเงิน | E | mock-pay/server.mjs, routes/payment-webhook.ts, payment tests; delayed callback demonstrated in prior Windows run. |
| 7 | Mock game POST, GET reference, stats, four fault envs, non-idempotent simulator / จำลองเติมเกม | E | mock-game/server.mjs and worker tests. |
| 7 | Exponential backoff + jitter, DLQ, recovery under 2 minutes / retry และกู้คืน | P | Worker policy and tests; time bound and crash under load not demonstrated. |
| 8.1 | Public products cached; create/track/detail/events, payment, OTP, admin orders/refund/retry/audit/reconciliation, health/ready/metrics, OpenAPI 3.1 / API | E | [OpenAPI](../openapi.yaml), existing route modules and contract suite; reset separately below. |
| 8.1 | POST /api/v1/_test/reset only APP_ENV=test, must return 404 otherwise / ล้างฐานทดสอบ | M | No registered route in server.ts; scripts currently truncate via direct DB. Implement safe isolated test-only reset; seed in transaction, reset Redis test keys, account for pending worker/provider activity; add spec and tests. Never allow development or public production reset. |
| 8.1–2 | RFC9457 codes, byte-identical replay, 422 mismatch, >=24h retention / error และ idempotency | E | HTTP problem/idempotency files, 48h retention, 20 simultaneous request test. |
| 8.3 | SSE <2s across replicas, Last-Event-ID ordered replay; live admin dashboard / เรียลไทม์ | E | [SSE](P1-sse-test.md), 44–72ms normal and 464ms Redis fallback samples; [Admin](P3-admin-test.md). |
| 8.4 | IDOR 404, uniform tracking response/timing, distributed limits and Retry-After / สิทธิ์และ rate limit | E | [Tracking](P1-tracking-test.md). |
| 8.4 | OTP 6 digits, 5min expiry, 5 failures/15min lock, single use; cookie HttpOnly/Secure/SameSite; CSRF / OTP และ session | E | [OTP](P2-otp-test.md), session.ts, customer routes. |
| 8.4 | Injected HTML product name rendered as text on every page / XSS | P | React escapes text, nonce CSP and JSON-LD escaping; explicit all-page malicious product-name regression still needed. |
| 8.4 | CSP no unsafe-inline scripts, HSTS, nosniff, referrer policy / headers | P | CSP and privacy headers tested; HSTS not present in current loopback HTTP configuration. Add appropriate HTTPS-aware policy and document local behavior; avoid pretending HTTP is TLS. |
| 8.4 | PII masked in logs and viewer / ข้อมูลส่วนตัว | E | Allowlisted logs and masked viewer responses tested. |
| 8.5 | 100k seed, p95 <200 ms filter, keyset pagination, timeline/webhook/game history / หลังบ้าน | E | [Admin](P3-admin-test.md), Windows p95 37.02ms sample; seed in integration script, not universal SLA. |
| 8.5 | Settlement CSV, four required discrepancy groups / ตรวจยอด | E | [Reconciliation](P3-reconciliation-test.md), six supported categories. |
| 8.6 | JSON log, correlation request→webhook→worker→mock-game / ติดตามงานข้ามบริการ | P | Request ID at proxy/API; worker excludes order_id from log allowlist and mock-pay logs event_id alone. Add safe opaque trace ID propagation and test continuity (no PII). |
| 8.6 | Prometheus latency, status, queue, retry/DLQ / metrics | E | [Metrics](P2-metrics-test.md), per-replica histograms and shared DB gauges. |
| 8.6, 12 | OpenTelemetry/Jaeger | B | Not implemented; optional according to original brief. |
| 9.1, 11 | Claude Design export standalone HTML + PDF; design tokens, all page desktop/mobile and loading/empty/error, components incl. toast, clickable flow / งานออกแบบ | M | No design/ in tracked tree. Owner must export actual Claude Design artifacts; align CSS tokens and check UI states. Do not fabricate provenance. |
| 9.2 | Home/catalog SSG/ISR, TH/EN hreflang / แคตตาล็อก | P | Bilingual SSR, hreflang tested. Full-page SSG/ISR not implemented because request nonce. Design a secure public-page caching strategy; do not loosen script CSP. |
| 9.2 | Product JSON-LD, dynamic OG, live stock; checkout exact quote, UID / สินค้าและ checkout | E | [SEO](P2-seo-test.md), [Storefront](P1-storefront-test.md); stock polls every 5 seconds. |
| 9.2 | Tracking checksum + SSE, My Orders OTP tabs, Admin login/filter/detail/refund two-step/reconciliation/live / หน้าใช้งาน | E | Storefront, OTP, admin and management checks. |
| 9.3 | Mobile Lighthouse product >=90 performance, >=95 accessibility/best practices, SEO 100 / คะแนน | P | Windows product 87/100/96/100; local 100/100/100/100. Must measure again; no claimed pass on Windows performance threshold. |
| 9.3 | Keyboard checkout, focus, input error links, SSE aria-live, reduced motion/dark, Thai text, 320px / การเข้าถึง | P | [Accessibility](P3-a11y-test.md): 16 samples zero axe issues and 320px passed; manual complete checkout and visual Thai layout review remain. |
| 9.3 | sitemap excludes private pages; robots/private noindex / SEO ส่วนตัว | E | sitemap excludes private routes; robots deliberately disallows them, noindex on private HTML. |
| 9.4, 12 | Native mobile tracking / แอปมือถือ | B | Optional, not implemented. |
| 10 | Unit, real DB/Redis integration, concurrent invariants, Playwright flow, contract, one command, green final CI / ทดสอบ | P | Full Windows suite passed before CI fix; GitHub #8 green for baseline; add explicit worker kill and missing-reset tests and rerun final SHA. |
| 11 | GitHub actual history and required docs with >=5 ADRs, AI corrections >=3 / เอกสาร | E | README, ARCHITECTURE, RUNBOOK, SEO, AI_LOG, OpenAPI, 12 ADRs. Review access and accuracy at submission. |
| 11, 12 | Public deployment / deploy | B | Optional; not implemented, development/test loopback only. |
| 11 | Submit repo and genuine design to EXP or email / ส่งงาน | M | Owner submits personally after access and final commit checks. |

## Additional observation / ข้อสังเกตเพิ่มเติม
Mailpit captures OTP and SMTP smoke mail; no receipt sender found (brief §3 mentions OTP/receipt and §5.2 VAT on receipt). Verify receipt expectation and add a durable receipt email if time permits, without double-sending or affecting payment. Worker handles provider outcome reconciliation; settlement CSV is manual finance workflow, not an automatic recurring settlement job. Audit does not declare either behavior complete.

## Order of work / ลำดับงาน
1. P4.2: required reset API + test-only isolation; verify 404 in development and seed restoration in a disposable stack.
2. P4.3: worker kill/restart recovery test and deadline, explicit XSS regression, log correlation and headers. Preserve all five financial invariants.
3. P4.4: genuine Claude Design evidence, tokens/states, UI and manual accessibility review; product performance threshold. Owner can export in parallel.
4. P4.5: evaluate secure SSG/ISR, receipt if needed; prioritize required items, not optional native/Jaeger/deployment. Document any remaining limitation.
5. P4.6: full regression, exact final SHA green, final design and docs, submission and interview practice.

Deadline / กำหนดส่ง 12 Dec 2026: prioritize required and fatal gates. No estimated evaluation score; only evaluator can grade. No application code was changed in this audit, and no new Docker test was run (Docker unavailable in audit workspace).

## P4.2 update / ความคืบหน้า
Reset endpoint implemented in code; 116 unit cases, lint, API typecheck and OpenAPI 3.1 (38 operations) validated. Live isolated reset and final CI pending. See [P4.2 test instructions](P4-reset-test.md). Baseline audit rows above are historical.

## P4.3 update / ความคืบหน้า
P4.2 Windows targeted reset passed, commit 1f57ff6. Added explicit worker kill/restart scenario, stored product HTML tests, HSTS response header and order correlation. Live evidence pending; HTTP demo does not supply TLS. See [P4.3 test](P4-reliability-test.md).

## P4.5 update / ความคืบหน้า
P4.3 Windows passed at 9739067 (137, 8345ms, one attempt); receipt implemented, pending Mailpit. Full-page SSG/ISR and new product performance remain open; Figma separate and original deliverable compliance not yet verified. / ดู [P4.5](P4-remaining-test.md).

## P4.6 final update / ผลล่าสุดแทนสถานะในตารางเดิม
The above audit is historical. For the current requirement-by-requirement status see [final checklist](FINAL-CHECKLIST.md) and [evidence](P4-final-evidence.md). Reset, crash recovery, stored XSS, correlation, receipt and full Windows regression are now evidenced by successful runner completion. Product Lighthouse meets target in one Windows sample. Full-page SSG/ISR, genuine Claude Design HTML/PDF, manual accessibility coverage and exact-SHA hosted CI remain open; optional bonuses deferred. / ตารางเดิมเป็นประวัติ ให้ยึดรายการตรวจล่าสุด ไม่อ้างว่าครบทุกข้อ
