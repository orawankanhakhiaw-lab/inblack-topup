-- Inbox: durable deduplication for provider events; preserve the actual payload for reconciliation.
CREATE TABLE payment_events (
 event_id text PRIMARY KEY,
 order_id text NOT NULL REFERENCES orders(id),
 type text NOT NULL CHECK (type IN ('payment.succeeded','payment.failed','payment.refunded')),
 amount_satang integer NOT NULL CHECK (amount_satang >= 0),
 currency text NOT NULL CHECK (currency = 'THB'),
 occurred_at timestamptz NOT NULL,
 request_hash text NOT NULL,
 outcome text NOT NULL DEFAULT 'PROCESSING',
 received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payment_events_order_idx ON payment_events(order_id);
ALTER TABLE orders ADD COLUMN paid_satang integer NOT NULL DEFAULT 0 CHECK (paid_satang >= 0);
-- Durable automatic refund command. Provider receives a stable reference, even after API restarts.
CREATE TABLE payment_refund_jobs (
 order_id text PRIMARY KEY REFERENCES orders(id),
 reference text UNIQUE NOT NULL,
 amount_satang integer NOT NULL CHECK (amount_satang > 0),
 state text NOT NULL DEFAULT 'PENDING' CHECK (state IN ('PENDING','CONFIRMED')),
 attempts integer NOT NULL DEFAULT 0,
 next_attempt_at timestamptz NOT NULL DEFAULT now()
);
