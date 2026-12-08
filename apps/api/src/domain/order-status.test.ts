import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ORDER_STATUSES, allowedNextStatuses, assertTransition, buildTransition,
  canTransition, customerBadge, isTerminal, type OrderStatus,
} from './order-status.js';
import { DomainError } from './errors.js';

const system = { type: 'system', id: 'test' } as const;

// รายการที่ "ถูกต้อง" เขียนแยกต่างหากจากโค้ด เพื่อให้เทสต์เป็นผู้ตรวจ ไม่ใช่ copy จากตาราง
const VALID: ReadonlyArray<readonly [OrderStatus, OrderStatus]> = [
  ['PENDING_PAYMENT', 'PAID'],
  ['PENDING_PAYMENT', 'EXPIRED'],
  ['PENDING_PAYMENT', 'PAYMENT_FAILED'],
  ['PENDING_PAYMENT', 'NEEDS_REVIEW'],
  ['PAID', 'IN_QUEUE'],
  ['PAID', 'NEEDS_REVIEW'],
  ['IN_QUEUE', 'IN_PROGRESS'],
  ['IN_QUEUE', 'NEEDS_REVIEW'],
  ['IN_PROGRESS', 'COMPLETED'],
  ['IN_PROGRESS', 'FAILED'],
  ['IN_PROGRESS', 'NEEDS_REVIEW'],
  ['COMPLETED', 'REFUNDED'],
  ['EXPIRED', 'PAID'],
  ['EXPIRED', 'REFUNDED'],
  ['EXPIRED', 'NEEDS_REVIEW'],
  ['PAYMENT_FAILED', 'NEEDS_REVIEW'],
  ['FAILED', 'REFUNDED'],
  ['FAILED', 'NEEDS_REVIEW'],
  ['NEEDS_REVIEW', 'IN_QUEUE'],
  ['NEEDS_REVIEW', 'COMPLETED'],
  ['NEEDS_REVIEW', 'REFUNDED'],
];

test('ทุก transition ที่ถูกต้อง ต้องผ่าน', () => {
  for (const [from, to] of VALID) {
    assert.equal(canTransition(from, to), true, `${from} -> ${to}`);
    assert.doesNotThrow(() => assertTransition(from, to));
  }
});

test('ทุกคู่ที่ไม่อยู่ในรายการถูกต้อง (10x10 = 100 คู่) ต้องถูกปฏิเสธ รวมถึงเปลี่ยนเป็นสถานะเดิม', () => {
  const validKeys = new Set(VALID.map(([a, b]) => `${a}>${b}`));
  let rejected = 0;
  for (const from of ORDER_STATUSES) {
    for (const to of ORDER_STATUSES) {
      if (validKeys.has(`${from}>${to}`)) continue;
      assert.equal(canTransition(from, to), false, `${from} -> ${to}`);
      assert.throws(
        () => assertTransition(from, to),
        (e: unknown) => e instanceof DomainError && e.code === 'INVALID_TRANSITION',
      );
      rejected++;
    }
  }
  assert.equal(rejected, ORDER_STATUSES.length ** 2 - VALID.length); // 100 - 21 = 79
});

test('เส้นทางปกติ: PENDING_PAYMENT -> PAID -> IN_QUEUE -> IN_PROGRESS -> COMPLETED', () => {
  const path: OrderStatus[] = ['PENDING_PAYMENT', 'PAID', 'IN_QUEUE', 'IN_PROGRESS', 'COMPLETED'];
  for (let i = 1; i < path.length; i++) assertTransition(path[i - 1] as OrderStatus, path[i] as OrderStatus);
});

test('ห้ามข้ามขั้น: จ่ายเงินแล้วข้ามไป COMPLETED / IN_PROGRESS ไม่ได้', () => {
  assert.equal(canTransition('PENDING_PAYMENT', 'COMPLETED'), false);
  assert.equal(canTransition('PENDING_PAYMENT', 'IN_PROGRESS'), false);
  assert.equal(canTransition('PAID', 'COMPLETED'), false);
  assert.equal(canTransition('PAID', 'IN_PROGRESS'), false);
});

test('ห้ามย้อนสถานะ: payment.failed หลัง payment.succeeded (PAID -> PAYMENT_FAILED) ต้องไม่ได้', () => {
  for (const s of ['PAID', 'IN_QUEUE', 'IN_PROGRESS', 'COMPLETED'] as const) {
    assert.equal(canTransition(s, 'PAYMENT_FAILED'), false, s);
    assert.equal(canTransition(s, 'PENDING_PAYMENT'), false, s);
  }
});

test('PAYMENT_FAILED เข้าได้จาก PENDING_PAYMENT เท่านั้น', () => {
  const from = ORDER_STATUSES.filter((s) => canTransition(s, 'PAYMENT_FAILED'));
  assert.deepEqual(from, ['PENDING_PAYMENT']);
});

test('จ่ายมาหลังหมดอายุ: EXPIRED -> PAID (ยังมี stock) หรือ EXPIRED -> REFUNDED (ไม่มี stock)', () => {
  assert.equal(canTransition('EXPIRED', 'PAID'), true);
  assert.equal(canTransition('EXPIRED', 'REFUNDED'), true);
  assert.equal(canTransition('EXPIRED', 'COMPLETED'), false);
});

test('COMPLETED ไปได้แค่ REFUNDED และ REFUNDED เป็นปลายทางจริง', () => {
  assert.deepEqual(allowedNextStatuses('COMPLETED'), ['REFUNDED']);
  assert.equal(isTerminal('REFUNDED'), true);
  assert.deepEqual(ORDER_STATUSES.filter(isTerminal), ['REFUNDED']);
});

test('ทุกสถานะ (ที่ไม่ใช่ REFUNDED) มีทางไปจบที่ REFUNDED ได้ — ไม่มีสถานะทางตัน', () => {
  for (const start of ORDER_STATUSES) {
    const seen = new Set<OrderStatus>([start]);
    const stack: OrderStatus[] = [start];
    while (stack.length > 0) {
      const cur = stack.pop() as OrderStatus;
      for (const nxt of allowedNextStatuses(cur)) {
        if (!seen.has(nxt)) { seen.add(nxt); stack.push(nxt); }
      }
    }
    assert.ok(seen.has('REFUNDED'), `${start} cannot reach REFUNDED`);
  }
});

test('ทุกสถานะ ยกเว้นต้นทาง เข้าถึงได้จาก PENDING_PAYMENT (ไม่มีสถานะที่ไม่มีวันถึง)', () => {
  const seen = new Set<OrderStatus>(['PENDING_PAYMENT']);
  const stack: OrderStatus[] = ['PENDING_PAYMENT'];
  while (stack.length > 0) {
    for (const nxt of allowedNextStatuses(stack.pop() as OrderStatus)) {
      if (!seen.has(nxt)) { seen.add(nxt); stack.push(nxt); }
    }
  }
  assert.equal(seen.size, ORDER_STATUSES.length);
});

test('buildTransition: ได้ข้อมูลสำหรับ order_events และตัดช่องว่างของเหตุผล', () => {
  const rec = buildTransition('PENDING_PAYMENT', 'PAID', { type: 'provider', id: 'mock-pay' }, '  payment.succeeded evt_1  ');
  assert.deepEqual(rec, {
    from: 'PENDING_PAYMENT', to: 'PAID',
    actor: { type: 'provider', id: 'mock-pay' }, reason: 'payment.succeeded evt_1',
  });
});

test('buildTransition: ไม่มีเหตุผล หรือ transition ผิด ต้องโยน error', () => {
  assert.throws(
    () => buildTransition('PAID', 'IN_QUEUE', system, '   '),
    (e: unknown) => e instanceof DomainError && e.code === 'REASON_REQUIRED',
  );
  assert.throws(
    () => buildTransition('PAID', 'COMPLETED', system, 'skip'),
    (e: unknown) => e instanceof DomainError && e.code === 'INVALID_TRANSITION',
  );
});

test('Badge ลูกค้า: 4 กลุ่มหลักตรงโจทย์ + สถานะอื่นมี badge ครบ', () => {
  assert.equal(customerBadge('PENDING_PAYMENT'), 'WAITING_PAYMENT');
  assert.equal(customerBadge('PAID'), 'IN_QUEUE');
  assert.equal(customerBadge('IN_QUEUE'), 'IN_QUEUE');
  assert.equal(customerBadge('IN_PROGRESS'), 'IN_PROGRESS');
  assert.equal(customerBadge('COMPLETED'), 'COMPLETED');
  for (const s of ORDER_STATUSES) assert.ok(customerBadge(s));
});
