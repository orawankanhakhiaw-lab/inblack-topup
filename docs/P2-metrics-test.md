# P2.2 — Prometheus metrics

## สรุปภาษาไทย / Thai reading guide

ตรวจ histogram ต่อ replica แยก route template ไม่ติด PII และ gauge จาก PostgreSQL ทั้งสอง replica ตรงกัน. Scrape /metrics/api-1 และ /metrics/api-2; shared gauge ใช้ max ไม่ sum. ไม่มี tracing หรือ dashboard ภายนอกในงานนี้.

อ่านคำสั่ง PowerShell และผลทดสอบจริงด้านบน โดยไม่เปลี่ยนตัวเลขหรือหลักฐานเดิม. / Commands and observed evidence are preserved above.

## Endpoint and scope

- `GET /metrics`: Nginx round-robin; suitable for manual inspection, **not** a stable Prometheus target.
- `GET /metrics/api-1`, `GET /metrics/api-2`: fixed host-loopback targets through Nginx; internal scrape can instead target `api-1:3000/metrics` and `api-2:3000/metrics`.
- Text exposition 0.0.4. No raw URL, order ID, email, Game UID, token, IP, query string or request body in labels.
- Histogram observes completed non-streaming requests per replica with route templates, method, status, cumulative buckets, sum, count. Excludes metrics and SSE routes (including rejected SSE requests); no proxy/web/provider HTTP timing claimed. Counters reset when process restarts.
- Shared SQL gauges are one PostgreSQL MVCC snapshot, not counters. All known order and job states are emitted including zero. On database/query failure return 503 problem response, not fabricated zeros. Redis is not used for this endpoint.
- Fulfillment queue = order count in PAID/IN_QUEUE/IN_PROGRESS, including before line jobs exist. Refund queue = pending provider refund commands. Job gauge separately counts line states. Retry gauge = sum of max(attempts-1,0) for retained jobs (dispatch intents, not proof of received network requests). DLQ = retained fulfillment dead-letter records, not all DEAD lines. Retention/truncation can decrease gauges.

## Run locally (Windows PowerShell)

From root after extracting the P2.2 patch, install API dependencies and test/build, then:

```powershell
docker compose up -d --build api-1 api-2
docker compose up -d --force-recreate proxy
docker compose exec -T proxy nginx -t
curl.exe -s http://localhost:8080/readyz
curl.exe -s http://localhost:8080/metrics
$env:P0_TEST_BASE_URL = "http://localhost:8080"
$env:P0_TEST_DATABASE_URL = "postgres://inblack:inblack_dev_password@localhost:5433/inblack"
node apps/api/scripts/p2-metrics.mjs
```

Read-only test; no confirmation flag or deletion. Use a quiet stack without orders changing during comparisons. Checks both replicas, histogram increment/buckets, privacy canary, all gauge values against independent DB queries, and balanced route. Expected `ALL METRICS CHECKS PASSED`. An empty DB correctly gives zeros.

## Prometheus scrape and queries

Optional example config for a Prometheus running in the same Docker network (not an additional Compose service):

```yaml
scrape_configs:
  - job_name: inblack
    scrape_interval: 15s
    static_configs:
      - targets: ['api-1:3000', 'api-2:3000']
```

Global request p95: `histogram_quantile(0.95, sum by (le) (rate(inblack_http_request_duration_seconds_bucket[5m])))`.
Requests/sec: `sum(rate(inblack_http_request_duration_seconds_count[5m]))`.
Shared DB orders: `max by (status) (inblack_orders)`.
Shared queue: `max by (queue) (inblack_queue_depth)`.
Shared retry attempts: `max by (queue) (inblack_retry_attempts)`.
DLQ: `max(inblack_dead_letters)`.

**Do not sum shared gauges across replicas** (same database). max deduplicates snapshots, which may have different scrape times. Histograms can be summed after rate. No Prometheus server, live dashboard or distributed trace collection added in P2.2. Local demo only.

Local validation: 100 unit tests, TypeScript typecheck/build. Actual PostgreSQL 16 and two Fastify HTTP instances with test-only proxy, empty and nonzero fixture database; Nginx/Docker verification pending Windows. Fixtures are synthetic and not an additional payment/worker behavior test.

## Windows verification - 2026-12-10
- All 10 Compose services running.
- Nginx configuration and API readiness passed.
- Prometheus histograms, shared database gauges, privacy and both replica scrape paths passed.
- Read-only integration test passed.
