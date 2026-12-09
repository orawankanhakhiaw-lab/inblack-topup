-- 005: ผู้ใช้หลังบ้าน (admin) และบทบาท (RBAC)
-- pgcrypto = ชุดเครื่องมือเข้ารหัสของ Postgres ใช้ทำ "ค่าย่อรหัสผ่านแบบ bcrypt"
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE admin_users (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text        NOT NULL UNIQUE,
  password_hash text        NOT NULL,          -- ค่าย่อ bcrypt (ไม่เก็บรหัสผ่านจริง)
  role          text        NOT NULL,
  active        boolean     NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT admin_email_lowercase CHECK (email = lower(email) AND length(email) > 0),
  -- สิทธิ์ซ้อนกันเป็นชั้น: viewer < support < finance < superadmin
  CONSTRAINT admin_role_valid CHECK (role IN ('viewer', 'support', 'finance', 'superadmin'))
);
