import {test} from 'node:test';
import assert from 'node:assert/strict';
import {availableRefund} from './refund.js';
test('refund availability deducts confirmed and pending amounts',()=>{
 assert.equal(availableRefund(40000,10000,15000),15000);
 assert.equal(availableRefund(40000,0,40000),0);
 assert.equal(availableRefund(40000,20000,20001),0);
});
