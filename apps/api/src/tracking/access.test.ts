import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Pool} from 'pg';
import {HttpError} from '../http/problem.js';
import {authorizeOrder,consumeTrackingAttempt,issueTrackingToken,normalizeOrderId,normalizeEmail,trackingTokenKey,rateKey,TRACK_TOKEN_SECONDS,type TrackingRedis} from './access.js';
import {generateOrderId} from '../domain/order-number.js';
import {maskEmail,maskUid} from './order-view.js';

const unavailable=(e:unknown)=>e instanceof HttpError&&e.status===503;
const denied=(e:unknown)=>e instanceof HttpError&&e.status===404&&e.code==='ORDER_NOT_FOUND';
test('normalization and PII masking',()=>{
 assert.equal(normalizeOrderId(' ord-123 '),'ORD-123');assert.equal(normalizeEmail(' A@Example.TEST '),'a@example.test');
 assert.equal(maskEmail('alice@example.test'),'a***@example.test');assert.equal(maskUid('ABC123456'),'***3456');
 assert.equal(maskUid('abc'),'***');
});
test('rate keys are scoped and hashed; Redis errors fail closed',async()=>{
 assert.notEqual(rateKey('ip','abc'),rateKey('order','abc'));
 assert.match(rateKey('ip','abc'),/^tracking:rate:ip:[0-9a-f]{64}$/);
 const redis={eval:async()=>{throw Error('down');}} as unknown as TrackingRedis;
 await assert.rejects(consumeTrackingAttempt(redis,'ip','id'),unavailable);
});
test('guest token is random, hashed at rest and expires in 900 seconds',async()=>{
 let args:unknown[]=[];
 const redis={set:async(...a:unknown[])=>{args=a;return 'OK';}} as unknown as TrackingRedis;
 const id=generateOrderId(),token=await issueTrackingToken(redis,id);
 assert.match(token,/^trk_[0-9a-f]{64}$/);
 assert.deepEqual(args,[trackingTokenKey(token),id,'EX',TRACK_TOKEN_SECONDS,'NX']);
 assert.ok(!String(args[0]).includes(token));
});
test('guest token is bound to one order; missing, expiry and wrong order return uniform 404',async()=>{
 const id=generateOrderId(),other=generateOrderId(),token='trk_'+'a'.repeat(64);
 let stored:string|null=id;
 const redis={get:async()=>stored} as unknown as TrackingRedis;
 const db={} as Pool;
 await authorizeOrder(db,redis,id,'Bearer '+token);
 await assert.rejects(authorizeOrder(db,redis,other,'Bearer '+token),denied);
 await assert.rejects(authorizeOrder(db,redis,id,undefined),denied);
 stored=null;
 await assert.rejects(authorizeOrder(db,redis,id,'Bearer '+token),denied);
});
test('tracking Redis outage returns 503, not an authorization bypass',async()=>{
 const redis={get:async()=>{throw Error('down');},set:async()=>{throw Error('down');}} as unknown as TrackingRedis;
 const id=generateOrderId(),db={} as Pool;
 await assert.rejects(authorizeOrder(db,redis,id,'Bearer trk_'+'a'.repeat(64)),unavailable);
 await assert.rejects(issueTrackingToken(redis,id),unavailable);
});
test('only a valid active admin session permits cross-order detail',async()=>{
 const id=generateOrderId(),redis={} as TrackingRedis,header='Bearer '+'a'.repeat(64);
 await authorizeOrder({query:async()=>({rowCount:1})} as unknown as Pool,redis,id,header);
 await assert.rejects(authorizeOrder({query:async()=>({rowCount:0})} as unknown as Pool,redis,id,header),denied);
});
