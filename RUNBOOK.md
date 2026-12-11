# RUNBOOK — local development / incident response

Do not use the mock stack for real payments. Treat DB and provider ledgers as source evidence. Do not reset stocks, delete jobs, force state changes, resend unknown game POSTs, or manually mark refund confirmed. Redact PII/tokens before sharing output; query only local disposable data.

## Start / health / stop (PowerShell)
```powershell
docker compose ps
curl.exe -s http://localhost:8080/healthz
curl.exe -s http://localhost:8080/readyz
docker compose exec -T proxy nginx -t
docker compose logs --tail 100 api-1 api-2 worker proxy
```
/readyz returns 503 when dependency unavailable, liveness may stay 200. Loopback ports 8080/8081/8082/5433/1025/8025. Use status and request ID to correlate logs; safe logs intentionally omit query/body/header/PII.

| Symptom | Action |
|---|---|
| API replica stopped | Check logs then docker compose start api-1 (or correct replica); recreate proxy after container recreate; verify both through smoke. Do not assume docker kill auto-restarts. |
| Nginx 502/stale DNS | docker compose ps; nginx -t; docker compose up -d --force-recreate proxy once upstreams healthy |
| PG/Redis unhealthy | Inspect health/logs, disk, container and configured env; start stopped service without deleting volumes; readiness retry. Preserve PG/Redis data. |
| Guest tracking 503 | Redis fail closed; restore Redis then search again for token. Admin DB SSE fallback still possible. |
| Stuck SSE | Check Redis subscriber count and proxy buffering; browser reconnect with last parsed seq; log status, not token. |
| Worker paused | Verify WORKER_FULFILLMENT_ENABLED via printenv; true for normal; false only pauses fulfillment, expiry/refund stays active. Set env before recreate worker. |
| ECONNRESET on large host concurrency | Verify DB baseline, proxy/API logs/health; Windows host issue observed twice, no confirmed cause. Run documented test inside isolated disposable Docker project if needed. |

```powershell
docker compose exec -T redis redis-cli PUBSUB NUMSUB inblack:order-events
docker compose exec -T worker printenv WORKER_FULFILLMENT_ENABLED
docker compose exec -T mock-game printenv FAIL_RATE TIMEOUT_RATE SUCCESS_BUT_TIMEOUT_RATE
```
Normal 2 subscribers, true worker, rates 0. To restore normal, set env vars before `docker compose up -d --force-recreate mock-game worker`. If mock-game or API recreated and proxy upstream stale, recreate proxy. No volume deletion.

## Read-only incident queries
Use PowerShell on local stack (individual calls; not a mutating script):
```powershell
docker compose exec -T postgres psql -U inblack -d inblack -c "SELECT status,count(*) FROM orders GROUP BY status ORDER BY status;"
docker compose exec -T postgres psql -U inblack -d inblack -c "SELECT state,count(*) FROM fulfillment_jobs GROUP BY state;"
docker compose exec -T postgres psql -U inblack -d inblack -c "SELECT order_id,reference,reason,uncertain,created_at FROM fulfillment_dead_letters ORDER BY created_at DESC LIMIT 20;"
docker compose exec -T postgres psql -U inblack -d inblack -c "SELECT order_id,reference,state,attempts,next_attempt_at FROM payment_refund_jobs WHERE state='PENDING' ORDER BY next_attempt_at;"
docker compose exec -T postgres psql -U inblack -d inblack -c "SELECT outcome,count(*) FROM payment_events GROUP BY outcome ORDER BY outcome;"
```
For custom credentials adapt safely. Queries include order IDs/references: do not share publicly. No customer email or game UID output.

## DLQ / game provider down
1. On continuous outage stop additional fulfillment attempts if needed: set WORKER_FULFILLMENT_ENABLED=false then recreate worker. Expiry/refunds still run. An already committed provider action must be reconciled.
2. Check health and failure rates of mock-game; check jobs, DLQ, stable reference and provider GET /topups/{reference}. Lookup returns attempts/successes; 404 after DISPATCHING is *not* evidence failure. Provider counts are observable in mock_game.attempts. Never POST /topups again manually.
3. Restore service and set fulfillment true then recreate; READY and DISPATCHING jobs recover naturally; terminal DEAD/NEEDS_REVIEW does not auto retry. Confirmed success count one → worker can finish active job. Multiple successes/ambiguous/partial remains review.
4. Five definite failure attempts or deadline: if no delivery confirmed, automatic FAILED + reservation release + refund. Unknown or partial: NEEDS_REVIEW + DLQ; no automatic full refund/release. No retry/resolution API currently. Escalate with reference and evidence; do not SQL-update state, delete DLQ, or issue full refund of uncertain delivered order.

## Payment/refund stuck
- Invalid signature 401: verify provider uses same configured secret and timestamp window ±300s; sign raw bytes (not serialized JSON). Never print secret nor accept unsigned event. Provider retries same event ID (up to 8 deliveries).
- Duplicate callback with same ID/payload replay is harmless; changed payload 422; additional captures/amount mismatches recorded for review; no game duplicate.
- Expiry job releases reservations every tick (up to 20 orders/second per worker tick); late exact payment reacquires original stock/voucher/limit or queues automatic refund. EXPIRED stays until signed confirmation.
- Refund worker leases job 15 seconds and retries same reference; 202 means pending, not paid back. A rejection/time-out doesn't prove no refund. Compare provider ledger before any action; never clear pending amount for retry. Partial preserves order status.
- Admin login/refund documented in OpenAPI; only finance/superadmin, reason + positive amount + unique key. Retry same key+body on ambiguous HTTP result within 48h; new key for a genuinely new request.
- NEEDS_REVIEW with fulfillment jobs is blocked from manual refund. No general admin remediation endpoint.

## Reconciliation mismatch (SQL diagnostics)
Compare confirmed balances with mock-pay ledger (CSV available at /settlement.csv on port 8081 with X-Mock-Secret header; use configured demo secret in local memory, not URL/log). Provider schema is not a real gateway. SQL below aggregates separately to avoid multiplying rows; synthetic direct signed grader events can lack mock ledger capture. Flag mismatch, do not invent a ledger record or mutate totals.
```sql
WITH ledger AS (
 SELECT order_id,
   coalesce(sum(amount_satang) FILTER (WHERE type='payment.succeeded'),0) AS captured,
   coalesce(sum(amount_satang) FILTER (WHERE type='payment.refunded'),0) AS refunded
 FROM mock_pay.ledger GROUP BY order_id
)
SELECT coalesce(o.id,l.order_id) AS order_id,o.status,
       o.paid_satang,o.refunded_satang,l.captured,l.refunded
FROM orders o FULL JOIN ledger l ON l.order_id=o.id
WHERE o.id IS NULL OR o.paid_satang IS DISTINCT FROM coalesce(l.captured,0)
 OR o.refunded_satang IS DISTINCT FROM coalesce(l.refunded,0);
```
If mismatch, inspect payment_events outcome, pending refund jobs, provider deliveries, order_events chronology and admin_audit_logs privately; compare exact satang, reference and timestamp. Escalate ambiguous amounts; use the read-only reconciliation report in the Finance console (P3.2). / หากยอดไม่ตรง ใช้รายงานตรวจยอดแบบอ่านอย่างเดียว ห้ามแก้ยอดโดยพลการ.

## Test safety / data recovery
Regression scripts may TRUNCATE disposable test tables on success; require explicit env confirmation and verify empty baseline. On failure inspect order/ledger first; don't blindly truncate. For fresh project, use isolated project name/host ports per [P0.5](docs/P0-compose-test.md); don't docker compose down -v against existing data. Normal shutdown preserves volumes. For an actual DB incident take verified backup before remediation; no automated backup/restore or DR guarantee implemented.

## Customer OTP troubleshooting (P2.1)

Open http://localhost:8080/my-orders and http://localhost:8025. Check Mailpit health and both API replicas; use exact CUSTOMER_ORIGIN and localhost, not an IP alias. 429 includes Retry-After (60-second resend, 15-minute lock after five failures; IP quotas). 503 means auth/SMTP dependency unavailable. No OTP/session value in logs; do not print digest, cookie, or CSRF token. Never manually clear failure state for a real user. Local email inbox is test-only; no external SMTP claimed. See [test](docs/P2-otp-test.md).

## Prometheus metrics (P2.2)

Inspect http://localhost:8080/metrics or fixed target /metrics/api-1 and /metrics/api-2. A 503 means the database snapshot could not be obtained; check readiness/PostgreSQL instead of treating missing samples as zero. For queues distinguish orders awaiting fulfillment vs refund commands; line states and DLQ are separate. Use max across replicas for shared gauges, rate and sum for histogram counters. [Smoke test and PromQL](docs/P2-metrics-test.md).

## CI test suite (P2.3)

From repository root run npm ci, then npm test. Dedicated Compose project inblack-ci-* and fixed alternate ports; existing main stack is not touched. A busy alternate port aborts before creating services. Integration suites run sequentially and reset only test database; suite removes only its own project and volumes. Failure prints service status and bounded logs. See [CI test](docs/P2-ci-test.md).

## P3.1 Admin console
Use /admin and the test credentials in README. Session token stays in browser memory; reload means login again. Dashboard refreshes every 5 seconds. For 100k query benchmarks and safe retry fixtures run the isolated targeted check in [P3-admin-test](docs/P3-admin-test.md). Never run fixture mutation/truncation against main stack. For an uncertain provider outcome, retry is deliberately denied; inspect settlement/provider records before deciding next steps. Do not force status changes or retry a successful line.

## P3.2 Settlement reconciliation / ตรวจสอบยอดเงิน
See [test guide](docs/P3-reconciliation-test.md) for export and upload. Finance/superadmin only. Run a new complete export after deliveries settle; investigate discrepancies before acting. Never change balances from CSV.
ดูคู่มือทดสอบเพื่อส่งออกและอัปโหลด CSV ทั้งหมด จำกัดสิทธิ์ฝ่ายการเงินและผู้ดูแลสูงสุด รอ webhook ประมวลผลก่อนตรวจอีกครั้ง ห้ามแก้ยอดจาก CSV โดยตรง.

## P3.3 Management / การจัดการระบบ
Use the superadmin section of /admin. Refresh data after 409 or uncertain network result; never retry stock delta blindly. Deactivate rather than delete old catalog records. Do not change reservation limits of existing records; create a new code/SKU. After password/role changes, sign in again. See [management tests](docs/P3-management-test.md).
ใช้หน้า /admin เฉพาะ superadmin หาก 409 หรือไม่ทราบผลให้โหลดข้อมูลใหม่ ห้ามส่ง stock delta ซ้ำโดยไม่ตรวจ version ปิดรายการเดิมแทนการลบและสร้าง SKU/โค้ดใหม่เมื่อเปลี่ยนเพดาน.

## P3.4 Quality audit / ตรวจคุณภาพหน้าเว็บ
Run node scripts/test-all.mjs --stack-only --a11y-only after installing locked web dependencies and Chromium. Read artifacts/a11y/summary.json and HTML reports locally. Lighthouse scores vary; do not disable CSP or publish session-bearing reports. / ทดสอบ project แยก ดูรายงานใน artifacts/a11y/ ไม่ลด CSP เพื่อเพิ่มคะแนน และไม่เผยแพร่ข้อมูล session.

## P3.5 Final verification / ตรวจงานรอบสุดท้าย
Follow [P3.5](docs/P3-final-test.md) from the repository root. Run the full suite sequentially, not alongside another test project. / รันชุดตรวจทั้งหมดทีละรอบจาก root และตรวจผล GitHub Actions ของ commit เดียวกับที่ส่ง.

## P4.5 receipt / ใบเสร็จ
Worker uses receipt_jobs (PENDING/SENT/DEAD). Inspect counts by state; avoid manual replay without checking Mailpit because SMTP delivery is at-least-once. / ตรวจสถานะงานส่งใบเสร็จ ไม่สั่งส่งซ้ำโดยไม่ตรวจกล่องจดหมาย ดู [P4.5](docs/P4-remaining-test.md).
