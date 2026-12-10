-- One durable fulfillment record per order line (never retry another line already completed).
CREATE TABLE fulfillment_jobs (
 order_item_id uuid PRIMARY KEY REFERENCES order_items(id),
 order_id text NOT NULL REFERENCES orders(id),
 reference text UNIQUE NOT NULL,
 state text NOT NULL DEFAULT 'READY' CHECK (state IN ('READY','DISPATCHING','SUCCEEDED','DEAD')),
 attempts integer NOT NULL DEFAULT 0 CHECK (attempts>=0),
 provider_attempts_before integer NOT NULL DEFAULT 0 CHECK (provider_attempts_before>=0),
 next_attempt_at timestamptz NOT NULL DEFAULT now(),
 started_at timestamptz NOT NULL DEFAULT now(),
 last_error text,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX fulfillment_jobs_due_idx ON fulfillment_jobs(order_id,next_attempt_at) WHERE state IN ('READY','DISPATCHING');
CREATE TABLE fulfillment_dead_letters (
 order_item_id uuid PRIMARY KEY REFERENCES fulfillment_jobs(order_item_id),
 order_id text NOT NULL REFERENCES orders(id),
 reference text NOT NULL,
 reason text NOT NULL,
 uncertain boolean NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
