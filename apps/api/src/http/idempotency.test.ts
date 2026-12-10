import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requireIdempotencyKey, requestHash, withIdempotency } from './idempotency.js';
import { HttpError } from './problem.js';
import { DomainError } from '../domain/errors.js';

test('key required and valid opaque token', () => {
  assert.throws(() => requireIdempotencyKey(undefined), { code: 'IDEMPOTENCY_KEY_REQUIRED' });
  for (const key of ['', ' ', 'a,b', ['a','b'], 'a b', 'x'.repeat(256)]) {
    assert.throws(() => requireIdempotencyKey(key), { code: 'INVALID_IDEMPOTENCY_KEY' });
  }
  assert.equal(requireIdempotencyKey('Ab-123'), 'Ab-123');
  assert.equal(requireIdempotencyKey('x'.repeat(255)).length, 255);
});

test('hash ignores object property order, but detects changed values and array order', () => {
  assert.equal(requestHash({ a: 1, b: [{ x: 2, y: 3 }] }), requestHash({ b: [{ y: 3, x: 2 }], a: 1 }));
  assert.notEqual(requestHash({ a: 1 }), requestHash({ a: 2 }));
  assert.notEqual(requestHash([1, 2]), requestHash([2, 1]));
});

type Row = { request_hash: string; response_status: number | null; response_body: string | null };
function fake(existing?: Row) {
  const log: string[] = [];
  const calls: unknown[][] = [];
  let released = false;
  const client = {
    async query(sql: string, params: unknown[] = []) {
      log.push(sql);
      calls.push(params);
      if (sql.startsWith('INSERT INTO idempotency_keys')) return { rowCount: existing ? 0 : 1 };
      if (sql.startsWith('SELECT request_hash')) return { rows: existing ? [existing] : [] };
      return { rowCount: 1 };
    },
    release() { released = true; },
  };
  return { db: { connect: async () => client } as never, log, calls, released: () => released };
}
const hash = requestHash({ a: 1 });
const response = { status: 201, body: '{"order_id":"ABC"}' };

test('new key: claim, business operation, store exact text, commit', async () => {
  const t = fake();
  const result = await withIdempotency(t.db, 'orders.create', 'key', hash, 'req', async () => {
    t.log.push('business');
    return response;
  });
  assert.deepEqual(result, response);
  const update = t.log.findIndex(sql => sql.startsWith('UPDATE idempotency_keys'));
  assert.ok(t.log.indexOf('business') < update);
  assert.deepEqual(t.calls.find(p => p.includes(response.body)), ['orders.create', 'key', 201, response.body]);
  assert.equal(t.log.at(-1), 'COMMIT');
  assert.ok(t.released());
});

test('same key/hash replays stored bytes without business operation', async () => {
  const t = fake({ request_hash: hash, response_status: 201, response_body: ' { "original": true } ' });
  const result = await withIdempotency(t.db, 'orders.create', 'key', hash, 'req', async () => {
    assert.fail('business must not execute');
  });
  assert.deepEqual(result, { status: 201, body: ' { "original": true } ' });
  assert.equal(t.log.at(-1), 'COMMIT');
});

test('same key different hash rejects 422 without business operation', async () => {
  const t = fake({ request_hash: 'other', response_status: 201, response_body: '{}' });
  await assert.rejects(withIdempotency(t.db, 'orders.create', 'key', hash, 'req', async () => {
    assert.fail('business must not execute');
  }), (e: unknown) => e instanceof HttpError && e.status === 422 && e.code === 'IDEMPOTENCY_KEY_REUSED');
  assert.equal(t.log.at(-1), 'ROLLBACK');
  assert.ok(t.released());
});

test('business error rolls back to savepoint then caches original problem including request_id', async () => {
  const t = fake();
  const result = await withIdempotency(t.db, 'orders.create', 'key', hash, 'first', async () => {
    throw new DomainError('OUT_OF_STOCK', 'sold out');
  });
  assert.equal(result.status, 409);
  assert.equal(JSON.parse(result.body).request_id, 'first');
  assert.ok(t.log.includes('ROLLBACK TO SAVEPOINT business_operation'));
  assert.equal(t.log.at(-1), 'COMMIT');
});

test('unexpected error fully rolls back; no response cached; releases connection', async () => {
  const t = fake();
  await assert.rejects(withIdempotency(t.db, 'orders.create', 'key', hash, 'req', async () => {
    throw new Error('database disconnected');
  }), /database disconnected/);
  assert.ok(!t.log.some(s => s.startsWith('UPDATE idempotency_keys')));
  assert.equal(t.log.at(-1), 'ROLLBACK');
  assert.ok(t.released());
});
