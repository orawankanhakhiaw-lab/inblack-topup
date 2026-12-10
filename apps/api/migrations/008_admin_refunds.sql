-- Multiple independently idempotent refund commands per order.
ALTER TABLE payment_refund_jobs DROP CONSTRAINT payment_refund_jobs_pkey;
ALTER TABLE payment_refund_jobs ADD PRIMARY KEY (reference);
ALTER TABLE payment_refund_jobs ADD COLUMN requested_by uuid REFERENCES admin_users(id),
  ADD COLUMN reason text,
  ADD CONSTRAINT manual_refund_actor CHECK ((requested_by IS NULL AND reason IS NULL) OR
    (requested_by IS NOT NULL AND reason IS NOT NULL AND length(btrim(reason)) > 0));
CREATE INDEX payment_refunds_order_idx ON payment_refund_jobs(order_id);
ALTER TABLE payment_events ADD COLUMN reference text;
ALTER TABLE orders ADD CONSTRAINT refunded_within_paid CHECK (refunded_satang <= paid_satang);

CREATE TABLE admin_sessions (
 token_hash text PRIMARY KEY,
 admin_id uuid NOT NULL REFERENCES admin_users(id),
 expires_at timestamptz NOT NULL DEFAULT now()+interval '8 hours'
);
CREATE TABLE admin_audit_logs (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor_id uuid NOT NULL REFERENCES admin_users(id),
 action text NOT NULL,
 order_id text NOT NULL REFERENCES orders(id),
 reason text NOT NULL CHECK (length(btrim(reason)) > 0),
 metadata jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER admin_audit_append_only BEFORE UPDATE OR DELETE ON admin_audit_logs
 FOR EACH ROW EXECUTE FUNCTION forbid_modification();
