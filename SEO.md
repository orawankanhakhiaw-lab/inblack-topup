# SEO / accessibility status

## สรุปภาษาไทย / Thai reading guide

- หน้า /th และ /en ใช้ SSR ดึงสินค้าและราคา live; URL เดิมเป็น alias ภาษาไทย; canonical และ hreflang ชี้ภาษาที่ถูกต้อง
- Product/Offer JSON-LD ใช้ราคา THB จากสตางค์จริง; OG สร้างภาพ 1200×630 จากสินค้า; sitemap รวมหน้าสาธารณะและ robots.txt กันเส้นทางส่วนตัว
- Track, My Orders และ Admin ใช้ noindex,nofollow; robots ไม่ใช่ระบบอนุญาตสิทธิ์ และไม่รับประกันการลบจากดัชนี
- CSP nonce สุ่มต่อเอกสาร ปิด unsafe-inline/eval และใช้ no-store; จึงยังไม่รองรับ SSG/ISR เต็มหน้า ไม่ลดความปลอดภัยเพื่ออ้างว่าทำเสร็จ
- ทดสอบภาษา/metadata และ 320px ด้วย p2-seo.mjs และ p1-security.mjs; มีผล Lighthouse และ axe อัตโนมัติใน P3.4; ยังไม่ได้รับการรับรอง WCAG หรือ public indexing.

Local development demo, not a public deployment. P2.4 implements localized, crawlable SSR without relaxing P1.4 nonce CSP.

| Item | Actual implementation |
|---|---|
| Crawlable catalog | Next SSR loads live products through internal API; HTML includes product titles/SKUs |
| TH/EN | /th and /en; localized product, track and My Orders routes; matching html lang; visible switch preserves page path without credentials |
| Legacy URLs | / and /products/[slug] remain Thai aliases; canonical points to /th equivalents |
| Metadata | Localized home and unique product metadata, canonical + reciprocal th/en/x-default hreflang |
| Product/Offer JSON-LD | Live integer-satang price formatted as THB decimal, SKU, availability, image and canonical Offer URL; safely escaped and nonced |
| Dynamic OG | /og/[slug] renders 1200×630 PNG using real product name, price and SKU |
| sitemap.xml | Both public localized home/product paths and hreflang, excludes private/API routes |
| robots.txt | Disallows private paths and API; references sitemap |
| Tracking / My Orders | Both locales and legacy pages noindex,nofollow; private API protection unchanged. Robots rules are not authorization or a guarantee of deindexing |
| CSP and caching | Fresh nonce per document; dynamic SSR and no-store preserved. Browser stock refresh every 5 seconds |
| SSG/ISR | **Not implemented**: current per-document nonce CSP requires request-time rendering. Do not weaken CSP to claim SSG/ISR |
| Mobile | 320px browser checks; keyboard focus, reduced motion, OS dark/light CSS |
| Accessibility | Labels, errors, live timeline, keyboard skip link, zero selected axe violations in 16 local page/theme samples; no formal WCAG 2.2 AA certification |
| Lighthouse | Local mobile lab: home TH 98/100 performance; EN product 100/100; both 100 accessibility/best-practices/SEO. See P3.4 report. |
| Admin UI | /admin noindex,nofollow and no-store; data APIs require active admin bearer session |

Configure PUBLIC_SITE_URL as an HTTP(S) origin (no path/query/credentials), default http://localhost:8080 for the local demo. Canonical links do not trust incoming Host headers. Set the actual HTTPS origin only when deploying.

## Reproduce
```powershell
$env:P0_TEST_BASE_URL = "http://localhost:8080"
node apps/web/scripts/p2-seo.mjs
node scripts/p1-security.mjs
```
See [P2 SEO checks](docs/P2-seo-test.md). No orders are created by this test. For full isolation use npm test from the root.

## Remaining work
Resolve nonce vs static public-page caching with a deliberately designed alternative CSP and verified security; complete manual accessibility and real-user performance audits. No public hosting or indexing result is claimed.

See [P3.4 before/after audit / รายงานก่อน–หลัง](docs/P3-a11y-test.md). Results are lab samples, not field metrics or certification.

## P4.5 / การปรับ SEO
Product metadata/body share a request-local detail fetch; OG fetches only the requested slug. SSR/no-store retained for nonce CSP; full-page SSG/ISR remains an explicit gap. Windows P4.5 product scores 90/100/96/100, home 88/100/96/100; measured once, not guaranteed. / ลดข้อมูลที่ดึงเฉพาะสินค้าที่ต้องการ แต่ยังไม่ทำ SSG/ISR และคะแนนหน้าสินค้า 90/100/96/100 ผ่านในการทดสอบล่าสุด ดู [P4.5](docs/P4-remaining-test.md).
