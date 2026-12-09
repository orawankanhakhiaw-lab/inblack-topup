// POST /api/v1/orders/quote — ขอใบเสนอราคา (ไม่เขียนอะไรลงฐานข้อมูล)
// หน้า Checkout เรียกทุกครั้งที่ลูกค้าเปลี่ยนจำนวน/โค้ด/ช่องทางจ่าย เพื่อให้ราคาที่เห็นตรงกับ backend ทุกสตางค์

import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { DomainError } from '../domain/errors.js';
import type { PaymentMethod, VoucherRule } from '../domain/pricing.js';
import { buildQuote, type CatalogProduct } from '../domain/quote.js';

type QuoteBody = {
  items: Array<{ sku: string; quantity: number }>;
  voucher_code?: string;
  payment_method: PaymentMethod;
};

type ProductRow = { sku: string; name: string; price_satang: number; per_order_limit: number | null };

type VoucherRow = {
  kind: string;
  percent: number | null;
  cap_satang: number | null;
  amount_satang: number | null;
  min_subtotal_satang: number;
  max_uses: number | null;
  used_count: number;
};

// ตรวจข้อมูลเข้าด้วย JSON Schema (เข้มงวด: ห้ามมีฟิลด์เกิน ห้ามแปลงชนิดให้เอง)
const quoteBodySchema = {
  type: 'object',
  required: ['items', 'payment_method'],
  additionalProperties: false,
  properties: {
    items: {
      type: 'array',
      minItems: 1,
      maxItems: 20,
      items: {
        type: 'object',
        required: ['sku', 'quantity'],
        additionalProperties: false,
        properties: {
          sku: { type: 'string', minLength: 1, maxLength: 64 },
          quantity: { type: 'integer', minimum: 1, maximum: 100 },
        },
      },
    },
    voucher_code: { type: 'string', minLength: 1, maxLength: 32 },
    payment_method: { type: 'string', enum: ['PROMPTPAY', 'TRUEMONEY', 'CREDIT_CARD'] },
  },
} as const;

function toRule(row: VoucherRow): VoucherRule {
  if (row.kind === 'percent' && row.percent !== null && row.cap_satang !== null) {
    return {
      kind: 'percent',
      percent: row.percent,
      capSatang: row.cap_satang,
      minSubtotalSatang: row.min_subtotal_satang,
    };
  }
  if (row.kind === 'fixed' && row.amount_satang !== null) {
    return { kind: 'fixed', amountSatang: row.amount_satang, minSubtotalSatang: row.min_subtotal_satang };
  }
  // ไม่ควรเกิดขึ้น เพราะ constraint voucher_shape ในฐานข้อมูลกันไว้แล้ว
  throw new Error('voucher row does not match its declared kind');
}

export function registerQuoteRoute(app: FastifyInstance, db: Pool): void {
  app.post<{ Body: QuoteBody }>(
    '/api/v1/orders/quote',
    { schema: { body: quoteBodySchema } },
    async (request) => {
      const body = request.body;

      // ราคามาจากฐานข้อมูลเท่านั้น ไม่เชื่อราคาที่ลูกค้าส่งมา
      const products = await db.query<ProductRow>(
        `SELECT sku, name, price_satang, per_order_limit
           FROM products
          WHERE active AND sku = ANY($1::text[])`,
        [body.items.map((i) => i.sku)],
      );
      const catalog = new Map<string, CatalogProduct>(
        products.rows.map((r): [string, CatalogProduct] => [
          r.sku,
          { sku: r.sku, name: r.name, priceSatang: r.price_satang, perOrderLimit: r.per_order_limit },
        ]),
      );

      let voucher: VoucherRule | null = null;
      if (body.voucher_code !== undefined) {
        const code = body.voucher_code.trim().toUpperCase(); // โค้ดเก็บเป็นตัวพิมพ์ใหญ่เสมอ
        const found = await db.query<VoucherRow>(
          `SELECT kind, percent, cap_satang, amount_satang, min_subtotal_satang, max_uses, used_count
             FROM vouchers
            WHERE active AND code = $1`,
          [code],
        );
        const row = found.rows[0];
        if (!row) throw new DomainError('VOUCHER_NOT_FOUND', 'voucher code not found');
        // เช็คเบื้องต้นเพื่อแจ้งลูกค้าเร็ว ๆ ; ตอนสั่งซื้อจริงจะเช็คซ้ำแบบกันแย่งกันอีกชั้น
        if (row.max_uses !== null && row.used_count >= row.max_uses) {
          throw new DomainError('VOUCHER_EXHAUSTED', 'voucher has no uses left');
        }
        voucher = toRule(row);
      }

      return buildQuote({ items: body.items, catalog, voucher, method: body.payment_method });
    },
  );
}
