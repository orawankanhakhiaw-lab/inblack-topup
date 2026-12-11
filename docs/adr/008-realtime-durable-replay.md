# ADR 008 — SSE with durable replay and Redis wakeups

## สรุปภาษาไทย / Thai reading guide

order_events เป็นข้อมูลถาวรและเรียง seq. หลัง commit PostgreSQL แจ้ง worker bridge ไป Redis Pub/Sub เพื่อปลุก API; API อ่านจาก DB ตาม cursor. เมื่อ notification หลุด ใช้ polling fallback; SSE recheck auth และ replay ไม่ซ้ำ.

Status: implemented for P1.2 (2026-12-10).

## Context
Requirements 8.1/8.3: live update within 2 seconds across API replicas;
reconnect with Last-Event-ID must replay missing events without duplicates/gaps.
Redis Pub/Sub alone is transient and a publish before transaction commit can
announce rolled-back state.

## Decision
- PostgreSQL order_events remains the source of truth, sequence is per order.
  Migration 009 adds an AFTER INSERT trigger with pg_notify. PostgreSQL emits
  notification only after commit; rolled-back inserts announce nothing.
  Existing business transactions are not changed.
- Worker LISTENs using a dedicated PostgreSQL connection and publishes only
  order ID to Redis channel inblack:order-events. Failure/restart loses hints
  without losing durable events. Listener reconnects; Redis is best effort.
- Each API uses one dedicated Redis subscriber shared by its SSE clients.
  Wake signals trigger DB query for seq > cursor, ascending, batches of 100;
  missed or duplicated Redis messages do not change the cursor. A 500ms DB
  polling fallback also closes race between registration and initial read.
- GET /api/v1/orders/{id}/events reuses P1.1 authorization. No token in URL.
  Initial GET checks existence and cursor before opening stream. Invalid,
  negative or future Last-Event-ID -> 400; no authorization -> uniform 404.
  No header starts from seq 0. Frame is event: status, id: seq, data containing
  only seq, status, badge, created_at. No raw PII, actor IDs, reasons or metadata.
- Revalidate authorization before reads and before sending each batch.
  Admin session is checked in PostgreSQL. Guest token uses Redis; when Redis
  unavailable, fail closed on guest authorization (503 before headers, close
  an already-open stream). Authorized admin can replay by DB polling while
  Redis is down. On reconnect send Last-Event-ID with Bearer credentials.
- No-store, no-transform, X-Accel-Buffering no; existing Nginx API buffering
  disabled. Heartbeat every 15s; bounded backpressure and 64 streams per API.
  Shutdown destroys active streams and disconnects subscriber. X-Instance
  response header enables cross-replica test/observability.
- Cursor advances only after server writes a frame; client must persist/update
  cursor only after parsing the whole frame. Network loss can redeliver a
  frame if client reconnects with an older cursor; deduplicate by seq.
  Authorization changes close stream rather than emit private error details.
  Frontend should use fetch streaming for Bearer/Last-Event-ID, not a token URL.

## Trade-offs and limitations
Polling per stream is simple but costs DB reads; cap connections for this
assignment. Latency target measured under local test, not a universal SLA;
high-load production scaling, dashboards, OTP cookie sessions and frontend
tracking UI remain separate work. Partial refunds do not change order status
until full; this SSE stream is status events only, not a financial ledger.
