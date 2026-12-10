// Run ONLY against a disposable development stack. No production or shared DB.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const base = process.env.P0_TEST_BASE_URL ?? 'http://localhost:8080';
const dbUrl = process.env.P0_TEST_DATABASE_URL;
if (process.env.P0_TEST_CONFIRM !== 'DISPOSABLE_DATABASE' || !dbUrl) {
  throw new Error('Set P0_TEST_CONFIRM=DISPOSABLE_DATABASE and P0_TEST_DATABASE_URL. This suite truncates test orders and keys.');
}
const url = new URL(dbUrl);
const local = ['localhost', '127.0.0.1', '[::1]'];
const apiUrl = new URL(base);
const compose = process.env.P0_TEST_NETWORK === 'compose' && url.hostname === 'postgres' && apiUrl.hostname === 'proxy';
if (!compose && (!local.includes(url.hostname) || !local.includes(apiUrl.hostname))) throw new Error('Use a local disposable stack or explicit Compose test network.');
const db = new pg.Pool({ connectionString: dbUrl, max: 2 });
const run = randomUUID();
const body = (i, sku = 'FLASH-SKIN-01', voucher, email = `${run}-${i}@example.test`) => ({
  items: [{ sku, quantity: 1 }], payment_method: 'PROMPTPAY', email, game_uid: 'UID-123',
  ...(voucher ? { voucher_code: voucher } : {}),
});
async function post(payload, key = randomUUID()) {
  const headers = { 'content-type': 'application/json' };
  if (key !== null) headers['Idempotency-Key'] = key;
  const res = await fetch(base + '/api/v1/orders', {
    method: 'POST', headers, body: JSON.stringify(payload), signal: AbortSignal.timeout(120_000),
  });
  const bytes = Buffer.from(await res.arrayBuffer());
  return { status: res.status, bytes, json: JSON.parse(bytes.toString('utf8')) };
}
async function burst(n, fn) {
  // allSettled waits for every request even if one fails, before cleanup
  const settled = await Promise.allSettled(Array.from({ length: n }, (_, i) => fn(i)));
  const bad = settled.find(r => r.status === 'rejected');
  if (bad) throw bad.reason;
  return settled.map(r => r.value);
}
function assertResults(results, successes, errorCode, status = 409) {
  const ok = results.filter(r => r.status === 201);
  assert.equal(ok.length, successes);
  for (const r of results.filter(r => r.status !== 201)) {
    assert.equal(r.status, status);
    assert.equal(r.json.code, errorCode);
  }
}
async function snapshot() {
  const res = await db.query(`SELECT
    (SELECT count(*)::int FROM orders) AS orders,
    (SELECT count(*)::int FROM order_items) AS items,
    (SELECT count(*)::int FROM order_events) AS events,
    (SELECT count(*)::int FROM idempotency_keys) AS keys,
    (SELECT stock FROM products WHERE sku='FLASH-SKIN-01') AS stock,
    (SELECT used_count FROM vouchers WHERE code='SAVE10') AS voucher`);
  return res.rows[0];
}
async function expectDb(orders, stock, voucher, keys) {
  assert.deepEqual(await snapshot(), { orders, items: orders, events: orders, keys, stock, voucher });
}
async function reset() {
  // Only after explicit confirmation + empty baseline. Do not run alongside other users.
  await db.query(`BEGIN;
    TRUNCATE orders, order_items, order_events, idempotency_keys RESTART IDENTITY CASCADE;
    UPDATE products SET stock=100 WHERE sku='FLASH-SKIN-01';
    UPDATE vouchers SET used_count=0;
    COMMIT;`);
}
let mayReset = false;
try {
  await expectDb(0, 100, 0, 0);
  mayReset = true;
  const missing = await post(body(0), null);
  assert.equal(missing.status, 400);
  assert.equal(missing.json.code, 'IDEMPOTENCY_KEY_REQUIRED');
  await expectDb(0, 100, 0, 0);
  console.log('PASS missing key -> 400, no writes');

  const key = randomUUID();
  const payload = body(1);
  const same = await burst(20, () => post(payload, key));
  assertResults(same, 20);
  for (const r of same) assert.ok(r.bytes.equals(same[0].bytes), 'response bytes differ');
  await expectDb(1, 99, 0, 1);
  const conflict = await post({ ...payload, game_uid: 'UID-999' }, key);
  assert.equal(conflict.status, 422);
  assert.equal(conflict.json.code, 'IDEMPOTENCY_KEY_REUSED');
  await expectDb(1, 99, 0, 1);
  console.log('PASS 20 same key -> 1 order, identical bytes; changed body -> 422');

  await db.query("UPDATE idempotency_keys SET expires_at=now()-interval '1 second' WHERE idem_key=$1", [key]);
  assert.equal((await post({ ...payload, game_uid: 'UID-999' }, key)).status, 201);
  await expectDb(2, 98, 0, 1);
  console.log('PASS expired key can be reused');
  await reset();

  const stock = await burst(500, i => post(body(i)));
  assertResults(stock, 100, 'OUT_OF_STOCK');
  await expectDb(100, 0, 0, 500);
  console.log('PASS 500 requests -> 100 orders, 400 OUT_OF_STOCK, stock=0');

  const errorKey = randomUUID();
  const failBody = body(900);
  const failed = await post(failBody, errorKey);
  assert.equal(failed.status, 409);
  assert.equal(failed.json.code, 'OUT_OF_STOCK');
  const replay = await post(failBody, errorKey);
  assert.equal(replay.status, 409);
  assert.ok(replay.bytes.equals(failed.bytes));
  await expectDb(100, 0, 0, 501);
  console.log('PASS business error replay matches original bytes');
  // voucher ถูกเพิ่มก่อนตัด stock; savepoint ต้องคืน voucher เมื่อ stock หมด
  const rollback = await post({ ...body(901, 'DIAMOND-1000', 'SAVE10'),
    items: [{ sku: 'DIAMOND-1000', quantity: 1 }, { sku: 'FLASH-SKIN-01', quantity: 1 }] });
  assert.equal(rollback.status, 409);
  assert.equal(rollback.json.code, 'OUT_OF_STOCK');
  await expectDb(100, 0, 0, 502);
  console.log('PASS failed stock reservation rolls back voucher usage and order writes');
  await reset();

  const voucher = await burst(30, i => post(body(i, 'DIAMOND-1000', 'SAVE10')));
  assertResults(voucher, 10, 'VOUCHER_EXHAUSTED');
  await expectDb(10, 100, 10, 30);
  console.log('PASS 30 SAVE10 requests -> 10 orders and 20 VOUCHER_EXHAUSTED');
  await reset();

  const voucherEmail = await burst(20, i => post(body(i, 'DIAMOND-1000', 'SAVE10', 'same@example.test')));
  assertResults(voucherEmail, 1, 'PER_CUSTOMER_LIMIT');
  await expectDb(1, 100, 1, 20);
  console.log('PASS one email SAVE10 -> 1 order');
  await reset();

  const skinEmail = await burst(20, i => post(body(i, 'FLASH-SKIN-01', undefined, 'same@example.test')));
  assertResults(skinEmail, 2, 'PER_CUSTOMER_LIMIT');
  await expectDb(2, 98, 0, 20);
  console.log('PASS one email flash skin -> 2 orders');
} finally {
  try {
    if (mayReset) {
      await reset();
      await expectDb(0, 100, 0, 0);
      console.log('CLEANUP PASS: orders/items/events/keys=0, stock=100, voucher=0');
    }
  } finally { await db.end(); }
}
console.log('ALL P0 CHECKS PASSED');
