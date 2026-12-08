// โมดูลคำนวณราคา — ฟังก์ชันล้วน (pure function) ไม่แตะ DB / เวลา / network
// ทำตามลำดับในโจทย์ข้อ 5.2 เป๊ะ ๆ  หน่วยทั้งหมด = สตางค์ (จำนวนเต็ม)

import { DomainError } from './errors.js';
import { assertSatang, ceilDiv, floorDiv, roundHalfUpDiv } from './money.js';

export type PaymentMethod = 'PROMPTPAY' | 'TRUEMONEY' | 'CREDIT_CARD';

export interface PriceLine {
  unitPriceSatang: number; // ราคาต่อชิ้น (รวม VAT แล้ว) "ณ ตอนสร้างออเดอร์"
  quantity: number;
}

/** กฎของโค้ดส่วนลด (ข้อมูลมาจาก DB; การนับสิทธิ์ใช้โค้ดทำใน DB ไม่ใช่ที่นี่) */
export type VoucherRule =
  | {
      kind: 'percent';
      percent: number; // เช่น 10 = 10%
      capSatang: number; // เพดานส่วนลด
      minSubtotalSatang: number;
    }
  | {
      kind: 'fixed';
      amountSatang: number;
      minSubtotalSatang: number;
    };

export interface PriceInput {
  lines: readonly PriceLine[];
  voucher?: VoucherRule | null;
  method: PaymentMethod;
}

export interface PriceBreakdown {
  subtotal: number;
  discount: number;
  net: number;
  fee: number;
  total: number;
  vat: number; // VAT ที่รวมอยู่ใน total แล้ว (แสดงในใบเสร็จ)
}

// อัตราค่าธรรมเนียมเก็บเป็น basis point (1 bp = 0.01%) เพื่อไม่ต้องใช้ทศนิยม
//   1.5% = 150 bp, 2.9% = 290 bp
const BP_DENOMINATOR = 10_000;
const TRUEMONEY_RATE_BP = 150;
const CARD_RATE_BP = 290;
const CARD_FIXED_FEE_SATANG = 300; // ฿3.00

function calcSubtotal(lines: readonly PriceLine[]): number {
  if (lines.length === 0) {
    throw new DomainError('EMPTY_CART', 'cart must contain at least one line');
  }
  let subtotal = 0;
  for (const line of lines) {
    assertSatang(line.unitPriceSatang, 'unitPriceSatang');
    if (!Number.isSafeInteger(line.quantity) || line.quantity < 1) {
      throw new DomainError('INVALID_QUANTITY', 'quantity must be an integer >= 1');
    }
    subtotal += line.unitPriceSatang * line.quantity;
  }
  assertSatang(subtotal, 'subtotal');
  return subtotal;
}

function calcDiscount(subtotal: number, voucher: VoucherRule | null | undefined): number {
  if (!voucher) return 0;

  // ตรวจยอดขั้นต่ำจาก subtotal (ก่อนหักส่วนลด) ตามโจทย์
  if (subtotal < voucher.minSubtotalSatang) {
    throw new DomainError(
      'VOUCHER_MIN_SPEND_NOT_MET',
      `minimum subtotal is ${voucher.minSubtotalSatang} satang`,
    );
  }

  if (voucher.kind === 'percent') {
    // เปอร์เซ็นต์ "ปัดลง" แล้วค่อยจำกัดด้วยเพดาน
    const raw = floorDiv(subtotal * voucher.percent, 100);
    return Math.min(raw, voucher.capSatang);
  }
  // ส่วนลดคงที่ แต่ต้องไม่เกินยอดสินค้า (กัน net ติดลบ)
  return Math.min(voucher.amountSatang, subtotal);
}

function calcFee(net: number, method: PaymentMethod): number {
  switch (method) {
    case 'PROMPTPAY':
      return 0;
    case 'TRUEMONEY':
      // 1.5% ของ net "ปัดขึ้น"
      return ceilDiv(net * TRUEMONEY_RATE_BP, BP_DENOMINATOR);
    case 'CREDIT_CARD':
      // 2.9% ของ net "ปัดขึ้น" แล้วบวก ฿3.00
      return ceilDiv(net * CARD_RATE_BP, BP_DENOMINATOR) + CARD_FIXED_FEE_SATANG;
  }
}

/** VAT ที่รวมอยู่ในราคาแล้ว = total - ราคาก่อน VAT (ปัดครึ่งขึ้น) */
function calcVat(total: number): number {
  const beforeVat = roundHalfUpDiv(total * 100, 107);
  return total - beforeVat;
}

export function calculatePrice(input: PriceInput): PriceBreakdown {
  const subtotal = calcSubtotal(input.lines); // 1. subtotal
  const discount = calcDiscount(subtotal, input.voucher); // 2. discount
  const net = subtotal - discount; // 3. net
  const fee = calcFee(net, input.method); // 4. fee (คิดจาก net)
  const total = net + fee; // 5. total
  const vat = calcVat(total); // 6. vat
  return { subtotal, discount, net, fee, total, vat };
}
