# ADR 009 — Nonce CSP and local demo boundary

## สรุปภาษาไทย / Thai reading guide

เลือก nonce ใหม่ทุกหน้าและไม่ใช้ unsafe-inline/eval; logs ใช้ allowlist ไม่เก็บข้อมูลลับ; ผูกพอร์ตกับ loopback. เพราะ nonce ต่อคำขอต้องใช้ SSR/no-store จึงแลก SSG/ISR เต็มหน้า; ยังไม่อ้าง production.

Status: accepted (P1.4; checkpoint 4f3f676).

## Decision
Generate random nonce per request via Next proxy; set request CSP for renderer and response CSP for browser. Dynamic layout and no-store ensure nonce not reused by cached HTML. Nginx forwards upstream CSP once and applies restrictive default for APIs/errors and security headers. API log only route template/status/duration/request ID; redact error details. Nginx safe access logs omit URLs/IP/headers. Bind published ports to loopback, reject production APP_ENV for mock stack.

## Alternatives
Unsafe-inline defeats inline script defense; static SSR/ISR with per-request nonce is inconsistent. Public development services with known test credentials and shared DB are unsafe.
## Tradeoff
Dynamic render instead of SSG/ISR; production devtool restrictions (unsafe-eval only Next development). No HSTS on HTTP localhost. Critical infrastructure logs and DB may still hold sensitive diagnostics; no real data. Future production requires TLS, independent secrets/least privilege, real provider, admin login hardening. Browser parser-inserted script blocked, full checkout and SSE regression passed. See [P1 security test](../P1-security-test.md).
