# ADR 010 — Customer OTP and session ownership

## สรุปภาษาไทย / Thai reading guide

OTP digest และการใช้ครั้งเดียวใน PostgreSQL transaction; บังคับ cooldown/expiry/lock และ Redis IP limit. Session token hash, cookie Secure/HttpOnly/SameSite, exact Origin และ CSRF; เฉพาะเจ้าของดูรายการและ SSE; Mailpit เป็นระบบจำลอง.

**Decision:** One PostgreSQL row per normalized email, locked in a transaction. OTP is random six digits, HMAC bound to email (separate shared demo secret), expires in 5 minutes; five failed verifications lock 15 minutes even on resend. Resend cooldown 60 seconds. Successful verify consumes digest and creates session in same commit; concurrent replays cannot create another session. Redis fixed-window IP limits (10 sends / 30 verifies per minute) fail closed. SMTP via Mailpit; no user enumeration based on whether an order exists. SMTP failure may leave an unused challenge until cooldown.

**Session:** random 256-bit token, hash stored, expires after 24 hours. Host-only __Host- cookie, HttpOnly/Secure/SameSite=Strict. Exact configured Origin for all auth POST; HMAC session-bound CSRF token for logout. Read routes scope by verified email, foreign order returns uniform 404 including SSE. Existing bearer takes precedence if supplied, no fallback to cookie on invalid bearer. SSE rechecks auth on each pass. Admin login remains unchanged.

**Tradeoffs:** Local SMTP and loopback HTTP only, default secret demo-only; not a production auth service. Expired rows retained for maintenance; list uses bounded offset pagination (20/page), may shift while orders change, not the admin cursor contract. Current includes FAILED/NEEDS_REVIEW until resolved; past includes COMPLETED/EXPIRED/PAYMENT_FAILED/REFUNDED, late settlement can move an order.
