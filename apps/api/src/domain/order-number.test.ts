import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkOrderId, computeChecksum, generateOrderId, isValidOrderId } from './order-number.js';

test('ตัวอย่างถูกจากโจทย์: ORD-2587965432159-229', () => {
  assert.equal(isValidOrderId('ORD-2587965432159-229'), true);
  assert.equal(computeChecksum('2587965432159'), '229');
});

test('ตัวอย่างผิดจากโจทย์: checksum 458 ต้องถูกปฏิเสธ', () => {
  assert.deepEqual(checkOrderId('ORD-2587965432159-458'), { valid: false, reason: 'BAD_CHECKSUM' });
});

test('checksum เติม 0 ข้างหน้าให้ครบ 3 หลัก', () => {
  // 1000000000916 = 997 x 1003009028 หารลงตัวพอดี -> เศษ 0 -> ต้องได้ "000" (ไม่ใช่ "0")
  assert.equal(997 * 1_003_009_028, 1_000_000_000_916);
  assert.equal(computeChecksum('1000000000916'), '000');
  // เศษ 1 -> "001", เศษ 25 -> "025"
  assert.equal(computeChecksum('1000000000917'), '001');
  assert.equal(computeChecksum('1000000000941'), '025');
});

test('รูปแบบผิด ต้องถูกปฏิเสธว่า BAD_FORMAT', () => {
  const bad = [
    '', 'ORD-2587965432159', 'ORD-258796543215-229', 'ORD-25879654321590-229',
    'ord-2587965432159-229', 'ORD-2587965432159-22', 'ORD-2587965432159-2290',
    ' ORD-2587965432159-229', 'ORD-2587965432159-229 ', 'ORD-25879654321a9-229',
    'XXX-2587965432159-229', "ORD-2587965432159-229'; DROP TABLE orders;--",
  ];
  for (const s of bad) {
    assert.deepEqual(checkOrderId(s), { valid: false, reason: 'BAD_FORMAT' }, JSON.stringify(s));
  }
});

test('เลขที่สร้างใหม่ 5,000 ตัว: ถูกรูปแบบ, checksum ถูก, 13 หลักเต็ม, ไม่ซ้ำ', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 5_000; i++) {
    const id = generateOrderId();
    assert.match(id, /^ORD-[1-9]\d{12}-\d{3}$/);
    assert.equal(isValidOrderId(id), true);
    seen.add(id);
  }
  assert.equal(seen.size, 5_000);
});

test('เลขที่สร้างต่อเนื่องไม่เรียงลำดับ (กันเดาเลขถัดไป)', () => {
  const nums = Array.from({ length: 200 }, () => Number(generateOrderId().slice(4, 17)));
  let ascending = 0;
  for (let i = 1; i < nums.length; i++) if ((nums[i] as number) > (nums[i - 1] as number)) ascending++;
  // ถ้าสุ่มจริง ประมาณครึ่งต่อครึ่ง; ถ้าเรียงลำดับจะได้ ~199
  assert.ok(ascending > 60 && ascending < 140, `ascending=${ascending}`);
});

test('computeChecksum ปฏิเสธข้อมูลที่ไม่ใช่เลข 13 หลัก', () => {
  assert.throws(() => computeChecksum('123'));
  assert.throws(() => computeChecksum('12345678901234'));
  assert.throws(() => computeChecksum('abcdefghijklm'));
});
