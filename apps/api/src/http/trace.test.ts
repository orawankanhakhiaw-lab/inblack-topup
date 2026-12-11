import assert from 'node:assert/strict';
import {test} from 'node:test';
import {orderTraceId} from './trace.js';
test('order correlation is stable, opaque, and distinct for different orders',()=>{
 const id='ORD-2587965432159-229',trace=orderTraceId(id);
 assert.match(trace,/^[a-f0-9]{32}$/);
 assert.equal(orderTraceId(id),trace);
 assert.notEqual(orderTraceId('ORD-1234567890123-000'),trace);
 assert.ok(!trace.includes(id));
});
