-- 004: ตารางกันการส่งคำขอซ้ำ (Idempotency-Key)
-- ใช้กับ POST /orders และ POST /admin/orders/{id}/refund

CREATE TABLE idempotency_keys (
  scope           text        NOT NULL,   -- คำขอประเภทไหน เช่น 'orders.create' (คีย์เดียวกันคนละประเภท ไม่ชนกัน)
  idem_key        text        NOT NULL,   -- ค่าจาก header Idempotency-Key
  request_hash    text        NOT NULL,   -- sha256 ของ body ไว้เทียบว่า "body เดิม" หรือไม่
  response_status integer,                -- ผลที่ตอบไปครั้งแรก (status)
  response_body   text,                   -- ผลที่ตอบไปครั้งแรก (body) เก็บเป็น text ไม่ใช่ jsonb เพื่อส่งซ้ำได้ "ทุกไบต์เหมือนเดิม"
  created_at      timestamptz NOT NULL DEFAULT now(),
  expires_at      timestamptz NOT NULL DEFAULT now() + interval '48 hours',  -- โจทย์ให้เก็บอย่างน้อย 24 ชม.
  PRIMARY KEY (scope, idem_key),
  CONSTRAINT idem_key_length       CHECK (length(idem_key) BETWEEN 1 AND 255),
  CONSTRAINT response_both_or_none CHECK ((response_status IS NULL) = (response_body IS NULL)),
  CONSTRAINT response_status_valid CHECK (response_status IS NULL OR response_status BETWEEN 100 AND 599)
);

-- ให้งานลบคีย์เก่าหาแถวที่หมดอายุได้เร็ว
CREATE INDEX idempotency_keys_expires_idx ON idempotency_keys (expires_at);
