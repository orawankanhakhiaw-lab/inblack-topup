import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculatePrice, type VoucherRule } from './pricing.js';
import { DomainError } from './errors.js';
import { ceilDiv, floorDiv, roundHalfUpDiv } from './money.js';

// ข้อมูลตรงกับ seed ในโจทย์ข้อ 4 (หน่วย: สตางค์)
const DIAMOND_1000 = 34_900;
const DIAMOND_5000 = 159_000;
const MONTHLY_PASS = 17_900;
const FLASH_SKIN = 9_900;

const SAVE10: VoucherRule = { kind: 'percent', percent: 10, capSatang: 5_000, minSubtotalSatang: 20_000 };
const FLAT20: VoucherRule = { kind: 'fixed', amountSatang: 2_000, minSubtotalSatang: 10_000 };

// ---------- 3 ตัวอย่างจากโจทย์ ต้องตรงทุกสตางค์ ----------

test('ตัวอย่าง 1: DIAMOND-1000 x2, SAVE10, Credit Card', () => {
  const r = calculatePrice({
    lines: [{ unitPriceSatang: DIAMOND_1000, quantity: 2 }],
    voucher: SAVE10,
    method: 'CREDIT_CARD',
  });
  assert.deepEqual(r, {
    subtotal: 69_800, discount: 5_000, net: 64_800, fee: 2_180, total: 66_980, vat: 4_382,
  });
});

test('ตัวอย่าง 2: MONTHLY-PASS + FLASH-SKIN-01, FLAT20, TrueMoney', () => {
  const r = calculatePrice({
    lines: [
      { unitPriceSatang: MONTHLY_PASS, quantity: 1 },
      { unitPriceSatang: FLASH_SKIN, quantity: 1 },
    ],
    voucher: FLAT20,
    method: 'TRUEMONEY',
  });
  assert.deepEqual(r, {
    subtotal: 27_800, discount: 2_000, net: 25_800, fee: 387, total: 26_187, vat: 1_713,
  });
});

test('ตัวอย่าง 3: DIAMOND-5000, SAVE10, PromptPay', () => {
  const r = calculatePrice({
    lines: [{ unitPriceSatang: DIAMOND_5000, quantity: 1 }],
    voucher: SAVE10,
    method: 'PROMPTPAY',
  });
  assert.deepEqual(r, {
    subtotal: 159_000, discount: 5_000, net: 154_000, fee: 0, total: 154_000, vat: 10_075,
  });
});

// ---------- edge cases ----------

test('ไม่มีโค้ดส่วนลด: discount = 0', () => {
  const r = calculatePrice({
    lines: [{ unitPriceSatang: DIAMOND_1000, quantity: 1 }],
    method: 'PROMPTPAY',
  });
  assert.equal(r.discount, 0);
  assert.equal(r.total, 34_900);
});

test('SAVE10 ต่ำกว่าเพดาน: 10% ปัดลง (20,001 -> 2,000 ไม่ใช่ 2,001)', () => {
  const r = calculatePrice({
    lines: [{ unitPriceSatang: 20_001, quantity: 1 }],
    voucher: SAVE10,
    method: 'PROMPTPAY',
  });
  assert.equal(r.discount, 2_000);
});

test('SAVE10 ยอดขั้นต่ำ: 19,999 ไม่ผ่าน, 20,000 ผ่าน', () => {
  assert.throws(
    () => calculatePrice({ lines: [{ unitPriceSatang: 19_999, quantity: 1 }], voucher: SAVE10, method: 'PROMPTPAY' }),
    (e: unknown) => e instanceof DomainError && e.code === 'VOUCHER_MIN_SPEND_NOT_MET',
  );
  const ok = calculatePrice({ lines: [{ unitPriceSatang: 20_000, quantity: 1 }], voucher: SAVE10, method: 'PROMPTPAY' });
  assert.equal(ok.discount, 2_000);
});

test('ยอดขั้นต่ำคิดจาก subtotal (ก่อนหักส่วนลด) ไม่ใช่ net', () => {
  // FLAT20 ขั้นต่ำ 100 บาท: subtotal = 100.00 พอดี ต้องผ่าน แม้ net จะเหลือ 80
  const r = calculatePrice({ lines: [{ unitPriceSatang: 10_000, quantity: 1 }], voucher: FLAT20, method: 'PROMPTPAY' });
  assert.equal(r.net, 8_000);
});

test('ค่าธรรมเนียมคิดจาก net (หลังหักส่วนลด) ไม่ใช่ subtotal', () => {
  const r = calculatePrice({
    lines: [{ unitPriceSatang: 100_000, quantity: 1 }],
    voucher: SAVE10, // ลด 5,000 -> net 95,000
    method: 'TRUEMONEY',
  });
  assert.equal(r.fee, ceilDiv(95_000 * 150, 10_000)); // 1,425
  assert.equal(r.fee, 1_425);
});

test('TrueMoney ปัดขึ้น: net 101 สตางค์ -> 1.515 -> 2', () => {
  const r = calculatePrice({ lines: [{ unitPriceSatang: 101, quantity: 1 }], method: 'TRUEMONEY' });
  assert.equal(r.fee, 2);
});

test('ส่วนลดคงที่ห้ามเกิน subtotal (net ห้ามติดลบ)', () => {
  const bigFlat: VoucherRule = { kind: 'fixed', amountSatang: 50_000, minSubtotalSatang: 0 };
  const r = calculatePrice({ lines: [{ unitPriceSatang: 3_000, quantity: 1 }], voucher: bigFlat, method: 'PROMPTPAY' });
  assert.equal(r.discount, 3_000);
  assert.equal(r.net, 0);
  assert.equal(r.vat, 0);
});

test('ตะกร้าว่าง / จำนวนผิด / ราคาเป็นทศนิยม ต้องถูกปฏิเสธ', () => {
  const code = (fn: () => unknown) => {
    try { fn(); } catch (e) { return e instanceof DomainError ? e.code : 'OTHER'; }
    return 'NO_ERROR';
  };
  assert.equal(code(() => calculatePrice({ lines: [], method: 'PROMPTPAY' })), 'EMPTY_CART');
  assert.equal(code(() => calculatePrice({ lines: [{ unitPriceSatang: 100, quantity: 0 }], method: 'PROMPTPAY' })), 'INVALID_QUANTITY');
  assert.equal(code(() => calculatePrice({ lines: [{ unitPriceSatang: 100, quantity: 1.5 }], method: 'PROMPTPAY' })), 'INVALID_QUANTITY');
  assert.equal(code(() => calculatePrice({ lines: [{ unitPriceSatang: 99.5, quantity: 1 }], method: 'PROMPTPAY' })), 'INVALID_AMOUNT');
  assert.equal(code(() => calculatePrice({ lines: [{ unitPriceSatang: -1, quantity: 1 }], method: 'PROMPTPAY' })), 'INVALID_AMOUNT');
});

test('ผลทุกช่องเป็นจำนวนเต็ม และ total = net + fee เสมอ (ทดสอบแบบสุ่ม 2,000 เคส)', () => {
  const methods = ['PROMPTPAY', 'TRUEMONEY', 'CREDIT_CARD'] as const;
  const vouchers = [null, SAVE10, FLAT20];
  for (let i = 0; i < 2_000; i++) {
    const price = 20_000 + ((i * 7919) % 500_000); // ≥ 200 บาท ให้ผ่านยอดขั้นต่ำของทั้ง 2 โค้ด
    const qty = 1 + (i % 5);
    const voucher = vouchers[i % 3] ?? null;
    const method = methods[i % 3] ?? 'PROMPTPAY';
    const r = calculatePrice({ lines: [{ unitPriceSatang: price, quantity: qty }], voucher, method });
    for (const v of Object.values(r)) assert.ok(Number.isSafeInteger(v));
    assert.equal(r.total, r.net + r.fee);
    assert.equal(r.net, r.subtotal - r.discount);
    assert.ok(r.vat >= 0 && r.vat <= r.total);
  }
});

// ---------- ตัวช่วยหารจำนวนเต็ม ----------

test('floorDiv / ceilDiv / roundHalfUpDiv', () => {
  assert.equal(floorDiv(7, 2), 3);
  assert.equal(ceilDiv(7, 2), 4);
  assert.equal(ceilDiv(8, 2), 4); // หารลงตัวต้องไม่บวกเพิ่ม
  assert.equal(roundHalfUpDiv(5, 2), 3); // 2.5 -> 3
  assert.equal(roundHalfUpDiv(4, 3), 1); // 1.33 -> 1
  assert.equal(roundHalfUpDiv(5, 3), 2); // 1.67 -> 2
});
