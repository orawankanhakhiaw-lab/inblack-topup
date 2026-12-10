// ทดสอบ "ลำดับการทำงาน" ของธุรกรรมสร้างออเดอร์ด้วยฐานข้อมูลจำลอง
// (ตรวจว่าล็อกก่อนนับ / โค้ดก่อนสต็อก / เรียงตาม sku / rollback เมื่อพัง / คืน connection)
// ตัว SQL จริงพิสูจน์ด้วย Postgres จริง (สคริปต์ยิงพร้อมกัน) ไม่ใช่ที่นี่

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOrder, type CreateOrderInput } from './create-order.js';
import { DomainError } from '../domain/errors.js';
import { isValidOrderId } from '../domain/order-number.js';

type Reply = { rows: unknown[]; rowCount: number };
type Rule = { match: RegExp; reply: (params: unknown[]) => Reply };

function makeDb(rules: Rule[]) {
  const log: string[] = [];
  const params: unknown[][] = [];
  let released = 0;
  const client = {
    async query(text: string, p: unknown[] = []): Promise<Reply> {
      const sql = text.replace(/\s+/g, ' ').trim();
      log.push(sql);
      params.push(p);
      for (const r of rules) if (r.match.test(sql)) return r.reply(p);
      return { rows: [], rowCount: 0 };
    },
    release() { released++; },
  };
  return { db: { connect: async () => client } as never, log, params, released: () => released };
}

const P = {
  flash: { id: 'p-flash', sku: 'FLASH-SKIN-01', name: 'Limited Skin (Flash Sale)', price_satang: 9900, stock: 100, per_email_limit: 2, per_order_limit: null },
  d1000: { id: 'p-d1', sku: 'DIAMOND-1000', name: '1,000 Diamonds', price_satang: 34900, stock: null, per_email_limit: null, per_order_limit: null },
  d5000: { id: 'p-d5', sku: 'DIAMOND-5000', name: '5,000 Diamonds', price_satang: 159000, stock: null, per_email_limit: null, per_order_limit: null },
};
const SAVE10 = { kind: 'percent', percent: 10, cap_satang: 5000, amount_satang: null, min_subtotal_satang: 20000, max_uses: 10, per_email_limit: 1 };
const FLAT20 = { kind: 'fixed', percent: null, cap_satang: null, amount_satang: 2000, min_subtotal_satang: 10000, max_uses: null, per_email_limit: null };

type Opts = {
  products?: unknown[];
  voucher?: unknown;
  usedByEmail?: number;      // ผลนับสินค้าต่ออีเมล
  voucherUsedCount?: number; // used_count ตอนล็อก
  voucherEmailCount?: number;
  stockUpdateRows?: number;
  orderInsertSeq?: number[]; // จำนวนแถวที่ INSERT orders คืนในแต่ละครั้ง (ทดสอบเลขชน)
};

function rules(o: Opts): Rule[] {
  let orderTry = 0;
  return [
    { match: /FROM products WHERE active AND sku = ANY/, reply: () => ({ rows: o.products ?? [], rowCount: 0 }) },
    { match: /FROM vouchers WHERE code = \$1 FOR UPDATE/, reply: () => ({ rows: [{ used_count: o.voucherUsedCount ?? 0 }], rowCount: 1 }) },
    { match: /FROM vouchers WHERE active AND code/, reply: () => ({ rows: o.voucher ? [o.voucher] : [], rowCount: o.voucher ? 1 : 0 }) },
    { match: /sum\(oi\.quantity\)/, reply: () => ({ rows: [{ qty: o.usedByEmail ?? 0 }], rowCount: 1 }) },
    { match: /count\(\*\)::int AS n FROM orders/, reply: () => ({ rows: [{ n: o.voucherEmailCount ?? 0 }], rowCount: 1 }) },
    { match: /UPDATE products SET stock/, reply: () => ({ rows: [], rowCount: o.stockUpdateRows ?? 1 }) },
    {
      match: /INSERT INTO orders/,
      reply: (p) => {
        const n = (o.orderInsertSeq ?? [1])[orderTry++] ?? 1;
        return n === 0 ? { rows: [], rowCount: 0 } : { rows: [{ id: p[0], expires_at: new Date('2026-12-09T12:00:00.000Z') }], rowCount: 1 };
      },
    },
  ];
}

const base = (over: Partial<CreateOrderInput> = {}): CreateOrderInput => ({
  email: 'a@b.com', gameUid: 'UID-12345', method: 'PROMPTPAY',
  items: [{ sku: 'DIAMOND-1000', quantity: 1 }], ...over,
});
const idx = (log: string[], re: RegExp) => log.findIndex((l) => re.test(l));
const count = (log: string[], re: RegExp) => log.filter((l) => re.test(l)).length;
const errCode = async (fn: () => Promise<unknown>) => {
  try { await fn(); } catch (e) { return e instanceof DomainError ? e.code : 'OTHER'; }
  return 'NO_ERROR';
};

test('สำเร็จ (ไม่มีโค้ด สินค้าไม่จำกัด): ลำดับ BEGIN ... COMMIT และผลลัพธ์ถูกต้อง', async () => {
  const t = makeDb(rules({ products: [P.d1000] }));
  const out = await createOrder(t.db, base(), 900);
  assert.equal(t.log[0], 'BEGIN');
  assert.equal(t.log.at(-1), 'COMMIT');
  assert.ok(idx(t.log, /INSERT INTO orders/) < idx(t.log, /INSERT INTO order_items/));
  assert.ok(idx(t.log, /INSERT INTO order_items/) < idx(t.log, /INSERT INTO order_events/));
  assert.equal(count(t.log, /UPDATE products SET stock/), 0); // สินค้าไม่จำกัด ไม่ตัดสต็อก
  assert.equal(count(t.log, /FOR UPDATE/), 0);
  assert.ok(isValidOrderId(out.order_id));
  assert.equal(out.status, 'PENDING_PAYMENT');
  assert.equal(out.badge, 'WAITING_PAYMENT');
  assert.equal(out.total_satang, 34900);
  assert.equal(out.expires_at, '2026-12-09T12:00:00.000Z');
  assert.equal(out.voucher_code, null);
  assert.equal(t.released(), 1);
});

test('ส่ง ttl (วินาที) ไปที่ฐานข้อมูลเป็นพารามิเตอร์สุดท้ายของ INSERT orders', async () => {
  const t = makeDb(rules({ products: [P.d1000] }));
  await createOrder(t.db, base(), 777);
  const i = idx(t.log, /INSERT INTO orders/);
  assert.equal(t.params[i]?.at(-1), 777);
});

test('ตัดสต็อกสินค้าที่จำกัด (flash) หนึ่งครั้ง และไม่ตัดสินค้าที่ไม่จำกัด', async () => {
  const t = makeDb(rules({ products: [P.flash, P.d1000] }));
  await createOrder(t.db, base({ items: [{ sku: 'FLASH-SKIN-01', quantity: 2 }, { sku: 'DIAMOND-1000', quantity: 1 }] }), 900);
  assert.equal(count(t.log, /UPDATE products SET stock/), 1);
  const i = idx(t.log, /UPDATE products SET stock/);
  assert.deepEqual(t.params[i], ['FLASH-SKIN-01', 2]);
});

test('ของหมด: OUT_OF_STOCK, ROLLBACK, ไม่ COMMIT, ไม่สร้างออเดอร์, คืน connection', async () => {
  const t = makeDb(rules({ products: [P.flash], stockUpdateRows: 0 }));
  const code = await errCode(() => createOrder(t.db, base({ items: [{ sku: 'FLASH-SKIN-01', quantity: 1 }] }), 900));
  assert.equal(code, 'OUT_OF_STOCK');
  assert.ok(t.log.includes('ROLLBACK'));
  assert.ok(!t.log.includes('COMMIT'));
  assert.equal(count(t.log, /INSERT INTO orders/), 0);
  assert.equal(t.released(), 1);
});

test('สิทธิ์ต่ออีเมลของสินค้า: ล็อกก่อนนับ, เกินสิทธิ์ -> PER_CUSTOMER_LIMIT และยังไม่แตะสต็อก', async () => {
  const t = makeDb(rules({ products: [P.flash], usedByEmail: 2 }));
  const code = await errCode(() => createOrder(t.db, base({ items: [{ sku: 'FLASH-SKIN-01', quantity: 1 }] }), 900));
  assert.equal(code, 'PER_CUSTOMER_LIMIT');
  assert.ok(idx(t.log, /pg_advisory_xact_lock/) !== -1);
  assert.ok(idx(t.log, /pg_advisory_xact_lock/) < idx(t.log, /sum\(oi\.quantity\)/));
  assert.equal(count(t.log, /UPDATE products SET stock/), 0);
  assert.ok(t.log.includes('ROLLBACK'));
});

test('สิทธิ์ต่ออีเมล: ซื้อแล้ว 1 ขอเพิ่ม 1 (รวม 2) ผ่าน แต่ขอเพิ่ม 2 (รวม 3) ไม่ผ่าน', async () => {
  const ok = makeDb(rules({ products: [P.flash], usedByEmail: 1 }));
  assert.equal(await errCode(() => createOrder(ok.db, base({ items: [{ sku: 'FLASH-SKIN-01', quantity: 1 }] }), 900)), 'NO_ERROR');
  const bad = makeDb(rules({ products: [P.flash], usedByEmail: 1 }));
  assert.equal(await errCode(() => createOrder(bad.db, base({ items: [{ sku: 'FLASH-SKIN-01', quantity: 2 }] }), 900)), 'PER_CUSTOMER_LIMIT');
});

test('ล็อกต่ออีเมลใช้คีย์ (อีเมล + sku) จึงไม่ขวางอีเมลอื่น', async () => {
  const t = makeDb(rules({ products: [P.flash] }));
  await createOrder(t.db, base({ email: 'x@y.com', items: [{ sku: 'FLASH-SKIN-01', quantity: 1 }] }), 900);
  const i = idx(t.log, /pg_advisory_xact_lock/);
  assert.deepEqual(t.params[i], ['email-limit:x@y.com:FLASH-SKIN-01']);
});

test('โค้ด SAVE10 สำเร็จ: ล็อกแถวโค้ด, นับต่ออีเมล, บวก used_count 1, เก็บ code ตัวพิมพ์ใหญ่', async () => {
  const t = makeDb(rules({ products: [P.d5000], voucher: SAVE10 }));
  const out = await createOrder(t.db, base({ items: [{ sku: 'DIAMOND-5000', quantity: 1 }], voucherCode: ' save10 ' }), 900);
  assert.equal(out.voucher_code, 'SAVE10');
  assert.equal(out.discount_satang, 5000);
  assert.ok(idx(t.log, /FOR UPDATE/) < idx(t.log, /count\(\*\)::int AS n FROM orders/));
  assert.ok(idx(t.log, /count\(\*\)::int AS n FROM orders/) < idx(t.log, /UPDATE vouchers SET used_count/));
  assert.equal(count(t.log, /UPDATE vouchers SET used_count/), 1);
});

test('โค้ดหมดสิทธิ์รวม: VOUCHER_EXHAUSTED ก่อนตัดสต็อก และไม่บวก used_count', async () => {
  const t = makeDb(rules({ products: [P.d5000, P.flash], voucher: SAVE10, voucherUsedCount: 10 }));
  const code = await errCode(() => createOrder(t.db, base({
    items: [{ sku: 'DIAMOND-5000', quantity: 1 }, { sku: 'FLASH-SKIN-01', quantity: 1 }], voucherCode: 'SAVE10',
  }), 900));
  assert.equal(code, 'VOUCHER_EXHAUSTED');
  assert.equal(count(t.log, /UPDATE products SET stock/), 0);
  assert.equal(count(t.log, /UPDATE vouchers SET used_count/), 0);
});

test('อีเมลนี้เคยใช้โค้ดแล้ว: PER_CUSTOMER_LIMIT', async () => {
  const t = makeDb(rules({ products: [P.d5000], voucher: SAVE10, voucherEmailCount: 1 }));
  const code = await errCode(() => createOrder(t.db, base({ items: [{ sku: 'DIAMOND-5000', quantity: 1 }], voucherCode: 'SAVE10' }), 900));
  assert.equal(code, 'PER_CUSTOMER_LIMIT');
  assert.equal(count(t.log, /UPDATE vouchers SET used_count/), 0);
});

test('โค้ดไม่จำกัด (FLAT20): ไม่ล็อกแถวโค้ด ไม่นับ ไม่บวก', async () => {
  const t = makeDb(rules({ products: [P.d1000], voucher: FLAT20 }));
  const out = await createOrder(t.db, base({ voucherCode: 'FLAT20' }), 900);
  assert.equal(out.discount_satang, 2000);
  assert.equal(count(t.log, /FOR UPDATE/), 0);
  assert.equal(count(t.log, /UPDATE vouchers/), 0);
});

test('โค้ดไม่มีในระบบ: VOUCHER_NOT_FOUND ก่อนล็อกอะไรเลย', async () => {
  const t = makeDb(rules({ products: [P.d1000] }));
  assert.equal(await errCode(() => createOrder(t.db, base({ voucherCode: 'NOPE' }), 900)), 'VOUCHER_NOT_FOUND');
  assert.equal(count(t.log, /pg_advisory_xact_lock|FOR UPDATE/), 0);
  assert.ok(t.log.includes('ROLLBACK'));
});

test('ผิดกฎราคา (ยอดไม่ถึงขั้นต่ำ) ตกก่อนล็อก: ไม่มีการล็อก/ตัดสต็อกเลย', async () => {
  const t = makeDb(rules({ products: [P.flash], voucher: SAVE10 })); // flash 99 บาท < ขั้นต่ำ 200
  const code = await errCode(() => createOrder(t.db, base({ items: [{ sku: 'FLASH-SKIN-01', quantity: 1 }], voucherCode: 'SAVE10' }), 900));
  assert.equal(code, 'VOUCHER_MIN_SPEND_NOT_MET');
  assert.equal(count(t.log, /pg_advisory_xact_lock|FOR UPDATE|UPDATE products/), 0);
});

test('สินค้าที่ไม่มี/ปิดขาย: PRODUCT_NOT_FOUND', async () => {
  const t = makeDb(rules({ products: [] }));
  assert.equal(await errCode(() => createOrder(t.db, base(), 900)), 'PRODUCT_NOT_FOUND');
});

test('ตัดสต็อกเรียงตาม sku เสมอ (กัน deadlock) แม้ลูกค้าส่งมาสลับลำดับ', async () => {
  const stocked = { ...P.d1000, id: 'p-z', sku: 'ZZZ-LIMITED', stock: 5 };
  const stockedA = { ...P.d1000, id: 'p-a', sku: 'AAA-LIMITED', stock: 5 };
  const t = makeDb(rules({ products: [stocked, stockedA] }));
  await createOrder(t.db, base({ items: [{ sku: 'ZZZ-LIMITED', quantity: 1 }, { sku: 'AAA-LIMITED', quantity: 1 }] }), 900);
  const skus = t.log.map((l, i) => (/UPDATE products SET stock/.test(l) ? (t.params[i]?.[0] as string) : null)).filter((x) => x !== null);
  assert.deepEqual(skus, ['AAA-LIMITED', 'ZZZ-LIMITED']);
});

test('ลำดับเฟสรวม: ล็อกอีเมล -> ล็อกโค้ด -> ตัดสต็อก -> สร้างออเดอร์', async () => {
  const t = makeDb(rules({ products: [P.flash, P.d5000], voucher: SAVE10 }));
  await createOrder(t.db, base({
    items: [{ sku: 'FLASH-SKIN-01', quantity: 1 }, { sku: 'DIAMOND-5000', quantity: 1 }], voucherCode: 'SAVE10',
  }), 900);
  const order = [/pg_advisory_xact_lock/, /FOR UPDATE/, /UPDATE products SET stock/, /INSERT INTO orders/].map((r) => idx(t.log, r));
  assert.ok(order.every((n) => n >= 0));
  assert.deepEqual([...order].sort((a, b) => a - b), order);
});

test('เลขออเดอร์ชน: สุ่มใหม่ แล้วสำเร็จในครั้งถัดไป', async () => {
  const t = makeDb(rules({ products: [P.d1000], orderInsertSeq: [0, 0, 1] }));
  const out = await createOrder(t.db, base(), 900);
  assert.equal(count(t.log, /INSERT INTO orders/), 3);
  assert.ok(isValidOrderId(out.order_id));
});

test('เลขออเดอร์ชนครบ 5 ครั้ง: ล้มเหลวและ ROLLBACK (ไม่ใช่ error ของกฎธุรกิจ)', async () => {
  const t = makeDb(rules({ products: [P.d1000], orderInsertSeq: [0, 0, 0, 0, 0] }));
  assert.equal(await errCode(() => createOrder(t.db, base(), 900)), 'OTHER');
  assert.ok(t.log.includes('ROLLBACK'));
  assert.equal(t.released(), 1);
});
