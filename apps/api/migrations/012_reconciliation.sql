-- Report runs are append-only; no changes to payment events, orders or provider data.
CREATE TABLE reconciliation_runs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 actor_id uuid NOT NULL REFERENCES admin_users(id),
 csv_sha256 text NOT NULL CHECK (csv_sha256 ~ '^[0-9a-f]{64}$'),
 summary jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER reconciliation_runs_append_only BEFORE UPDATE OR DELETE ON reconciliation_runs
 FOR EACH ROW EXECUTE FUNCTION forbid_modification();
CREATE INDEX reconciliation_runs_created_idx ON reconciliation_runs(created_at DESC,id DESC);
