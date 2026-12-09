// ประกอบ "ใบเสนอราคา" จากรายการที่ลูกค้าเลือก — ฟังก์ชันล้วน ไม่แตะ DB
// (ข้อมูลสินค้ากับกฎโค้ดถูกโหลดมาให้แล้ว) ใช้ calculatePrice ตัวเดิมที่เทสต์ไว้แล้วทำการคิดเงิน

import { DomainError } from './errors.js';
import { calculatePrice, type PaymentMethod, type PriceLine, type VoucherRule } from './pricing.js';

export interface QuoteItemInput {
  sku: string;
  quantity: number;
}

export interface CatalogProduct {
  sku: string;
  name: string;
  priceSatang: number;
  perOrderLimit: number | null; // null = ไม่จำกัดต่อออเดอร์
}

export interface QuoteItem {
  sku: string;
  name: string;
  unit_price_satang: number;
  quantity: number;
  line_total_satang: number;
}

export interface Quote {
  items: QuoteItem[];
  subtotal_satang: number;
  discount_satang: number;
  net_satang: number;
  fee_satang: number;
  total_satang: number;
  vat_satang: number;
  currency: 'THB';
}

export interface QuoteInput {
  items: readonly QuoteItemInput[];
  catalog: ReadonlyMap<string, CatalogProduct>;
  voucher: VoucherRule | null;
  method: PaymentMethod;
}

export function buildQuote(input: QuoteInput): Quote {
  const seen = new Set<string>();
  const lines: PriceLine[] = [];
  const items: QuoteItem[] = [];

  for (const item of input.items) {
    // order_items มี UNIQUE (order_id, product_id) จึงห้ามมี sku เดียวกันสองบรรทัด
    if (seen.has(item.sku)) {
      throw new DomainError('DUPLICATE_ITEM', `sku ${item.sku} appears more than once`);
    }
    seen.add(item.sku);

    const product = input.catalog.get(item.sku);
    if (!product) {
      throw new DomainError('PRODUCT_NOT_FOUND', `unknown sku ${item.sku}`);
    }
    if (product.perOrderLimit !== null && item.quantity > product.perOrderLimit) {
      throw new DomainError(
        'PER_ORDER_LIMIT',
        `${item.sku} allows at most ${product.perOrderLimit} per order`,
      );
    }

    lines.push({ unitPriceSatang: product.priceSatang, quantity: item.quantity });
    items.push({
      sku: product.sku,
      name: product.name,
      unit_price_satang: product.priceSatang,
      quantity: item.quantity,
      line_total_satang: product.priceSatang * item.quantity,
    });
  }

  const price = calculatePrice({ lines, voucher: input.voucher, method: input.method });
  return {
    items,
    subtotal_satang: price.subtotal,
    discount_satang: price.discount,
    net_satang: price.net,
    fee_satang: price.fee,
    total_satang: price.total,
    vat_satang: price.vat,
    currency: 'THB',
  };
}
