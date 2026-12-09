import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildQuote, type CatalogProduct } from './quote.js';
import type { VoucherRule } from './pricing.js';
import { DomainError } from './errors.js';

// ข้อมูลตรงกับ seed
const catalog = new Map<string, CatalogProduct>([
  ['DIAMOND-1000', { sku: 'DIAMOND-1000', name: '1,000 Diamonds', priceSatang: 34_900, perOrderLimit: null }],
  ['DIAMOND-5000', { sku: 'DIAMOND-5000', name: '5,000 Diamonds', priceSatang: 159_000, perOrderLimit: null }],
  ['MONTHLY-PASS', { sku: 'MONTHLY-PASS', name: 'Monthly Pass', priceSatang: 17_900, perOrderLimit: 1 }],
  ['FLASH-SKIN-01', { sku: 'FLASH-SKIN-01', name: 'Limited Skin (Flash Sale)', priceSatang: 9_900, perOrderLimit: null }],
]);
const SAVE10: VoucherRule = { kind: 'percent', percent: 10, capSatang: 5_000, minSubtotalSatang: 20_000 };
const FLAT20: VoucherRule = { kind: 'fixed', amountSatang: 2_000, minSubtotalSatang: 10_000 };

const code = (fn: () => unknown) => {
  try { fn(); } catch (e) { return e instanceof DomainError ? e.code : 'OTHER'; }
  return 'NO_ERROR';
};

test('ตัวอย่าง 1 ของโจทย์ ผ่าน buildQuote ได้ตัวเลขเดิมทุกสตางค์', () => {
  const q = buildQuote({ items: [{ sku: 'DIAMOND-1000', quantity: 2 }], catalog, voucher: SAVE10, method: 'CREDIT_CARD' });
  assert.equal(q.subtotal_satang, 69_800);
  assert.equal(q.discount_satang, 5_000);
  assert.equal(q.net_satang, 64_800);
  assert.equal(q.fee_satang, 2_180);
  assert.equal(q.total_satang, 66_980);
  assert.equal(q.vat_satang, 4_382);
  assert.equal(q.currency, 'THB');
});

test('ตัวอย่าง 2 ของโจทย์ (สองสินค้า, FLAT20, TrueMoney)', () => {
  const q = buildQuote({
    items: [{ sku: 'MONTHLY-PASS', quantity: 1 }, { sku: 'FLASH-SKIN-01', quantity: 1 }],
    catalog, voucher: FLAT20, method: 'TRUEMONEY',
  });
  assert.deepEqual(
    [q.subtotal_satang, q.discount_satang, q.net_satang, q.fee_satang, q.total_satang, q.vat_satang],
    [27_800, 2_000, 25_800, 387, 26_187, 1_713],
  );
});

test('ตัวอย่าง 3 ของโจทย์ (DIAMOND-5000, SAVE10, PromptPay)', () => {
  const q = buildQuote({ items: [{ sku: 'DIAMOND-5000', quantity: 1 }], catalog, voucher: SAVE10, method: 'PROMPTPAY' });
  assert.deepEqual(
    [q.subtotal_satang, q.discount_satang, q.net_satang, q.fee_satang, q.total_satang, q.vat_satang],
    [159_000, 5_000, 154_000, 0, 154_000, 10_075],
  );
});

test('รายการสินค้าในผลลัพธ์: เรียงตามที่ส่งมา มีราคาต่อชิ้นและยอดต่อบรรทัด', () => {
  const q = buildQuote({
    items: [{ sku: 'FLASH-SKIN-01', quantity: 2 }, { sku: 'DIAMOND-1000', quantity: 3 }],
    catalog, voucher: null, method: 'PROMPTPAY',
  });
  assert.deepEqual(q.items, [
    { sku: 'FLASH-SKIN-01', name: 'Limited Skin (Flash Sale)', unit_price_satang: 9_900, quantity: 2, line_total_satang: 19_800 },
    { sku: 'DIAMOND-1000', name: '1,000 Diamonds', unit_price_satang: 34_900, quantity: 3, line_total_satang: 104_700 },
  ]);
  assert.equal(q.subtotal_satang, 19_800 + 104_700);
});

test('Monthly Pass จำกัด 1 ชิ้นต่อออเดอร์: ขอ 2 ต้องถูกปฏิเสธ', () => {
  assert.equal(code(() => buildQuote({ items: [{ sku: 'MONTHLY-PASS', quantity: 2 }], catalog, voucher: null, method: 'PROMPTPAY' })), 'PER_ORDER_LIMIT');
  assert.equal(code(() => buildQuote({ items: [{ sku: 'MONTHLY-PASS', quantity: 1 }], catalog, voucher: null, method: 'PROMPTPAY' })), 'NO_ERROR');
});

test('sku ซ้ำสองบรรทัด / sku ที่ไม่มี ต้องถูกปฏิเสธ', () => {
  assert.equal(code(() => buildQuote({
    items: [{ sku: 'DIAMOND-1000', quantity: 1 }, { sku: 'DIAMOND-1000', quantity: 1 }], catalog, voucher: null, method: 'PROMPTPAY',
  })), 'DUPLICATE_ITEM');
  assert.equal(code(() => buildQuote({ items: [{ sku: 'NOPE', quantity: 1 }], catalog, voucher: null, method: 'PROMPTPAY' })), 'PRODUCT_NOT_FOUND');
});

test('ยอดไม่ถึงขั้นต่ำของโค้ด: ส่งต่อ error จากโมดูลราคา', () => {
  // Monthly Pass 179 บาท < ขั้นต่ำ SAVE10 (200 บาท)
  assert.equal(code(() => buildQuote({ items: [{ sku: 'MONTHLY-PASS', quantity: 1 }], catalog, voucher: SAVE10, method: 'PROMPTPAY' })), 'VOUCHER_MIN_SPEND_NOT_MET');
});

test('จำนวนผิด (0 / ทศนิยม) และตะกร้าว่าง ถูกปฏิเสธด้วยกฎเดิม', () => {
  assert.equal(code(() => buildQuote({ items: [{ sku: 'DIAMOND-1000', quantity: 0 }], catalog, voucher: null, method: 'PROMPTPAY' })), 'INVALID_QUANTITY');
  assert.equal(code(() => buildQuote({ items: [{ sku: 'DIAMOND-1000', quantity: 1.5 }], catalog, voucher: null, method: 'PROMPTPAY' })), 'INVALID_QUANTITY');
  assert.equal(code(() => buildQuote({ items: [], catalog, voucher: null, method: 'PROMPTPAY' })), 'EMPTY_CART');
});
