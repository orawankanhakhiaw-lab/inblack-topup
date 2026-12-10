// Local disposable database only. Test creates two pending orders; cleanup truncates test data.
// Requires an empty baseline and an explicit separate P1 confirmation.
import assert from 'node:assert/strict';
import {randomUUID,randomInt,createHash} from 'node:crypto';
import pg from 'pg';
const base=process.env.P0_TEST_BASE_URL??'http://localhost:8080';
const dbUrl=process.env.P0_TEST_DATABASE_URL;
if(process.env.P1_TEST_CONFIRM!=='DISPOSABLE_DATABASE'||!dbUrl)throw Error('Set P1_TEST_CONFIRM=DISPOSABLE_DATABASE and P0_TEST_DATABASE_URL');
for(const u of [base,dbUrl])assert.ok(['localhost','127.0.0.1','[::1]'].includes(new URL(u).hostname),'local disposable stack only');
const db=new pg.Pool({connectionString:dbUrl});
const id=()=>{const n=randomInt(1e12,1e13);return 'ORD-'+n+'-'+String(n%997).padStart(3,'0');};
const suffix=randomUUID(),emailA='alice-'+suffix+'@example.test',emailB='bob-'+suffix+'@example.test',uid='TRACK-123456';
const hash=value=>createHash('sha256').update(value).digest('hex');
async function req(path,opts={}){
 const start=performance.now();
 const r=await fetch(base+path,{...opts,signal:AbortSignal.timeout(20000)});
 const body=await r.json();return {status:r.status,body,headers:r.headers,elapsed:performance.now()-start};
}
const post=(path,body,headers={})=>req(path,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)});
const track=(order_id,email,headers={})=>post('/api/v1/orders/track',{order_id,email},headers);
const read=(id,token)=>req('/api/v1/orders/'+id,token?{headers:{authorization:'Bearer '+token}}:{});
const core=r=>{const {request_id,...rest}=r.body;assert.ok(request_id);return rest;};
async function baseline(){return (await db.query(`SELECT (SELECT count(*)::int FROM orders) orders,(SELECT count(*)::int FROM idempotency_keys) keys,
 (SELECT stock FROM products WHERE sku='FLASH-SKIN-01') stock,(SELECT used_count FROM vouchers WHERE code='SAVE10') voucher`)).rows[0];}
const empty={orders:0,keys:0,stock:100,voucher:0};
let clean=false;let adminToken;
try{
 assert.deepEqual(await baseline(),empty);
 const create=async email=>{const r=await post('/api/v1/orders',{items:[{sku:'DIAMOND-1000',quantity:1}],email,game_uid:uid,payment_method:'PROMPTPAY'},{'Idempotency-Key':randomUUID()});assert.equal(r.status,201,JSON.stringify(r.body));return r.body.order_id;};
 const a=await create(emailA),b=await create(emailB);
 const own=await track(a.toLowerCase(),emailA.toUpperCase());assert.equal(own.status,200,JSON.stringify(own.body));assert.equal(own.body.order_id,a);
 assert.equal(own.headers.get('cache-control'),'no-store');
 assert.match(own.body.tracking_token,/^trk_[0-9a-f]{64}$/);assert.equal(own.body.expires_in,900);
 assert.equal(own.body.email,'a***@example.test');assert.equal(own.body.game_uid,'***3456');
 assert.equal(own.body.items.length,1);assert.equal(own.body.events[0].seq,1);
 assert.ok(!JSON.stringify(own.body).includes(emailA));assert.ok(!JSON.stringify(own.body).includes(uid));
 assert.ok(!('actor_id' in own.body.events[0]));assert.ok(!('metadata' in own.body.events[0]));
 const wrong=await track(a,emailB),missing=await track(id(),emailB);
 assert.equal(wrong.status,404);assert.equal(missing.status,404);assert.deepEqual(core(wrong),core(missing));
 assert.ok(wrong.elapsed>=180&&missing.elapsed>=180,'lookup padding absent');
 console.log('PASS guest lookup, normalized email/id, masked PII, uniform 404 and timing floor');
 const other=await track(b,emailB);assert.equal(other.status,200);
 const token=own.body.tracking_token;
 const detail=await read(a,token);assert.equal(detail.status,200);assert.equal(detail.body.order_id,a);
 assert.equal(detail.headers.get('cache-control'),'no-store');assert.ok(!('tracking_token' in detail.body));
 for(const r of [await read(b,token),await read(a,other.body.tracking_token),await read(a),await read(a,'trk_'+'0'.repeat(64)),await read(id(),token)]){
  assert.equal(r.status,404);assert.deepEqual(core(r),core(wrong));
 }
 const login=await post('/api/v1/admin/login',{email:'viewer@example.com',password:'Viewer#2026-test'});assert.equal(login.status,200);adminToken=login.body.access_token;
 const admin=await read(b,adminToken);assert.equal(admin.status,200);assert.equal(admin.body.email,'b***@example.test');
 assert.deepEqual(core(await read(id(),adminToken)),core(wrong));
 console.log('PASS guest A/B IDOR blocked, missing/invalid token 404, viewer authorized but PII masked');
 const retry=r=>{assert.equal(r.status,429);assert.equal(r.body.code,'RATE_LIMITED');const n=Number(r.headers.get('retry-after'));assert.ok(Number.isInteger(n)&&n>=1&&n<=60);};
 // A already had two attempts; four concurrent requests must allow exactly three.
 const orderBurst=await Promise.all(Array.from({length:4},(_,i)=>track(a,emailA,{'X-Forwarded-For':'198.51.100.'+(i+1)})));
 assert.equal(orderBurst.filter(r=>r.status===200).length,3,JSON.stringify(orderBurst.map(r=>r.status)));
 const blocked=orderBurst.filter(r=>r.status===429);assert.equal(blocked.length,1);blocked.forEach(retry);
 console.log('PASS 5 attempts per order per minute, shared across replicas');
 // 8 IP attempts consumed, including the order-rate-limit rejection. Different order IDs
 // and spoofed XFF must not evade the separate IP quota.
 const ipBurst=await Promise.all(Array.from({length:4},(_,i)=>track(id(),emailA,{'X-Forwarded-For':'203.0.113.'+(i+1)})));
 assert.equal(ipBurst.filter(r=>r.status===404).length,2,JSON.stringify(ipBurst.map(r=>r.status)));
 const ipBlocked=ipBurst.filter(r=>r.status===429);assert.equal(ipBlocked.length,2);ipBlocked.forEach(retry);
 console.log('PASS 10 attempts per IP per minute, spoofed XFF cannot evade limit, Retry-After present');
 assert.equal((await baseline()).orders,2);
 clean=true;
}finally{
 try{
  if(adminToken)await db.query('DELETE FROM admin_sessions WHERE token_hash=$1',[hash(adminToken)]);
  if(clean){
   await db.query('TRUNCATE orders,order_items,order_events,idempotency_keys RESTART IDENTITY CASCADE');
   assert.deepEqual(await baseline(),empty);
   console.log('CLEANUP PASS; tracking tokens and rate keys expire automatically');
  }else console.error('Test may have created orders; inspect before cleanup. Rate limits expire within 60 seconds.');
 }finally{await db.end();}
}
console.log('ALL TRACKING CHECKS PASSED');
