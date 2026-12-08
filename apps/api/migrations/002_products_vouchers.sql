-- 002: ตารางสินค้า (products) และโค้ดส่วนลด (vouchers)
-- หลักคิด: ให้ "ฐานข้อมูลเอง" ปฏิเสธค่าที่ผิด (constraint) เป็นด่านสุดท้าย
-- ต่อให้โค้ดของเรามีบั๊ก ข้อมูลที่ผิดก็ไม่เข้าตาราง

CREATE TABLE products (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  sku             text        NOT NULL UNIQUE,
  slug            text        NOT NULL UNIQUE,
  name            text        NOT NULL,
  price_satang    integer     NOT NULL,           -- ราคาต่อชิ้น (รวม VAT) หน่วยสตางค์ จำนวนเต็มเท่านั้น
  stock           integer,                        -- จำนวนที่ "ยังจองได้" ; NULL = ไม่จำกัด
  per_email_limit integer,                        -- จำกัดต่ออีเมล (รวมทุกออเดอร์ที่ยังไม่ expired/failed/refunded) ; NULL = ไม่จำกัด
  per_order_limit integer,                        -- จำกัดต่อออเดอร์ ; NULL = ไม่จำกัด
  active          boolean     NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT price_not_negative       CHECK (price_satang >= 0),
  CONSTRAINT stock_not_negative       CHECK (stock IS NULL OR stock >= 0),
  CONSTRAINT per_email_limit_positive CHECK (per_email_limit IS NULL OR per_email_limit > 0),
  CONSTRAINT per_order_limit_positive CHECK (per_order_limit IS NULL OR per_order_limit > 0)
);

CREATE TABLE vouchers (
  code                text        PRIMARY KEY,    -- เก็บตัวพิมพ์ใหญ่เสมอ เช่น SAVE10
  kind                text        NOT NULL,       -- 'percent' (ลดเป็น %) หรือ 'fixed' (ลดเป็นจำนวนเงิน)
  percent             integer,                    -- ใช้เมื่อ kind = percent (เช่น 10)
  cap_satang          integer,                    -- เพดานส่วนลด ใช้เมื่อ kind = percent
  amount_satang       integer,                    -- ส่วนลดคงที่ ใช้เมื่อ kind = fixed
  min_subtotal_satang integer     NOT NULL DEFAULT 0,
  max_uses            integer,                    -- ใช้ได้รวมกี่ครั้งทั้งระบบ ; NULL = ไม่จำกัด
  used_count          integer     NOT NULL DEFAULT 0,
  per_email_limit     integer,                    -- ใช้ได้กี่ครั้งต่ออีเมล ; NULL = ไม่จำกัด
  active              boolean     NOT NULL DEFAULT true,
  created_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT code_uppercase       CHECK (code = upper(code)),
  CONSTRAINT kind_valid           CHECK (kind IN ('percent', 'fixed')),
  CONSTRAINT min_subtotal_valid   CHECK (min_subtotal_satang >= 0),
  CONSTRAINT max_uses_positive    CHECK (max_uses IS NULL OR max_uses > 0),
  CONSTRAINT used_count_valid     CHECK (used_count >= 0),
  CONSTRAINT per_email_positive   CHECK (per_email_limit IS NULL OR per_email_limit > 0),
  -- ด่านสุดท้ายของ invariant ข้อ 4: จำนวนที่ใช้แล้วห้ามเกินเพดานรวม
  CONSTRAINT voucher_not_overused CHECK (max_uses IS NULL OR used_count <= max_uses),
  -- โค้ดแบบ percent ต้องมี percent (1-100) + เพดาน และห้ามมี amount ; แบบ fixed กลับกัน
  CONSTRAINT voucher_shape CHECK (
    (kind = 'percent' AND percent BETWEEN 1 AND 100 AND cap_satang >= 0 AND amount_satang IS NULL)
    OR
    (kind = 'fixed' AND amount_satang > 0 AND percent IS NULL AND cap_satang IS NULL)
  )
);
