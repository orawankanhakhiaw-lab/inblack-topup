# SEO / accessibility status

Current local demo at 4f3f676; not a public deployment. The following is an honest implementation report rather than a claim of SEO 100.

| Item | Actual implementation |
|---|---|
| Crawlable catalog | Next server rendering loads live products through internal API; HTML includes product titles/SKUs |
| Product URLs | /products/[slug]; notFound when slug unknown (backend failure shows error page, not a 404) |
| Basic metadata | root layout title "InBlack Top-Up | Game Store", description in Thai, lang=th |
| Tracking privacy | /track metadata robots noindex,nofollow; no ID/email/token in URL, token only memory; protected API no-store, masked PII |
| CSP and caching | nonce per request, dynamic rendering/no-store; public product API cache max-age=5, browser stock refresh |
| Mobile/responsiveness | Playwright viewport 320px checked no horizontal overflow in storefront/track; keyboard focus, reduced motion, OS dark/light CSS |
| Accessibility | form labels, errors, aria-live timeline; no formal WCAG 2.2 AA audit |
| Lighthouse | not measured; no score claimed |
| TH/EN, /th /en, hreflang | not implemented |
| SSG/ISR | not implemented; nonce CSP requires dynamic document render in current design |
| Per-product unique metadata, canonical, JSON-LD Product+Offer, dynamic OG | not implemented |
| sitemap.xml / robots.txt | not implemented; exclude tracking/admin/my-orders when added |
| My Orders | /my-orders noindex,nofollow, no-store, authenticated API; cookie not in URL |
| Admin private pages | not implemented; future noindex + auth (robots rules are not security) |

## Reproduce checks on running development stack
```powershell
curl.exe -s http://localhost:8080/track | Select-String "noindex"
curl.exe -s http://localhost:8080/products/diamond-1000 | Select-String "1,000 Diamonds"
node scripts/p1-security.mjs
```
Playwright test verifies 320px and noindex; see [P1 storefront](docs/P1-storefront-test.md) and [P1 security](docs/P1-security-test.md).

## Next steps
Choose public canonical origin only after actual deployment plan; exclude private routes from sitemap; add localized route mapping, product metadata and valid structured data derived from server catalog; test Lighthouse mobile, WCAG keyboard/error announcements and mixed content. Resolve CSP nonce vs public-page caching deliberately (do not relax CSP just to enable ISR). No URLs in search index should contain credentials.
