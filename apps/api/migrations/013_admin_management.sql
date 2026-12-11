-- Version only administrative changes; stock/usage writes continue independently.
ALTER TABLE products ADD COLUMN config_version integer NOT NULL DEFAULT 1 CHECK(config_version>0);
ALTER TABLE vouchers ADD COLUMN config_version integer NOT NULL DEFAULT 1 CHECK(config_version>0);
ALTER TABLE admin_users ADD COLUMN config_version integer NOT NULL DEFAULT 1 CHECK(config_version>0);
CREATE TABLE management_audit_logs (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor_id uuid NOT NULL REFERENCES admin_users(id),
 resource text NOT NULL CHECK(resource IN ('products','vouchers','admins')),
 target text NOT NULL,
 reason text NOT NULL CHECK(length(btrim(reason))>0),
 before_data jsonb,
 after_data jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER management_audit_append_only BEFORE UPDATE OR DELETE ON management_audit_logs
 FOR EACH ROW EXECUTE FUNCTION forbid_modification();
