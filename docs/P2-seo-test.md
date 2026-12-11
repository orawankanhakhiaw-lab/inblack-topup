# P2.4 TH/EN and SEO checks

## สรุปภาษาไทย / Thai reading guide

ตรวจไทย/อังกฤษ alias, canonical/hreflang, Product/Offer JSON-LD จาก DB, OG 1200×630, sitemap, robots, noindex, language switching และ checkout ที่ 320px. CSP nonce ยังเปิดใช้งาน; SSG/ISR เต็มหน้าเป็นข้อจำกัด.

อ่านคำสั่ง PowerShell และผลทดสอบจริงด้านบน โดยไม่เปลี่ยนตัวเลขหรือหลักฐานเดิม. / Commands and observed evidence are preserved above.

Run on a ready development Compose stack. Read-only tests (catalog and quote; no order creation, no DB reset).

```powershell
cd apps/web
npm ci
npm run typecheck
npm run build
npx playwright install chromium
cd ../..
docker compose up -d --build web
docker compose up -d --force-recreate proxy
$env:P0_TEST_BASE_URL = "http://localhost:8080"
node apps/web/scripts/p2-seo.mjs
node scripts/p1-security.mjs
```

Expected: BOTH languages and legacy routes, canonical + reciprocal hreflang, Product/Offer structured data matching live catalog, unique nonce, dynamic OG PNG 1200x630, public-only sitemap, private noindex and robots exclusions; browser quote, language switching, private forms at 320px. The same test runs in isolated CI.

PUBLIC_SITE_URL must match the externally visible origin (defaults to http://localhost:8080); set the test env variable too when using a different canonical origin.

Limitation: full-page SSG/ISR intentionally not implemented; existing per-response nonce CSP and live SSR remain. Product data is not hardcoded. No Lighthouse score or public search indexing claim.

## Assistant verification — 2026-12-10
- Next production build and TypeScript passed; root lint passed.
- Read-only HTTP and Chromium suite passed against standalone Next.js and Fastify with fresh embedded PostgreSQL, actual migrations/seed and local HTTP proxy (Redis/SMTP stubs; not a Compose or full regression run).
- Windows Compose and Nginx security regression pending.

## Windows verification - 2026-12-10
- All 10 Compose services running and API ready.
- All SEO and localization checks passed.
- Browser language switching, checkout quote and 320px passed.
- Security HTTP and Compose regression passed.
- Full-page SSG/ISR remains a documented limitation.
