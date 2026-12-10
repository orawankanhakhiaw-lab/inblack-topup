CREATE TABLE customer_otp (
 email text PRIMARY KEY,
 digest text,
 expires_at timestamptz NOT NULL DEFAULT now(),
 sent_at timestamptz,
 attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
 locked_until timestamptz
);
CREATE TABLE customer_sessions (
 token_hash text PRIMARY KEY,
 email text NOT NULL,
 expires_at timestamptz NOT NULL
);
CREATE INDEX customer_session_expiry_idx ON customer_sessions(expires_at);
CREATE INDEX orders_email_created_idx ON orders(email,created_at DESC,id DESC);
