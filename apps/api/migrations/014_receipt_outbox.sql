-- Transactional outbox: one logical receipt per accepted payment/order.
CREATE TABLE receipt_jobs (
 order_id text PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
 state text NOT NULL DEFAULT 'PENDING' CHECK(state IN ('PENDING','SENT','DEAD')),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0),
 next_attempt_at timestamptz NOT NULL DEFAULT now(),
 sent_at timestamptz
);
CREATE INDEX receipt_jobs_due ON receipt_jobs(next_attempt_at) WHERE state='PENDING';
