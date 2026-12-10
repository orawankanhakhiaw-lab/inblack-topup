import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import type {Pool} from 'pg';
import {BUCKETS,RequestHistogram,registerMetrics,renderSnapshot,type Snapshot} from './metrics.js';
import {registerErrorHandling} from '../http/problem.js';
const snapshot:Snapshot={orders:{PAID:2,COMPLETED:3},jobs:{READY:2,DEAD:1},fulfillment_queue:2,refund_queue:1,fulfillment_retries:4,refund_retries:2,dead_letters:1};
test('histogram uses cumulative buckets, seconds, sum, count, and +Inf',()=>{
 const h=new RequestHistogram('api-1');
 h.observe('/healthz','GET',200,0.005);h.observe('/healthz','GET',200,0.2);h.observe('/healthz','GET',200,12);
 const t=h.render();
 for(const b of BUCKETS)assert.match(t,new RegExp('le="'+String(b).replace('.','\\.')+'"\\} '+(b<0.2?1:2)+'\\n'));
 assert.ok(t.includes('le="+Inf"} 3\n'));
 assert.ok(t.includes('status="200"} 3\n'));
 assert.ok(t.includes('status="200"} 12.205\n'));
});
test('shared snapshot emits all states, queue types, retained retries and DLQ',()=>{
 const t=renderSnapshot(snapshot);
 assert.match(t,/inblack_orders\{status="PAID"\} 2/);assert.match(t,/inblack_orders\{status="REFUNDED"\} 0/);
 assert.match(t,/inblack_queue_depth\{queue="fulfillment"\} 2/);
 assert.match(t,/inblack_queue_depth\{queue="refund"\} 1/);
 assert.match(t,/inblack_fulfillment_jobs\{state="DEAD"\} 1/);
 assert.match(t,/inblack_retry_attempts\{queue="fulfillment"\} 4/);
 assert.match(t,/inblack_dead_letters 1/);assert.ok(!t.includes('replica='));
 assert.throws(()=>renderSnapshot({...snapshot,dead_letters:-1}));
});
test('Fastify uses route template, excludes scrape/SSE, collapses unknown URL; no private labels',async()=>{
 const app=Fastify();registerErrorHandling(app);
 const db={query:async()=>({rows:[snapshot]})} as unknown as Pick<Pool,'query'>;
 registerMetrics(app,db,'api-2');
 app.get('/api/v1/orders/:id',async()=>({ok:true}));app.get('/api/v1/orders/:id/events',async()=>({ok:true}));
 try{
  await app.inject('/api/v1/orders/SECRET-ID?email=SECRET-MAIL');
  await app.inject('/api/v1/orders/SECRET-ID/events');
  await app.inject('/secret-path');
  const r=await app.inject('/metrics');assert.equal(r.statusCode,200);assert.match(r.headers['content-type']!,/text\/plain; version=0\.0\.4/);
  assert.ok(r.body.includes('route="/api/v1/orders/:id"'));assert.ok(r.body.includes('route="unmatched"'));assert.ok(r.body.includes('replica="api-2"'));
  assert.doesNotMatch(r.body,/SECRET|secret-path|route="\/metrics"|route="\/api\/v1\/orders\/:id\/events"/);
  const second=await app.inject('/metrics');assert.equal(second.body,r.body);
 }finally{await app.close();}
});
test('DB unavailable returns 503 Problem, not deceptive zero gauges',async()=>{
 const app=Fastify();registerErrorHandling(app);
 registerMetrics(app,{query:async()=>{throw Error('private secret');}} as unknown as Pick<Pool,'query'>,'api-1');
 try{
  const r=await app.inject('/metrics');assert.equal(r.statusCode,503);
  assert.equal(r.json().code,'METRICS_UNAVAILABLE');assert.doesNotMatch(r.body,/private secret|inblack_orders/);
 }finally{await app.close();}
});
