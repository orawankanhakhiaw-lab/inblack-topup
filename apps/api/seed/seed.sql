-- ข้อมูลตั้งต้นตามโจทย์ข้อ 4 (ทีมตรวจใช้ค่าเหล่านี้ทดสอบอัตโนมัติ ห้ามเปลี่ยน)
-- รันได้ซ้ำทุกครั้งที่ระบบเริ่ม: ใช้ ON CONFLICT DO NOTHING = "ถ้ามีอยู่แล้วไม่แตะ"
-- (ห้ามใช้ DO UPDATE ไม่งั้นสต็อกที่ขายไปแล้วจะถูกรีเซ็ตกลับเป็น 100 ทุกครั้งที่เปิดระบบ)

-- สินค้า (ราคาเป็นสตางค์ รวม VAT แล้ว) ; stock NULL = ไม่จำกัด
INSERT INTO products (sku, slug, name, price_satang, stock, per_email_limit, per_order_limit) VALUES
  ('DIAMOND-1000',  'diamond-1000',  '1,000 Diamonds',           34900,  NULL, NULL, NULL),
  ('DIAMOND-5000',  'diamond-5000',  '5,000 Diamonds',          159000,  NULL, NULL, NULL),
  ('MONTHLY-PASS',  'monthly-pass',  'Monthly Pass',             17900,  NULL, NULL, 1),
  ('FLASH-SKIN-01', 'flash-skin-01', 'Limited Skin (Flash Sale)', 9900,  100,  2,    NULL)
ON CONFLICT (sku) DO NOTHING;

-- โค้ดส่วนลด
--   SAVE10 : ลด 10% สูงสุด ฿50, ขั้นต่ำ ฿200, ใช้ได้รวม 10 ครั้งทั้งระบบ, 1 ครั้งต่ออีเมล
--   FLAT20 : ลด ฿20, ขั้นต่ำ ฿100, ไม่จำกัดจำนวน
INSERT INTO vouchers (code, kind, percent, cap_satang, amount_satang, min_subtotal_satang, max_uses, per_email_limit) VALUES
  ('SAVE10', 'percent', 10,   5000, NULL, 20000, 10,   1),
  ('FLAT20', 'fixed',   NULL, NULL, 2000, 10000, NULL, NULL)
ON CONFLICT (code) DO NOTHING;

-- ผู้ใช้ admin สำหรับทดสอบ (โจทย์ข้อ 4) : รหัสผ่านเหล่านี้เป็น "รหัสทดสอบ" เท่านั้น ไม่ใช่ secret จริง
-- เก็บเป็นค่าย่อ bcrypt: crypt(รหัสผ่าน, gen_salt('bf', 10)) ; ตรวจรหัสด้วย password_hash = crypt(ที่กรอก, password_hash)
INSERT INTO admin_users (email, password_hash, role) VALUES
  ('viewer@example.com',     crypt('Viewer#2026-test',  gen_salt('bf', 10)), 'viewer'),
  ('support@example.com',    crypt('Support#2026-test', gen_salt('bf', 10)), 'support'),
  ('finance@example.com',    crypt('Finance#2026-test', gen_salt('bf', 10)), 'finance'),
  ('superadmin@example.com', crypt('Super#2026-test',   gen_salt('bf', 10)), 'superadmin')
ON CONFLICT (email) DO NOTHING;
