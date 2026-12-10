// สร้างออเดอร์ใน "ธุรกรรมเดียว" — สำเร็จทั้งหมดหรือไม่เกิดอะไรเลย
//
// ลำดับการล็อก (สำคัญมาก ห้ามสลับ): อีเมล+สินค้า  ->  แถวโค้ดส่วนลด  ->  แถวสินค้า (เรียงตาม sku)
// ทุกธุรกรรมล็อกตามลำดับเดียวกัน จึงไม่มีทางรอกันเป็นวงกลม (deadlock)

import type { Pool, PoolClient } from 'pg';
import { DomainError } from '../domain/errors.js';
import { generateOrderId } from '../domain/order-number.js';
import { customerBadge, type CustomerBadge } from '../domain/order-status.js';
import type { PaymentMethod, VoucherRule } from '../domain/pricing.js';
import { buildQuote, type CatalogProduct, type Quote } from '../domain/quote.js';
import { toRule } from './voucher.js';

// สถานะที่ "คืนสิทธิ์" แล้ว (ไม่นับเป็นการใช้สิทธิ์ต่ออีเมล/โค้ดอีกต่อไป)
export const RELEASED_STATUSES = ['EXPIRED', 'PAYMENT_FAILED', 'FAILED', 'REFUNDED'] as const;

export interface CreateOrderInput {
  email: string; // ต้องเป็นตัวพิมพ์เล็กแล้ว
  gameUid: string;
  items: ReadonlyArray<{ sku: string; quantity: number }>;
  voucherCode?: string;
  method: PaymentMethod;
}

export interface CreatedOrder extends Quote {
  order_id: string;
  status: 'PENDING_PAYMENT';
  badge: CustomerBadge;
  payment_method: PaymentMethod;
  voucher_code: string | null;
  expires_at: string;
}

type ProductRow = {
  id: string;
  sku: string;
  name: string;
  price_satang: number;
  stock: number | null;
  per_email_limit: number | null;
  per_order_limit: number | null;
};

type VoucherRow = {
  kind: string;
  percent: number | null;
  cap_satang: number | null;
  amount_satang: number | null;
  min_subtotal_satang: number;
  max_uses: number | null;
  per_email_limit: number | null;
};

const bySku = <T extends { sku: string }>(a: T, b: T): number => (a.sku < b.sku ? -1 : a.sku > b.sku ? 1 : 0);

export async function createOrder(
  db: Pool,
  input: CreateOrderInput,
  ttlSeconds: number,
): Promise<CreatedOrder> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const created = await createInTransaction(client, input, ttlSeconds);
    await client.query('COMMIT');
    return created;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export async function createInTransaction(
  client: PoolClient,
  input: CreateOrderInput,
  ttlSeconds: number,
): Promise<CreatedOrder> {
  // ---------- อ่านข้อมูล (ยังไม่ล็อก) ----------
  const products = await client.query<ProductRow>(
    `SELECT id, sku, name, price_satang, stock, per_email_limit, per_order_limit
       FROM products
      WHERE active AND sku = ANY($1::text[])`,
    [input.items.map((i) => i.sku)],
  );
  const productBySku = new Map(products.rows.map((r) => [r.sku, r]));
  const catalog = new Map<string, CatalogProduct>(
    products.rows.map((r): [string, CatalogProduct] => [
      r.sku,
      { sku: r.sku, name: r.name, priceSatang: r.price_satang, perOrderLimit: r.per_order_limit },
    ]),
  );

  let voucherCode: string | null = null;
  let voucherRow: VoucherRow | null = null;
  let rule: VoucherRule | null = null;
  if (input.voucherCode !== undefined) {
    voucherCode = input.voucherCode.trim().toUpperCase();
    const found = await client.query<VoucherRow>(
      `SELECT kind, percent, cap_satang, amount_satang, min_subtotal_satang, max_uses, per_email_limit
         FROM vouchers
        WHERE active AND code = $1`,
      [voucherCode],
    );
    voucherRow = found.rows[0] ?? null;
    if (!voucherRow) throw new DomainError('VOUCHER_NOT_FOUND', 'voucher code not found');
    rule = toRule(voucherRow);
  }

  // ตรวจกฎทั้งหมดที่ไม่ต้องล็อก (จำนวนต่อออเดอร์, sku ซ้ำ, ยอดขั้นต่ำ) และคำนวณราคา
  // ถ้าผิดกฎ ตกตรงนี้ ยังไม่ได้ล็อกอะไรเลย
  const quote = buildQuote({ items: input.items, catalog, voucher: rule, method: input.method });
  const lines = [...quote.items].sort(bySku);

  // ---------- เฟส 1: สิทธิ์ต่ออีเมลของสินค้า (เช่น สกิน 2 ชิ้นต่ออีเมล) ----------
  for (const line of lines) {
    const product = productBySku.get(line.sku);
    if (!product || product.per_email_limit === null) continue;
    // ล็อกเฉพาะ (อีเมลนี้ + สินค้านี้) : คำขอจากอีเมลเดียวกันต้องเข้าคิว คนละอีเมลไม่รอกัน
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
      `email-limit:${input.email}:${product.sku}`,
    ]);
    const used = await client.query<{ qty: number }>(
      `SELECT coalesce(sum(oi.quantity), 0)::int AS qty
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
        WHERE o.email = $1 AND oi.product_id = $2 AND o.status <> ALL($3::text[])`,
      [input.email, product.id, [...RELEASED_STATUSES]],
    );
    const already = used.rows[0]?.qty ?? 0;
    if (already + line.quantity > product.per_email_limit) {
      throw new DomainError(
        'PER_CUSTOMER_LIMIT',
        `${product.sku} allows at most ${product.per_email_limit} per customer`,
      );
    }
  }

  // ---------- เฟส 2: โค้ดส่วนลดที่มีขีดจำกัด ----------
  if (voucherCode !== null && voucherRow !== null && (voucherRow.max_uses !== null || voucherRow.per_email_limit !== null)) {
    // ล็อกแถวโค้ด: ทุกคนที่ใช้โค้ดนี้ต้องต่อคิว จึงนับสิทธิ์ได้ถูกต้อง
    const locked = await client.query<{ used_count: number }>(
      'SELECT used_count FROM vouchers WHERE code = $1 FOR UPDATE',
      [voucherCode],
    );
    const usedCount = locked.rows[0]?.used_count ?? 0;
    if (voucherRow.max_uses !== null && usedCount >= voucherRow.max_uses) {
      throw new DomainError('VOUCHER_EXHAUSTED', 'voucher has no uses left');
    }
    if (voucherRow.per_email_limit !== null) {
      const mine = await client.query<{ n: number }>(
        `SELECT count(*)::int AS n
           FROM orders
          WHERE voucher_code = $1 AND email = $2 AND status <> ALL($3::text[])`,
        [voucherCode, input.email, [...RELEASED_STATUSES]],
      );
      if ((mine.rows[0]?.n ?? 0) >= voucherRow.per_email_limit) {
        throw new DomainError('PER_CUSTOMER_LIMIT', 'this email has already used the voucher');
      }
    }
    if (voucherRow.max_uses !== null) {
      await client.query('UPDATE vouchers SET used_count = used_count + 1 WHERE code = $1', [voucherCode]);
    }
  }

  // ---------- เฟส 3: ตัดสต็อก (เรียงตาม sku) ----------
  for (const line of lines) {
    const product = productBySku.get(line.sku);
    if (!product || product.stock === null) continue; // stock = NULL คือไม่จำกัด
    // "เช็คว่าพอ + ตัด" เป็นคำสั่งเดียว ฐานข้อมูลล็อกแถวให้ คนที่สองจะเห็นค่าหลังลดแล้ว
    const res = await client.query(
      'UPDATE products SET stock = stock - $2, updated_at = now() WHERE sku = $1 AND stock >= $2',
      [product.sku, line.quantity],
    );
    if (res.rowCount === 0) {
      throw new DomainError('OUT_OF_STOCK', `${product.sku} is out of stock`);
    }
  }

  // ---------- บันทึกออเดอร์ ----------
  let orderId: string | null = null;
  let expiresAt: Date | null = null;
  for (let attempt = 0; attempt < 5 && orderId === null; attempt++) {
    const candidate = generateOrderId();
    const ins = await client.query<{ id: string; expires_at: Date }>(
      `INSERT INTO orders
         (id, email, game_uid, payment_method, voucher_code,
          subtotal_satang, discount_satang, net_satang, fee_satang, total_satang, vat_satang, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, now() + ($12::int * interval '1 second'))
       ON CONFLICT (id) DO NOTHING
       RETURNING id, expires_at`,
      [
        candidate, input.email, input.gameUid, input.method, voucherCode,
        quote.subtotal_satang, quote.discount_satang, quote.net_satang,
        quote.fee_satang, quote.total_satang, quote.vat_satang, ttlSeconds,
      ],
    );
    const row = ins.rows[0];
    if (row) {
      orderId = row.id;
      expiresAt = row.expires_at;
    }
  }
  if (orderId === null || expiresAt === null) {
    throw new Error('could not allocate a unique order id');
  }

  for (const line of quote.items) {
    const product = productBySku.get(line.sku);
    if (!product) throw new Error('invariant: product missing after quote');
    await client.query(
      `INSERT INTO order_items (order_id, product_id, sku, name, unit_price_satang, quantity)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [orderId, product.id, line.sku, line.name, line.unit_price_satang, line.quantity],
    );
  }

  await client.query(
    `INSERT INTO order_events (order_id, seq, from_status, to_status, actor_type, actor_id, reason)
     VALUES ($1, 1, NULL, 'PENDING_PAYMENT', 'customer', 'guest', 'order created')`,
    [orderId],
  );

  return {
    ...quote,
    order_id: orderId,
    status: 'PENDING_PAYMENT',
    badge: customerBadge('PENDING_PAYMENT'),
    payment_method: input.method,
    voucher_code: voucherCode,
    expires_at: expiresAt.toISOString(),
  };
}
