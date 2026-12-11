# P2.3 — Contract tests and GitHub Actions

## สรุปภาษาไทย / Thai reading guide

npm test จาก root รัน lint, typecheck, unit, contract, integration, browser E2E และ build image บน Compose แยก; ใช้พอร์ตเฉพาะและ cleanup project ตัวเอง. OpenAPI validation ตรวจ schema และ operation coverage ที่เลือก ไม่ใช่ exhaustive ทุก status.

อ่านคำสั่ง PowerShell และผลทดสอบจริงด้านบน โดยไม่เปลี่ยนตัวเลขหรือหลักฐานเดิม. / Commands and observed evidence are preserved above.

## One-command full test

Requirements: Git, Node.js 22+, npm, Docker with Compose v2, access to package/image registries and Playwright browser download. Linux local browsers may need system dependencies (CI installs with --with-deps).

From repository root:

```sh
npm ci
npm test
```

The test runner selects a fresh random Compose project name, checks dedicated host ports (18080, 18081, 18082, 15433, 18025, 11025) are free, and overrides demo configuration. Existing normal Compose project/volumes are not used. The suite performs lint, OpenAPI schema validation, API/web typecheck, API unit tests, Playwright browser installation, clean Compose build/start, integration/concurrency/contract, browser E2E, final image build. It removes only the generated project and volumes on completion/failure. No real payment, email delivery, admin account or production environment.

The concurrency suite runs inside the test Docker network with explicit P0_TEST_NETWORK=compose (avoids observed Windows host connection resets). Worker modes and Redis outage are recreated in isolation; test database and cache cleanup is sequential. The runner waits actual 60-second mock payment delivery. Never run the destructive individual tests against non-disposable data.

## Contract coverage

```sh
npm run contract:spec
```

Swagger Parser validates OpenAPI, dereferences references; Ajv compiles each documented response schema and validates real status, media type and JSON/text response payload without coercion. SSE checks a complete status frame against StatusEvent. 27/27 operation IDs covered, selected success/error responses (44 actual HTTP cases). Includes product/quote/order/idempotency/track/SSE/payment/admin refund/simulator/OTP/session/my-orders/metrics. No claim of all possible 99 status/content-type combinations, exhaustive schema constraints, nor every undocumented proxy failure.

Live contract (mutates/reset disposable DB) is run by npm test; do not point it at main DB. Contract case count and operation coverage fail the run if an operation is added without coverage.

## GitHub Actions

Workflow .github/workflows/ci.yml triggers main push, pull request and manual dispatch. Read-only repository permissions, Node 22, locked installations, lint/spec → typecheck → unit → isolated integration → E2E → build images. No secrets required. Concurrent superseded workflows canceled. Check Actions tab after push: final submitted commit must be green. CI is not considered passed until actual workflow succeeds.

## Verification evidence

- Local ESLint, OpenAPI 3.0.3: 27 operations, 99 response schemas compiled; API/web typecheck, 100 unit tests, API and Next production build passed.
- Local live contract: 44 responses, 27/27 operations, cleanup passed. Real PostgreSQL 16, actual Fastify routes, Next standalone, mock providers and payment/fulfillment worker functions. Test HTTP proxy, Redis stub and local SMTP sink used only for this schema check; not a Redis/concurrency/Docker CI claim.
- Windows full isolated Compose suite and GitHub Actions are pending verification.

## Windows verification - 2026-12-10
- Full npm test suite passed.
- All 6 application images built successfully.
- Isolated Compose cleanup passed 13/13.
- ALL CI CHECKS PASSED.
