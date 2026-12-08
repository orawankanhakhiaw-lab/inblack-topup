// State machine ของออเดอร์ (โจทย์ข้อ 5.3)
// ทุกการเปลี่ยนสถานะ "ต้องผ่านไฟล์นี้" ห้ามมีที่ไหนเขียน status ตรง ๆ
// ไฟล์นี้เป็น pure (ไม่แตะ DB) วันหลังฟังก์ชัน transitionOrder() ใน DB layer
// จะเรียก assertTransition() ก่อน แล้วค่อย UPDATE ... WHERE status = <สถานะเดิม>

import { DomainError } from './errors.js';

export const ORDER_STATUSES = [
  'PENDING_PAYMENT',
  'PAID',
  'IN_QUEUE',
  'IN_PROGRESS',
  'COMPLETED',
  'EXPIRED',
  'PAYMENT_FAILED',
  'FAILED',
  'REFUNDED',
  'NEEDS_REVIEW',
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

/**
 * ตารางที่ "อนุญาต" (whitelist): จากสถานะนี้ ไปได้เฉพาะสถานะเหล่านี้
 * อะไรที่ไม่อยู่ในตาราง = ปฏิเสธ
 *
 * ส่วนที่ตรงกับแผนภาพในโจทย์:
 *   PENDING_PAYMENT -> PAID | EXPIRED | PAYMENT_FAILED
 *   PAID -> IN_QUEUE -> IN_PROGRESS -> COMPLETED
 *   IN_PROGRESS -> FAILED -> REFUNDED
 *   COMPLETED -> REFUNDED
 *   (สถานะที่มีปัญหา) -> NEEDS_REVIEW
 *
 * ส่วนที่ "ผมเพิ่มเอง" (ต้องเขียนลง ADR — ดูคำอธิบายในแชท):
 *   EXPIRED -> PAID          จ่ายมาหลังหมดอายุแต่ยังมี stock (ข้อ 6)
 *   EXPIRED -> REFUNDED      จ่ายมาหลังหมดอายุและไม่มี stock -> คืนเงินอัตโนมัติ (ข้อ 6)
 *   PAYMENT_FAILED -> NEEDS_REVIEW   "จ่ายสำเร็จ" โผล่มาหลัง "จ่ายล้มเหลว" ให้คนดู
 *   NEEDS_REVIEW -> IN_QUEUE | COMPLETED | REFUNDED   ทางออกของคนตรวจ (retry / ยืนยันว่าเติมแล้ว / คืนเงิน)
 */
const TRANSITIONS: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = {
  PENDING_PAYMENT: ['PAID', 'EXPIRED', 'PAYMENT_FAILED', 'NEEDS_REVIEW'],
  PAID: ['IN_QUEUE', 'NEEDS_REVIEW'],
  IN_QUEUE: ['IN_PROGRESS', 'NEEDS_REVIEW'],
  IN_PROGRESS: ['COMPLETED', 'FAILED', 'NEEDS_REVIEW'],
  COMPLETED: ['REFUNDED'],
  EXPIRED: ['PAID', 'REFUNDED', 'NEEDS_REVIEW'],
  PAYMENT_FAILED: ['NEEDS_REVIEW'],
  FAILED: ['REFUNDED', 'NEEDS_REVIEW'],
  REFUNDED: [],
  NEEDS_REVIEW: ['IN_QUEUE', 'COMPLETED', 'REFUNDED'],
};

export function allowedNextStatuses(from: OrderStatus): readonly OrderStatus[] {
  return TRANSITIONS[from];
}

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

/** ไม่อนุญาต -> โยน DomainError('INVALID_TRANSITION') */
export function assertTransition(from: OrderStatus, to: OrderStatus): void {
  if (!canTransition(from, to)) {
    throw new DomainError('INVALID_TRANSITION', `cannot change order status from ${from} to ${to}`);
  }
}

/** สถานะปลายทาง: ไม่มีทางไปต่อ */
export function isTerminal(status: OrderStatus): boolean {
  return TRANSITIONS[status].length === 0;
}

// ---------- ข้อมูลสำหรับเขียน order_events (append-only) ----------

export type Actor =
  | { type: 'system'; id: string } // เช่น worker, expiry-job
  | { type: 'provider'; id: string } // เช่น mock-pay (webhook)
  | { type: 'customer'; id: string }
  | { type: 'admin'; id: string };

export interface TransitionRecord {
  from: OrderStatus;
  to: OrderStatus;
  actor: Actor;
  reason: string;
}

/**
 * ตรวจแล้วสร้างข้อมูลสำหรับบันทึกลง order_events
 * โจทย์บังคับว่าทุกการเปลี่ยนสถานะต้องมี actor + เหตุผล (เวลาให้ DB ใส่เอง)
 */
export function buildTransition(
  from: OrderStatus,
  to: OrderStatus,
  actor: Actor,
  reason: string,
): TransitionRecord {
  assertTransition(from, to);
  const trimmed = reason.trim();
  if (trimmed === '') {
    throw new DomainError('REASON_REQUIRED', 'a transition must have a reason');
  }
  return { from, to, actor, reason: trimmed };
}

// ---------- Badge ที่ลูกค้าเห็น (ข้อ 5.3 ท้ายสุด) ----------

export type CustomerBadge =
  | 'WAITING_PAYMENT' // รอชำระเงิน
  | 'IN_QUEUE' // อยู่ในคิว
  | 'IN_PROGRESS' // กำลังดำเนินการ
  | 'COMPLETED' // เสร็จสิ้น
  | 'EXPIRED' // หมดอายุ
  | 'PAYMENT_FAILED' // ชำระเงินไม่สำเร็จ
  | 'FAILED' // เติมไม่สำเร็จ (กำลังคืนเงิน)
  | 'REFUNDED' // คืนเงินแล้ว
  | 'UNDER_REVIEW'; // กำลังตรวจสอบ

const BADGE: Readonly<Record<OrderStatus, CustomerBadge>> = {
  PENDING_PAYMENT: 'WAITING_PAYMENT',
  PAID: 'IN_QUEUE', // จ่ายแล้วรอเข้าคิว: ลูกค้าไม่ต้องรู้ความต่างภายใน
  IN_QUEUE: 'IN_QUEUE',
  IN_PROGRESS: 'IN_PROGRESS',
  COMPLETED: 'COMPLETED',
  EXPIRED: 'EXPIRED',
  PAYMENT_FAILED: 'PAYMENT_FAILED',
  FAILED: 'FAILED',
  REFUNDED: 'REFUNDED',
  NEEDS_REVIEW: 'UNDER_REVIEW',
};

export function customerBadge(status: OrderStatus): CustomerBadge {
  return BADGE[status];
}
