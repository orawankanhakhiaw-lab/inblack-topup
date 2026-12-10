# InBlack Top-Up Platform

Full Stack Developer internship assignment Â· à¸£à¸°à¸šà¸šà¹€à¸•à¸´à¸¡à¹€à¸à¸¡à¸ˆà¸³à¸¥à¸­à¸‡à¸—à¸µà¹ˆà¹€à¸™à¹‰à¸™à¸„à¸§à¸²à¸¡à¸–à¸¹à¸à¸•à¹‰à¸­à¸‡à¸‚à¸­à¸‡à¸˜à¸¸à¸£à¸à¸£à¸£à¸¡à¹à¸¥à¸°à¸à¸²à¸£à¸à¸¹à¹‰à¸„à¸·à¸™à¹€à¸¡à¸·à¹ˆà¸­à¸£à¸°à¸šà¸šà¸¥à¹‰à¸¡à¹€à¸«à¸¥à¸§

**à¸‚à¸­à¸šà¹€à¸‚à¸• à¸“ P2.3 (10 à¸˜.à¸„. 2026):** P0.1â€“P0.5, P1.1â€“P1.5, P2.1â€“P2.2 à¸œà¹ˆà¸²à¸™ Windows à¹à¸¥à¸° push à¹à¸¥à¹‰à¸§; P2.3 à¹€à¸žà¸´à¹ˆà¸¡ contract + CI à¸£à¸­à¸¢à¸·à¸™à¸¢à¸±à¸™à¸šà¸™ Docker/GitHub Actions. à¸£à¸°à¸šà¸š development demo à¹€à¸—à¹ˆà¸²à¸™à¸±à¹‰à¸™ à¹„à¸¡à¹ˆà¸£à¸±à¸šà¹€à¸‡à¸´à¸™à¸ˆà¸£à¸´à¸‡ à¹„à¸¡à¹ˆà¹€à¸›à¸´à¸”à¸•à¹ˆà¸­ Internet.

## Quick start
à¸•à¹‰à¸­à¸‡à¸¡à¸µ Git, Docker Desktop/Compose v2; Node.js 22+ à¹à¸¥à¸° npm à¸ªà¸³à¸«à¸£à¸±à¸šà¸£à¸±à¸™ tests à¸šà¸™ host (à¸—à¸”à¸ªà¸­à¸šà¸šà¸™ Windows/Node 24 à¸”à¹‰à¸§à¸¢)
```sh
git clone https://github.com/orawankanhakhiaw-lab/inblack-topup.git
cd inblack-topup
docker compose up -d --build
docker compose ps
curl http://localhost:8080/readyz
```
à¸šà¸™ Windows à¹ƒà¸Šà¹‰ `curl.exe`. à¸£à¸­ web/postgres/redis healthy à¹à¸¥à¸°à¸—à¸±à¹‰à¸‡à¸ªà¸­à¸‡ API ready; à¸–à¹‰à¸² recreate API/web/mock-pay à¹ƒà¸«à¹‰ recreate proxy à¸”à¹‰à¸§à¸¢ `docker compose up -d --force-recreate proxy` (DNS upstream à¸–à¸¹à¸ resolve à¸•à¸­à¸™ Nginx start).

| Service | URL/host port |
|---|---|
| Web / API (Nginx) | http://localhost:8080/ |
| Tracking | http://localhost:8080/track |
| API health / readiness | http://localhost:8080/healthz à¹à¸¥à¸° /readyz |
| Mock-pay | http://localhost:8081/ |
| Mock-game | http://localhost:8082/healthz |
| Mailpit | http://localhost:8025/ (SMTP 1025) |
| PostgreSQL | localhost:5433 |

Compose 10 services: postgres, redis, api-1, api-2, proxy, worker, mock-pay, mock-game, web, mailpit. API replicas à¹ƒà¸Šà¹‰à¸à¸²à¸™à¸‚à¹‰à¸­à¸¡à¸¹à¸¥à¹à¸¥à¸° Redis à¸£à¹ˆà¸§à¸¡à¸à¸±à¸™; API, worker à¹à¸¥à¸° Redis à¹„à¸¡à¹ˆà¸¡à¸µ published port. Published ports à¸—à¸±à¹‰à¸‡à¸«à¸¡à¸” bind 127.0.0.1. à¸«à¸¢à¸¸à¸”à¸”à¹‰à¸§à¸¢ `docker compose stop` à¸«à¸£à¸·à¸­ `docker compose down` à¹‚à¸”à¸¢à¹„à¸¡à¹ˆà¹ƒà¸Šà¹‰ -v à¹€à¸žà¸·à¹ˆà¸­à¸£à¸±à¸à¸©à¸²à¸‚à¹‰à¸­à¸¡à¸¹à¸¥.

à¸„à¹ˆà¸² default à¹ƒà¸™ [.env.example](.env.example) à¹ƒà¸Šà¹‰à¹„à¸”à¹‰à¸—à¸±à¸™à¸—à¸µ (à¹„à¸¡à¹ˆà¸•à¹‰à¸­à¸‡à¸ªà¸£à¹‰à¸²à¸‡ .env); à¸«à¸²à¸à¹€à¸›à¸¥à¸µà¹ˆà¸¢à¸™à¸„à¹ˆà¸²à¸ªà¸£à¹‰à¸²à¸‡ .env à¸—à¸µà¹ˆà¹„à¸¡à¹ˆ commit. APP_ENV à¸£à¸­à¸‡à¸£à¸±à¸š development/test à¹€à¸—à¹ˆà¸²à¸™à¸±à¹‰à¸™. NODE_ENV=production à¸‚à¸­à¸‡ image à¹€à¸›à¹‡à¸™ optimized build à¹„à¸¡à¹ˆà¹„à¸”à¹‰à¹à¸›à¸¥à¸§à¹ˆà¸² production-ready.

## Demo flow
1. à¹€à¸›à¸´à¸”à¸«à¸™à¹‰à¸²à¸£à¹‰à¸²à¸™ à¹€à¸žà¸´à¹ˆà¸¡à¸ªà¸´à¸™à¸„à¹‰à¸² à¹€à¸Šà¹ˆà¸™ 1,000 Diamonds x2; à¹ƒà¸ªà¹ˆ SAVE10 à¹€à¸¥à¸·à¸­à¸ Credit Card: à¸¢à¸­à¸” 669.80 à¸šà¸²à¸— (66,980 à¸ªà¸•à¸²à¸‡à¸„à¹Œ).
2. à¸à¸£à¸­à¸ Game UID à¹€à¸Šà¹ˆà¸™ UID-123 à¹à¸¥à¸°à¸­à¸µà¹€à¸¡à¸¥à¸—à¸”à¸ªà¸­à¸šà¸—à¸µà¹ˆà¹„à¸¡à¹ˆà¸‹à¹‰à¸³ à¹€à¸Šà¹ˆà¸™ demo1@example.test. à¸¢à¸·à¸™à¸¢à¸±à¸™à¸„à¸³à¸ªà¸±à¹ˆà¸‡à¸‹à¸·à¹‰à¸­; à¹€à¸à¹‡à¸š order ID.
3. à¹€à¸¥à¸·à¸­à¸à¸ˆà¸³à¸¥à¸­à¸‡à¸ˆà¹ˆà¸²à¸¢à¸ªà¸³à¹€à¸£à¹‡à¸ˆ/failed/duplicate/delayed/wrong amount. à¹„à¸¡à¹ˆà¸¡à¸µà¸‚à¹‰à¸­à¸¡à¸¹à¸¥à¸šà¸±à¸•à¸£à¸«à¸£à¸·à¸­à¹€à¸‡à¸´à¸™à¸ˆà¸£à¸´à¸‡.
4. à¸”à¸¹ timeline à¸ªà¸”à¸ˆà¸™ COMPLETED; à¸à¸¥à¸±à¸šà¸¡à¸²à¸„à¹‰à¸™à¸«à¸² /track à¸”à¹‰à¸§à¸¢à¹€à¸¥à¸‚à¸­à¸­à¹€à¸”à¸­à¸£à¹Œà¹à¸¥à¸°à¸­à¸µà¹€à¸¡à¸¥à¹€à¸”à¸µà¸¢à¸§à¸à¸±à¸™.
5. Admin login/refund à¸œà¹ˆà¸²à¸™ API (à¸¢à¸±à¸‡à¹„à¸¡à¹ˆà¸¡à¸µ Admin UI); à¸”à¸¹ spec à¹à¸¥à¸° runbook. partial refund à¸„à¸‡à¸ªà¸–à¸²à¸™à¸°à¹€à¸”à¸´à¸¡; full refund à¸•à¹‰à¸­à¸‡à¸£à¸­ signed callback à¸ˆà¸¶à¸‡à¹€à¸›à¹‡à¸™ REFUNDED.

| à¸ªà¸´à¸™à¸„à¹‰à¸² | à¸£à¸²à¸„à¸² (à¸šà¸²à¸—) | à¸‚à¹‰à¸­à¸ˆà¸³à¸à¸±à¸”à¸•à¸±à¹‰à¸‡à¸•à¹‰à¸™ |
|---|---:|---|
| DIAMOND-1000 | 349.00 | à¹„à¸¡à¹ˆà¸ˆà¸³à¸à¸±à¸” |
| DIAMOND-5000 | 1,590.00 | à¹„à¸¡à¹ˆà¸ˆà¸³à¸à¸±à¸” |
| MONTHLY-PASS | 179.00 | 1 à¸•à¹ˆà¸­à¸­à¸­à¹€à¸”à¸­à¸£à¹Œ |
| FLASH-SKIN-01 | 99.00 | 100 à¸Šà¸´à¹‰à¸™; 2 à¸•à¹ˆà¸­à¸­à¸µà¹€à¸¡à¸¥ |

SAVE10 à¸¥à¸” 10% à¸ªà¸¹à¸‡à¸ªà¸¸à¸” 50 à¸šà¸²à¸— à¸‚à¸±à¹‰à¸™à¸•à¹ˆà¸³ 200 à¸šà¸²à¸— à¹ƒà¸Šà¹‰à¹„à¸”à¹‰ 10 à¸„à¸£à¸±à¹‰à¸‡à¸£à¸§à¸¡à¹à¸¥à¸° 1 à¸•à¹ˆà¸­à¸­à¸µà¹€à¸¡à¸¥; FLAT20 à¸¥à¸” 20 à¸šà¸²à¸— à¸‚à¸±à¹‰à¸™à¸•à¹ˆà¸³ 100 à¸šà¸²à¸— à¹„à¸¡à¹ˆà¸ˆà¸³à¸à¸±à¸”à¸ˆà¸³à¸™à¸§à¸™. Quote à¹„à¸¡à¹ˆà¸ˆà¸­à¸‡à¸ªà¸´à¸—à¸˜à¸´à¹Œ; create order à¸•à¸£à¸§à¸ˆà¹à¸¥à¸°à¸ˆà¸­à¸‡à¸ˆà¸£à¸´à¸‡à¹ƒà¸™ transaction.

### à¸šà¸±à¸à¸Šà¸µà¸—à¸”à¸ªà¸­à¸š (seed à¹€à¸—à¹ˆà¸²à¸™à¸±à¹‰à¸™ à¹„à¸¡à¹ˆà¹ƒà¸Šà¹ˆ credentials à¸ˆà¸£à¸´à¸‡)
| Role | Email | Password demo | à¸ªà¸´à¸—à¸˜à¸´à¹Œà¸—à¸µà¹ˆà¸¡à¸µà¸ˆà¸£à¸´à¸‡ |
|---|---|---|---|
| viewer | viewer@example.com | Viewer#2026-test | à¸­à¹ˆà¸²à¸™à¸­à¸­à¹€à¸”à¸­à¸£à¹Œ |
| support | support@example.com | Support#2026-test | à¸­à¹ˆà¸²à¸™à¸­à¸­à¹€à¸”à¸­à¸£à¹Œ |
| finance | finance@example.com | Finance#2026-test | à¸­à¹ˆà¸²à¸™à¹à¸¥à¸°à¸‚à¸­ refund |
| superadmin | superadmin@example.com | Super#2026-test | à¸­à¹ˆà¸²à¸™à¹à¸¥à¸°à¸‚à¸­ refund |

Login: POST /api/v1/admin/login (JSON email/password) à¸„à¸·à¸™ Bearer token à¸­à¸²à¸¢à¸¸ 8 à¸Šà¸±à¹ˆà¸§à¹‚à¸¡à¸‡; session hash à¸­à¸¢à¸¹à¹ˆà¹ƒà¸™ PostgreSQL. Guest track token à¸­à¸²à¸¢à¸¸ 900 à¸§à¸´à¸™à¸²à¸—à¸µ. à¹„à¸¡à¹ˆà¹ƒà¸ªà¹ˆ token à¹ƒà¸™ URL/log. Refund à¹ƒà¸Šà¹‰ Idempotency-Key, reason à¹à¸¥à¸° amount_satang; HTTP 202 à¸¢à¸±à¸‡à¹„à¸¡à¹ˆà¸¢à¸·à¸™à¸¢à¸±à¸™à¸„à¸·à¸™à¹€à¸‡à¸´à¸™. [OpenAPI](openapi.yaml) à¸­à¸˜à¸´à¸šà¸²à¸¢ schema/status/headers.

Customer: à¹€à¸›à¸´à¸” [My Orders](http://localhost:8080/my-orders), à¸‚à¸­ OTP à¹à¸¥à¹‰à¸§à¸­à¹ˆà¸²à¸™à¸­à¸µà¹€à¸¡à¸¥à¸—à¸µà¹ˆ [Mailpit](http://localhost:8025). à¸£à¸«à¸±à¸ª 6 à¸«à¸¥à¸±à¸ à¸­à¸²à¸¢à¸¸ 5 à¸™à¸²à¸—à¸µ, à¸œà¸´à¸” 5 à¸„à¸£à¸±à¹‰à¸‡à¸¥à¹‡à¸­à¸ 15 à¸™à¸²à¸—à¸µ; session cookie à¸­à¸²à¸¢à¸¸ 24 à¸Šà¸±à¹ˆà¸§à¹‚à¸¡à¸‡, logout à¸¥à¸š session à¹ƒà¸™ DB. à¹ƒà¸Šà¹‰ localhost à¸•à¸²à¸¡ CUSTOMER_ORIGIN (HTTP loopback demo à¹€à¸—à¹ˆà¸²à¸™à¸±à¹‰à¸™).

## Automated tests (one command)

à¸ˆà¸²à¸ root repository à¸•à¸´à¸”à¸•à¸±à¹‰à¸‡ Node.js 22+ à¹à¸¥à¸° Docker Compose v2; à¸£à¸±à¸™:

```sh
npm ci
npm test
```

à¸ªà¸£à¹‰à¸²à¸‡ Compose project à¹ƒà¸«à¸¡à¹ˆà¸Šà¸·à¹ˆà¸­ inblack-ci-* à¸žà¸£à¹‰à¸­à¸¡ port à¹à¸¢à¸ 18080/18081/18082/15433/18025/11025; à¸¥à¸šà¹€à¸‰à¸žà¸²à¸° test project/volumes à¸‚à¸­à¸‡à¸£à¸­à¸šà¸™à¸±à¹‰à¸™à¹€à¸¡à¸·à¹ˆà¸­à¸ˆà¸š. à¹„à¸¡à¹ˆà¹à¸•à¸°à¸‚à¹‰à¸­à¸¡à¸¹à¸¥ main stack. Lint â†’ typecheck â†’ unit â†’ integration/concurrency/contract â†’ E2E â†’ build images. GitHub Actions à¹ƒà¸Šà¹‰ suite à¹€à¸”à¸µà¸¢à¸§à¸à¸±à¸™. à¸”à¸¹ [P2.3 CI](docs/P2-ci-test.md).

## Test (host PowerShell)
à¸ˆà¸²à¸ root:
```powershell
cd apps/api
npm ci
npm test
npm run typecheck
cd ../web
npm ci
npm run typecheck
npm run build
npx playwright install chromium
cd ../..
node scripts/p0-compose-smoke.mjs
node scripts/p1-security.mjs
```
API baseline 100 unit tests à¸œà¹ˆà¸²à¸™à¸à¸±à¹ˆà¸‡à¸œà¸¹à¹‰à¸Šà¹ˆà¸§à¸¢; P1.4 HTTP/browser/SSE/Compose à¸œà¹ˆà¸²à¸™ Windows à¸•à¸²à¸¡ log. à¹ƒà¸Šà¹‰à¸ªà¸„à¸£à¸´à¸›à¸•à¹Œà¸”à¹‰à¸²à¸™à¸¥à¹ˆà¸²à¸‡à¸à¸±à¸š **à¸à¸²à¸™à¸‚à¹‰à¸­à¸¡à¸¹à¸¥à¸—à¸”à¸ªà¸­à¸šà¸§à¹ˆà¸²à¸‡à¸—à¸µà¹ˆà¸­à¸™à¸¸à¸à¸²à¸•à¹ƒà¸«à¹‰à¸¥à¹‰à¸²à¸‡à¹„à¸”à¹‰à¹€à¸—à¹ˆà¸²à¸™à¸±à¹‰à¸™**; à¸«à¹‰à¸²à¸¡à¹ƒà¸Šà¹‰à¸à¸±à¸šà¸‚à¹‰à¸­à¸¡à¸¹à¸¥à¸ˆà¸£à¸´à¸‡. à¹à¸•à¹ˆà¸¥à¸°à¸„à¸¹à¹ˆà¸¡à¸·à¸­à¸£à¸°à¸šà¸¸ env, baseline, à¸à¸²à¸£à¸«à¸¢à¸¸à¸” worker à¹€à¸‰à¸žà¸²à¸°à¸à¸£à¸“à¸µ à¹à¸¥à¸° cleanup. à¸­à¸¢à¹ˆà¸²à¸£à¸±à¸™ suites à¸—à¸µà¹ˆ truncate à¸žà¸£à¹‰à¸­à¸¡à¸à¸±à¸™. à¸«à¸²à¸à¸¥à¹‰à¸¡à¹€à¸«à¸¥à¸§à¹ƒà¸«à¹‰à¸•à¸£à¸§à¸ˆà¸ªà¸­à¸šà¸à¹ˆà¸­à¸™à¸¥à¹‰à¸²à¸‡à¸‚à¹‰à¸­à¸¡à¸¹à¸¥.

| à¸«à¸±à¸§à¸‚à¹‰à¸­ | à¸§à¸´à¸˜à¸µà¸—à¸”à¸ªà¸­à¸š |
|---|---|
| Stock/voucher/idempotency | [P0.1](docs/P0-idempotency-test.md) |
| Payment/late/refund auto | [P0.2](docs/P0-payment-test.md) |
| Worker/retry/timeout | [P0.3](docs/P0-worker-test.md) |
| Admin refund concurrency | [P0.4](docs/P0-refund-test.md) |
| Clean Compose / SMTP | [P0.5](docs/P0-compose-test.md) |
| Tracking / IDOR / rate limit | [P1.1](docs/P1-tracking-test.md) |
| SSE normal/Redis down | [P1.2](docs/P1-sse-test.md) |
| Playwright checkout/refund | [P1.3](docs/P1-storefront-test.md) |
| Headers / logs / CSP | [P1.4](docs/P1-security-test.md) |
| OTP / My Orders / cookie + CSRF | [P2.1](docs/P2-otp-test.md) |
| Prometheus metrics (read-only) | [P2.2](docs/P2-metrics-test.md) |
| Contract + automated CI | [P2.3](docs/P2-ci-test.md) |
| TH/EN + SEO | [P2.4](docs/P2-seo-test.md) |

à¸«à¸¥à¸±à¸à¸à¸²à¸™: 500 requests â†’ 100 orders/400 OUT_OF_STOCK; 20 same key â†’ 1 order; SAVE10 30 requests â†’ 10 accepted; refund concurrent pending balance; timeout after game success à¹„à¸¡à¹ˆà¸¡à¸µ POST à¸‹à¹‰à¸³; P1.2 Windows SSE 72/67ms, Redis-down 464ms; P1.4 Windows SSE 44ms; E2E 320px/noindex/checkout/refund à¹à¸¥à¸° CSP pass. Clean Compose test à¸œà¹ˆà¸²à¸™; Windows host port 18080 concurrency à¹€à¸„à¸¢ ECONNRESET à¸ªà¸­à¸‡à¸„à¸£à¸±à¹‰à¸‡ (à¸ªà¸²à¹€à¸«à¸•à¸¸à¸¢à¸±à¸‡à¹„à¸¡à¹ˆà¸¢à¸·à¸™à¸¢à¸±à¸™), same test à¹ƒà¸™ Docker network à¸œà¹ˆà¸²à¸™. à¹„à¸¡à¹ˆà¹ƒà¸Šà¹ˆ benchmark/SLA production.

**P1.5 document validation:** OpenAPI 3.0.3 à¸œà¹ˆà¸²à¸™ Swagger Parser; à¸„à¸£à¸š Fastify routes 12/12, 20 paths/21 operations à¸£à¸§à¸¡ web health à¹à¸¥à¸° simulator routes. à¸•à¸£à¸§à¸ˆ live status/content-type/schema à¹à¸¥à¸° SSE frame 20 à¸•à¸±à¸§à¸­à¸¢à¹ˆà¸²à¸‡à¸ˆà¸²à¸ stack à¹à¸¢à¸ à¸œà¹ˆà¸²à¸™à¸—à¸±à¹‰à¸‡à¸«à¸¡à¸”; à¸¢à¸±à¸‡à¹„à¸¡à¹ˆà¹ƒà¸Šà¹ˆ exhaustive contract suite à¸«à¸£à¸·à¸­ CI. à¸¥à¸´à¸‡à¸à¹Œà¸ªà¸±à¸¡à¸žà¸±à¸—à¸˜à¹Œà¹ƒà¸™à¹€à¸­à¸à¸ªà¸²à¸£à¹à¸¥à¸° git diff --check à¸œà¹ˆà¸²à¸™.

## Scope / submission checklist
| Requirement | à¸ªà¸–à¸²à¸™à¸° à¸“ checkpoint |
|---|---|
| Pricing integer satang, order checksum, state machine | Implemented + tested |
| Atomic stock/voucher, idempotency, signed webhooks, late payments | Implemented + tested |
| Durable worker, retry, DLQ, safe uncertain outcomes, refund/RBAC | Implemented + tested |
| 10-service Compose, Mailpit SMTP smoke, load balance/failover | Implemented + tested |
| Guest track, masking, rate limit, SSE/replay | Implemented + tested |
| Customer storefront + mock payment + tracking UI | Implemented + tested |
| Security headers/log allowlist/loopback-only | Implemented + tested |
| README/architecture/ADR/OpenAPI/runbook/SEO/AI log | Documentation baseline P1.5 |
| OTP + My Orders / customer cookie sessions | Implemented + tested on Windows with actual Mailpit |
| Admin UI/list/filter/audit read/manual reconciliation | Not implemented; login/refund API only |
| Reconciliation report | Not implemented; read-only diagnostic queries in RUNBOOK, provider CSV available |
| Prometheus /metrics | Implemented + tested on Windows with both API replicas |
| Contract tests / GitHub Actions | Implemented + full npm test passed on Windows; GitHub Actions run status pending verification |
| Jaeger / distributed tracing | Not implemented |
| TH/EN, SSG/ISR, hreflang, JSON-LD/OG, sitemap/robots | TH/EN + hreflang + JSON-LD/OG + sitemap/robots implemented; SSR retained (full-page SSG/ISR pending); tested on Windows |
| Formal Lighthouse/WCAG audit, native mobile, public deploy | Not implemented; browser 320px smoke only |
| design/ Claude Design export (HTML/PDF) | Pending developer's own export; no Claude Design artifact claimed |

## à¹€à¸­à¸à¸ªà¸²à¸£
- [ARCHITECTURE.md](ARCHITECTURE.md): diagram, invariants, data flow
- [ADR index](docs/adr/README.md): technical decisions
- [openapi.yaml](openapi.yaml): implemented Fastify routes and local simulator contract
- [RUNBOOK.md](RUNBOOK.md): diagnostics, DLQ, refund, reconciliation
- [SEO.md](SEO.md): implemented SEO and gaps
- [AI_LOG.md](AI_LOG.md): AI use and verified corrections

**Production warning:** seeded test credentials, simulated providers, shared DB privileges, no TLS, no admin login rate limiting/OTP; cannot use for real payments. No secrets from real systems should enter repo. No public deploy is claimed.
