import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HttpError, errorToProblem } from './problem.js';
import { DomainError } from '../domain/errors.js';

const RID = 'req-123';

test('HttpError -> status/code ตามที่โยน', () => {
  const p = errorToProblem(new HttpError(404, 'NOT_FOUND', 'product not found'), RID);
  assert.deepEqual(p, {
    type: 'about:blank', title: 'Not Found', status: 404,
    code: 'NOT_FOUND', detail: 'product not found', request_id: RID,
  });
});

test('DomainError -> status ตามตารางแปลง และคง code ของกฎธุรกิจ', () => {
  const a = errorToProblem(new DomainError('INVALID_TRANSITION', 'cannot go there'), RID);
  assert.equal(a.status, 409);
  assert.equal(a.code, 'INVALID_TRANSITION');
  const b = errorToProblem(new DomainError('VOUCHER_MIN_SPEND_NOT_MET', 'min spend'), RID);
  assert.equal(b.status, 422);
  assert.equal(b.code, 'VOUCHER_MIN_SPEND_NOT_MET');
});

test('error ของ Fastify: ข้อมูลไม่ตรง schema -> 400 VALIDATION_ERROR', () => {
  const err = Object.assign(new Error('body/email must match format "email"'), { validation: [{}], statusCode: 400 });
  const p = errorToProblem(err, RID);
  assert.equal(p.status, 400);
  assert.equal(p.code, 'VALIDATION_ERROR');
});

test('error ของ Fastify ที่ไม่ใช่ validation (เช่น JSON เสีย) -> BAD_REQUEST ตาม statusCode', () => {
  const err = Object.assign(new Error('Unexpected token'), { statusCode: 400 });
  const p = errorToProblem(err, RID);
  assert.equal(p.status, 400);
  assert.equal(p.code, 'BAD_REQUEST');
});

test('บั๊กที่ไม่คาดคิด -> 500 และห้ามรั่วข้อความภายใน', () => {
  const p = errorToProblem(new Error('password=hunter2 relation "orders" does not exist'), RID);
  assert.equal(p.status, 500);
  assert.equal(p.code, 'INTERNAL_ERROR');
  assert.equal(p.detail, 'unexpected error');
  assert.ok(!JSON.stringify(p).includes('hunter2'));
});

test('สิ่งที่ไม่ใช่ Error (เช่น string, null) -> 500 ไม่พัง', () => {
  assert.equal(errorToProblem('boom', RID).status, 500);
  assert.equal(errorToProblem(null, RID).status, 500);
  assert.equal(errorToProblem(undefined, RID).status, 500);
});

test('ทุก Problem มี request_id และ type เป็น about:blank', () => {
  for (const e of [new HttpError(404, 'X', 'x'), new DomainError('EMPTY_CART', 'x'), new Error('x')]) {
    const p = errorToProblem(e, RID);
    assert.equal(p.request_id, RID);
    assert.equal(p.type, 'about:blank');
  }
});
