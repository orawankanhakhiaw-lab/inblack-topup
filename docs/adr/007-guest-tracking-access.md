# ADR 007: Guest order access and enumeration protection

## สรุปภาษาไทย / Thai reading guide

ไม่ให้ checksum เป็น credential; ต้องเลขและอีเมลตรงกันจึงได้ token 15 นาทีที่ hash ใน Redis; ผูกกับออเดอร์เดียว. 404 เหมือนกันและ timing floor; rate limit ที่แชร์ข้าม replica, XFF ถูกเขียนใหม่; Redis ล่ม guest fail closed.

Status: implemented for P1.1 (2026-12-10).

## Context
Requirements 8.1 and 8.4: GET order detail is owner/admin only (others 404);
guest POST track takes order_id + email; same failure message and comparable
latency for missing order vs wrong email; 10/min/IP and 5/min/order_id,
429 with Retry-After. An order ID checksum is not authentication.

## Decision
- Guest track normalizes ID/email; queries the pair using one parameterized query.
  Wrong email, unknown/invalid order and unauthorized detail produce
  404 ORDER_NOT_FOUND with identical problem detail (unique request_id differs).
  Lookup responses have an independent minimum 200–230 ms duration; this
  mitigates enumeration, not a guarantee of constant-time behavior under load.
- A successful lookup returns a random 256-bit opaque tracking_token scoped to
  exactly that order. Store SHA-256(token) as Redis key with the order ID and
  900-second TTL; no email/password/token plaintext in the key. Send it as
  Authorization: Bearer on GET, never in URL. A missing or expired token cannot
  authorize any order. Browser integration should keep it in memory only.
- Active, non-expired existing admin bearer sessions may read order details.
  All detail/track responses use an explicit field allowlist, mask email and
  game UID for every role, omit internal actors, metadata and reasons, and
  send Cache-Control: no-store. This endpoint is not the future full admin UI.
- Rate limit uses Redis TIME plus atomic Lua sliding-window sorted sets shared
  by both replicas (10/min/IP, 5/min/order). Request denied by order quota still
  consumes IP capacity; attempts blocked by IP don't extend window.
  Return 429 RATE_LIMITED and Retry-After (seconds).
- Nginx overwrites X-Forwarded-For using its remote address, not user input.
  Fastify trusts only one proxy hop. API ports are not published; if topology
  changes, revisit this trust boundary. IP may be shared behind a NAT.
- Redis unavailable: reject guest lookup and guest token reads with 503;
  do not bypass limits or authorization. Admin read still checks the DB
  independently. Redis restart may invalidate ephemeral capabilities.
- No changes to existing order creation, pricing, state transitions or
  payment/refund semantics. No new PostgreSQL migration required.

## Remaining
Guest lookup is intentionally order ID + email (per assignment), not proof of
email ownership. OTP customer login and httpOnly/Secure/SameSite sessions/CSRF
remain later work. SSE must reuse authorizeOrder and apply expiry checks.
Guest tokens are not a substitute for customer account sessions. TLS and
remaining security headers/logging hardening are future work.
