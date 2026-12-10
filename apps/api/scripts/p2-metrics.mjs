// Read-only smoke test. No database mutations or destructive cleanup.
// Use a quiet local stack (no concurrent orders/worker changes during comparisons).
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
const base=process.env.P0_TEST_BASE_URL??'http://localhost:8080',dbUrl=process.env.P0_TEST_DATABASE_URL;
if(!dbUrl)throw Error('Set P0_TEST_DATABASE_URL');
for(const u of [base,dbUrl])assert.ok(['localhost','127.0.0.1','[::1]'].includes(new URL(u).hostname),'local stack only');
const db=new pg.Pool({connectionString:dbUrl});
const get=path=>fetch(base+path,{signal:AbortSignal.timeout(15000)});
async function scrape(path,instance){
 const r=await get(path);assert.equal(r.status,200);assert.match(r.headers.get('content-type'),/text\/plain; version=0\.0\.4/);
 if(instance)assert.equal(r.headers.get('x-instance'),instance);
 const text=await r.text(),samples=new Map();
 for(const line of text.trim().split('\n')){
  if(line.startsWith('#'))continue;
  const i=line.lastIndexOf(' '),n=Number(line.slice(i+1));assert.ok(i>0&&Number.isFinite(n)&&n>=0,'invalid sample');
  const key=line.slice(0,i);assert.ok(!samples.has(key),'duplicate sample');samples.set(key,n);
 }
 return {text,samples,instance:r.headers.get('x-instance')};
}
const metric='inblack_http_request_duration_seconds',health=replica=>metric+'_count{replica="'+replica+'",route="/healthz",method="GET",status="200"}';
try{
 const before=await Promise.all([scrape('/metrics/api-1','api-1'),scrape('/metrics/api-2','api-2')]);
 const healthRoute=await Promise.all(Array.from({length:12},()=>get('/healthz')));
 for(const r of healthRoute){assert.equal(r.status,200);await r.text();}
 assert.deepEqual([...new Set(healthRoute.map(r=>r.headers.get('x-instance')))].sort(),['api-1','api-2']);
 const canary='P2_METRICS_CANARY_'+randomUUID(),bad=await get('/api/v1/orders/'+canary+'?email='+canary);assert.equal(bad.status,404);await bad.text();
 const [a,b]=await Promise.all([scrape('/metrics/api-1','api-1'),scrape('/metrics/api-2','api-2')]);
 for(const [idx,s] of [a,b].entries()){
  const instance=s.instance,key=health(instance),count=s.samples.get(key);
  assert.ok(count>(before[idx].samples.get(key)??0),'histogram must increase independently');
  assert.ok(!s.text.includes(canary));assert.ok(!s.text.includes('route="/metrics"'));
  assert.ok(s.text.includes('# TYPE '+metric+' histogram'));
  const prefix=metric+'_bucket{replica="'+instance+'",route="/healthz",method="GET",status="200",le="';
  const bounds=[0.005,0.01,0.025,0.05,0.1,0.2,0.5,1,2,5,10,'+Inf'];let prev=0;
  for(const bound of bounds){const n=s.samples.get(prefix+bound+'"}');assert.ok(n>=prev&&n<=count);prev=n;}
  assert.equal(prev,count);
 }
 console.log('PASS per-replica histogram, cumulative buckets/+Inf, route template and privacy');
 const shared=s=>[...s.samples].filter(([k])=>!k.startsWith(metric));
 assert.deepEqual(shared(a),shared(b),'shared gauges differ; retry with quiet stack');
 const expected=new Map();
 const add=(key,n)=>expected.set(key,Number(n));
 const statuses=['PENDING_PAYMENT','PAID','IN_QUEUE','IN_PROGRESS','COMPLETED','EXPIRED','PAYMENT_FAILED','FAILED','REFUNDED','NEEDS_REVIEW'];
 const orders=(await db.query('SELECT status,count(*) n FROM orders GROUP BY status')).rows;
 for(const status of statuses)add('inblack_orders{status="'+status+'"}',orders.find(r=>r.status===status)?.n??0);
 const jobs=(await db.query('SELECT state,count(*) n FROM fulfillment_jobs GROUP BY state')).rows;
 for(const state of ['READY','DISPATCHING','SUCCEEDED','DEAD'])add('inblack_fulfillment_jobs{state="'+state+'"}',jobs.find(r=>r.state===state)?.n??0);
 for(const [key,sql] of [
  ['inblack_queue_depth{queue="fulfillment"}',"SELECT count(*) n FROM orders WHERE status IN ('PAID','IN_QUEUE','IN_PROGRESS')"],
  ['inblack_queue_depth{queue="refund"}',"SELECT count(*) n FROM payment_refund_jobs WHERE state='PENDING'"],
  ['inblack_retry_attempts{queue="fulfillment"}',"SELECT coalesce(sum(greatest(attempts-1,0)),0) n FROM fulfillment_jobs"],
  ['inblack_retry_attempts{queue="refund"}',"SELECT coalesce(sum(greatest(attempts-1,0)),0) n FROM payment_refund_jobs"],
  ['inblack_dead_letters',"SELECT count(*) n FROM fulfillment_dead_letters"]
 ])add(key,(await db.query(sql)).rows[0].n);
 assert.equal(shared(a).length,expected.size);
 for(const [key,n] of expected)assert.equal(a.samples.get(key),n,key);
 console.log('PASS all status/queue/retry/DLQ gauges match PostgreSQL and are identical across replicas');
 const balanced=await scrape('/metrics');assert.ok(['api-1','api-2'].includes(balanced.instance));assert.deepEqual(shared(balanced),shared(a));
 console.log('PASS balanced /metrics and deterministic replica scrape paths');
 console.log('ALL METRICS CHECKS PASSED');
}finally{await db.end();}
