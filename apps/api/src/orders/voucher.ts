// แปลงแถวโค้ดส่วนลดจากฐานข้อมูล เป็นกฎที่โมดูลราคาเข้าใจ (ใช้ทั้ง quote และ สร้างออเดอร์)

import type { VoucherRule } from '../domain/pricing.js';

export type VoucherRuleRow = {
  kind: string;
  percent: number | null;
  cap_satang: number | null;
  amount_satang: number | null;
  min_subtotal_satang: number;
};

export function toRule(row: VoucherRuleRow): VoucherRule {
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
