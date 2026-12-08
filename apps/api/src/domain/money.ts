// เครื่องมือคิดเลขสำหรับ "เงิน" — ใช้เฉพาะจำนวนเต็ม (หน่วยสตางค์)
// ห้ามใช้ทศนิยมกับเงิน จึงไม่ใช้ Math.floor / Math.ceil / Math.round
// แต่เขียนการหารแบบจำนวนเต็มเอง (ใช้ตัวดำเนินการ % ที่ให้ผลเป็นจำนวนเต็มเสมอ)

import { DomainError } from './errors.js';

/** ตรวจว่าเป็นจำนวนเต็มไม่ติดลบ (และไม่ใหญ่เกินกว่าจะคำนวณแม่น) */
export function assertSatang(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new DomainError('INVALID_AMOUNT', `${label} must be a non-negative integer (satang)`);
  }
}

/** หารแล้ว "ปัดลง" — ใช้กับ n >= 0, d > 0 */
export function floorDiv(n: number, d: number): number {
  return (n - (n % d)) / d;
}

/** หารแล้ว "ปัดขึ้น" — เช่น 1879.2 -> 1880 */
export function ceilDiv(n: number, d: number): number {
  return floorDiv(n + d - 1, d);
}

/** หารแล้ว "ปัดครึ่งขึ้น" — เช่น 2.5 -> 3, 2.4 -> 2 (คิดจาก floor(n/d + 1/2) = floor((2n + d) / 2d)) */
export function roundHalfUpDiv(n: number, d: number): number {
  return floorDiv(2 * n + d, 2 * d);
}
