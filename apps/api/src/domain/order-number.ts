// เลขออเดอร์ รูปแบบ ORD-XXXXXXXXXXXXX-CCC  (โจทย์ข้อ 5.1)
//   X = เลขสุ่ม 13 หลัก  (ห้ามเรียงลำดับ ห้ามเดาจากเวลาได้)
//   C = checksum = (เลข 13 หลัก) mod 997 เติม 0 ข้างหน้าให้ครบ 3 หลัก

import { randomInt } from 'node:crypto';

const CHECKSUM_MOD = 997;
const ORDER_ID_PATTERN = /^ORD-(\d{13})-(\d{3})$/;

// 13 หลักเต็ม = ช่วง 1,000,000,000,000 ถึง 9,999,999,999,999
// (ตัวเลขนี้ต่ำกว่า 2^53 จึงเป็นจำนวนเต็มที่แม่นยำ และใช้ % ได้ปลอดภัย)
const MIN_13_DIGITS = 1_000_000_000_000;
const MAX_13_DIGITS_EXCLUSIVE = 10_000_000_000_000;

/** คำนวณ checksum 3 หลักจากเลขสุ่ม 13 หลัก */
export function computeChecksum(digits13: string): string {
  if (!/^\d{13}$/.test(digits13)) {
    throw new Error('digits13 must be exactly 13 digits');
  }
  return String(Number(digits13) % CHECKSUM_MOD).padStart(3, '0');
}

/**
 * สร้างเลขออเดอร์ใหม่
 * ใช้ crypto.randomInt (สุ่มแบบปลอดภัยทางการเข้ารหัส) ไม่ใช่ Math.random
 * เพราะ Math.random คาดเดาลำดับถัดไปได้ ซึ่งขัดกับเป้าหมายกัน enumeration
 */
export function generateOrderId(): string {
  const digits = String(randomInt(MIN_13_DIGITS, MAX_13_DIGITS_EXCLUSIVE));
  return `ORD-${digits}-${computeChecksum(digits)}`;
}

export type OrderIdCheck =
  | { valid: true; digits: string }
  | { valid: false; reason: 'BAD_FORMAT' | 'BAD_CHECKSUM' };

/** ตรวจรูปแบบ + checksum (ใช้ทั้ง backend และเป็นต้นแบบให้ฝั่ง frontend) */
export function checkOrderId(input: string): OrderIdCheck {
  const m = ORDER_ID_PATTERN.exec(input);
  if (!m) return { valid: false, reason: 'BAD_FORMAT' };
  const digits = m[1] as string;
  const checksum = m[2] as string;
  if (computeChecksum(digits) !== checksum) {
    return { valid: false, reason: 'BAD_CHECKSUM' };
  }
  return { valid: true, digits };
}

export function isValidOrderId(input: string): boolean {
  return checkOrderId(input).valid;
}
