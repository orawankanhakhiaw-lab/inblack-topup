-- 003: ออเดอร์ (orders), รายการในออเดอร์ (order_items), สมุดบันทึกสถานะ (order_events)

-- รายชื่อสถานะไว้ที่เดียว ใช้ซ้ำได้ทุกตารางที่เก็บสถานะ (ต้องตรงกับ order-status.ts)
CREATE DOMAIN order_status AS text
  CONSTRAINT order_status_valid CHECK (VALUE IN (
    'PENDING_PAYMENT', 'PAID', 'IN_QUEUE', 'IN_PROGRESS', 'COMPLETED',
    'EXPIRED', 'PAYMENT_FAILED', 'FAILED', 'REFUNDED', 'NEEDS_REVIEW'
  ));

CREATE TABLE orders (
  id               text         PRIMARY KEY,                      -- ORD-XXXXXXXXXXXXX-CCC (เลขที่ลูกค้าเห็น)
  email            text         NOT NULL,                         -- เก็บตัวพิมพ์เล็กเสมอ (ไม่งั้นนับสิทธิ์ต่ออีเมลเพี้ยน)
  game_uid         text         NOT NULL,
  status           order_status NOT NULL DEFAULT 'PENDING_PAYMENT',
  payment_method   text         NOT NULL,
  voucher_code     text         REFERENCES vouchers (code),
  -- ราคาที่ "ล็อก" ตอนสร้างออเดอร์ (หน่วยสตางค์) : แก้ราคาสินค้าทีหลังก็ไม่กระทบออเดอร์เดิม
  subtotal_satang  integer      NOT NULL,
  discount_satang  integer      NOT NULL,
  net_satang       integer      NOT NULL,
  fee_satang       integer      NOT NULL,
  total_satang     integer      NOT NULL,
  vat_satang       integer      NOT NULL,
  refunded_satang  integer      NOT NULL DEFAULT 0,               -- ยอดที่คืนสะสม
  expires_at       timestamptz  NOT NULL,                         -- หมดเวลาจ่ายเงิน
  created_at       timestamptz  NOT NULL DEFAULT now(),
  updated_at       timestamptz  NOT NULL DEFAULT now(),

  CONSTRAINT order_id_format CHECK (id ~ '^ORD-[0-9]{13}-[0-9]{3}$'),
  -- เลข 3 หลักท้ายต้องเท่ากับ (เลข 13 หลัก mod 997)  ; CASE กันไม่ให้แปลงเลขตอนรูปแบบผิด
  CONSTRAINT order_id_checksum CHECK (
    CASE WHEN id ~ '^ORD-[0-9]{13}-[0-9]{3}$'
         THEN (substr(id, 5, 13)::bigint % 997) = substr(id, 19, 3)::int
         ELSE false END
  ),
  CONSTRAINT email_lowercase    CHECK (email = lower(email) AND length(email) > 0),
  CONSTRAINT game_uid_not_empty CHECK (length(btrim(game_uid)) > 0),
  CONSTRAINT payment_method_valid CHECK (payment_method IN ('PROMPTPAY', 'TRUEMONEY', 'CREDIT_CARD')),
  CONSTRAINT amounts_not_negative CHECK (
    subtotal_satang >= 0 AND discount_satang >= 0 AND net_satang >= 0
    AND fee_satang >= 0 AND total_satang >= 0 AND vat_satang >= 0
  ),
  CONSTRAINT net_is_subtotal_minus_discount CHECK (net_satang = subtotal_satang - discount_satang),
  CONSTRAINT total_is_net_plus_fee          CHECK (total_satang = net_satang + fee_satang),
  CONSTRAINT vat_within_total               CHECK (vat_satang <= total_satang),
  -- ด่านสุดท้ายของ invariant ข้อ 3: คืนเงินสะสมห้ามเกินยอดที่จ่าย
  CONSTRAINT refunded_within_total          CHECK (refunded_satang >= 0 AND refunded_satang <= total_satang)
);

CREATE INDEX orders_email_idx          ON orders (email);
CREATE INDEX orders_created_idx        ON orders (created_at DESC, id DESC);
CREATE INDEX orders_status_created_idx ON orders (status, created_at DESC, id DESC);
-- ให้งานหาออเดอร์หมดอายุ เปิดดูเฉพาะออเดอร์ที่ยังรอจ่ายเงิน
CREATE INDEX orders_pending_expiry_idx ON orders (expires_at) WHERE status = 'PENDING_PAYMENT';

CREATE TABLE order_items (
  id                uuid    PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id          text    NOT NULL REFERENCES orders (id),
  product_id        uuid    NOT NULL REFERENCES products (id),
  sku               text    NOT NULL,                  -- สำเนา ณ ตอนสั่ง
  name              text    NOT NULL,                  -- สำเนา ณ ตอนสั่ง
  unit_price_satang integer NOT NULL,                  -- ราคาต่อชิ้นที่ล็อกแล้ว
  quantity          integer NOT NULL,
  CONSTRAINT item_price_not_negative CHECK (unit_price_satang >= 0),
  CONSTRAINT item_quantity_positive  CHECK (quantity > 0),
  CONSTRAINT one_row_per_product     UNIQUE (order_id, product_id)
);

-- สมุดบันทึกการเปลี่ยนสถานะ: เขียนเพิ่มได้อย่างเดียว (append-only)
CREATE TABLE order_events (
  id          bigint       GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id    text         NOT NULL REFERENCES orders (id),
  seq         integer      NOT NULL,                   -- ลำดับของเหตุการณ์ "ภายในออเดอร์นี้" 1,2,3... (ใช้เป็น Last-Event-ID ของ SSE)
  from_status order_status,                            -- NULL = ตอนสร้างออเดอร์
  to_status   order_status NOT NULL,
  actor_type  text         NOT NULL,
  actor_id    text         NOT NULL,
  reason      text         NOT NULL,
  metadata    jsonb        NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT event_seq_positive CHECK (seq >= 1),
  CONSTRAINT event_actor_valid  CHECK (actor_type IN ('system', 'provider', 'customer', 'admin')),
  CONSTRAINT event_reason_not_empty CHECK (length(btrim(reason)) > 0),
  CONSTRAINT one_seq_per_order  UNIQUE (order_id, seq)
);

CREATE FUNCTION forbid_modification() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'table % is append-only', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER order_events_append_only
  BEFORE UPDATE OR DELETE ON order_events
  FOR EACH ROW EXECUTE FUNCTION forbid_modification();
