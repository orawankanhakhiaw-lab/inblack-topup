import { test } from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {verifyPaymentSignature} from './signature.js';
const secret='unit-test-secret',t=1700000000;
const raw=Buffer.from('{ "amount_satang": 9900 }');
function header(ts:number,body=raw){return 't='+ts+',v1='+createHmac('sha256',secret).update(ts+'.').update(body).digest('hex');}
test('signature uses original byte sequence including spaces',()=>{
 verifyPaymentSignature(raw,header(t),secret,t);
 assert.throws(()=>verifyPaymentSignature(Buffer.from('{"amount_satang":9900}'),header(t),secret,t),{code:'INVALID_SIGNATURE'});
});
test('signature accepts 300 seconds and rejects older or future timestamps',()=>{
 verifyPaymentSignature(raw,header(t-300),secret,t);
 verifyPaymentSignature(raw,header(t+300),secret,t);
 for(const n of [t-301,t+301])assert.throws(()=>verifyPaymentSignature(raw,header(n),secret,t),{code:'INVALID_SIGNATURE'});
});
test('signature rejects missing/invalid/incorrect hex and wrong secret',()=>{
 for(const h of [null,'', 't=1,v1=ab','t='+t+',v1='+'00'.repeat(32),[header(t)]])
  assert.throws(()=>verifyPaymentSignature(raw,h,secret,t),{code:'INVALID_SIGNATURE'});
 assert.throws(()=>verifyPaymentSignature(raw,header(t),'wrong',t),{code:'INVALID_SIGNATURE'});
});
