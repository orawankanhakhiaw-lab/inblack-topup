// Only an empty disposable development database. Test cleanup truncates order-related tables.
import assert from 'node:assert/strict';
import {randomUUID,createHmac,createHash} from 'node:crypto';
import pg from 'pg';
const base=process.env.P0_TEST_BASE_URL??'http://localhost:8080',dbUrl=process.env.P0_TEST_DATABASE_URL;
const mode=process.env.P1_SSE_MODE??'normal',secret=process.env.PAYMENT_WEBHOOK_SECRET??'whsec_test_inblackm_2026';
if(process.env.P1_TEST_CONFIRM!=='DISPOSABLE_DATABASE'||!dbUrl)throw Error('Set P1_TEST_CONFIRM and P0_TEST_DATABASE_URL');
for(const u of [base,dbUrl])assert.ok(['localhost','127.0.0.1','[::1]'].includes(new URL(u).hostname),'local disposable stack only');
assert.ok(['normal','redis-down'].includes(mode));
const db=new pg.Pool({connectionString:dbUrl}),streams=new Set();
async function json(path,options={}){
 const r=await fetch(base+path,{...options,signal:AbortSignal.timeout(10000)});
 return {status:r.status,body:await r.json(),headers:r.headers};
}
const post=(path,body,headers={})=>json(path,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)});
async function create(){
 const email=randomUUID()+'@example.test';
 const res=await post('/api/v1/orders',{items:[{sku:'DIAMOND-1000',quantity:1}],email,game_uid:'SSE-12345',payment_method:'PROMPTPAY'},{'Idempotency-Key':randomUUID()});
 assert.equal(res.status,201,JSON.stringify(res.body));return {...res.body,email};
}
const event=(o,type)=>({event_id:'evt_'+randomUUID(),order_id:o.order_id,type,amount_satang:o.total_satang,currency:'THB',occurred_at:new Date().toISOString()});
async function hook(e){
 const raw=JSON.stringify(e),t=Math.floor(Date.now()/1000),sig=createHmac('sha256',secret).update(t+'.'+raw).digest('hex');
 return post('/api/v1/webhooks/payment',e,{'X-IBH-Signature':`t=${t},v1=${sig}`});
}
async function aimAtOther(instance){
 // No background traffic should use Nginx during this test. A readiness probe on
 // the stream replica leaves the other replica next in round-robin.
 for(let j=0;j<8;j++){
  const r=await json('/healthz');
  if(r.body.instance===instance)return;
 }
 assert.fail('could not target opposite API replica');
}
async function stream(id,token,cursor){
 const ctrl=new AbortController();
 const timer=setTimeout(()=>ctrl.abort(),10000);
 let r;
 try{r=await fetch(base+'/api/v1/orders/'+id+'/events',{headers:{Authorization:'Bearer '+token,...(cursor===undefined?{}:{'Last-Event-ID':String(cursor)})},signal:ctrl.signal});}
 finally{clearTimeout(timer);}
 if(r.status!==200){const body=await r.text();ctrl.abort();assert.fail('SSE '+r.status+' '+body);}
 assert.match(r.headers.get('content-type'),/^text\/event-stream/);assert.ok(r.headers.get('cache-control').includes('no-store'));
 const instance=r.headers.get('x-instance');assert.ok(['api-1','api-2'].includes(instance),'missing X-Instance');
 const reader=r.body.getReader(),decoder=new TextDecoder();
 let buffer='';
 const s={instance,async next(ms=10000){
  const until=Date.now()+ms;
  for(;;){
   const end=buffer.indexOf('\n\n');
   if(end>=0){
    const block=buffer.slice(0,end);buffer=buffer.slice(end+2);
    const idLine=block.split('\n').find(x=>x.startsWith('id: ')),data=block.split('\n').find(x=>x.startsWith('data: '));
    if(!idLine||!data)continue;
    const e=JSON.parse(data.slice(6));assert.equal(e.seq,Number(idLine.slice(4)));return e;
   }
   let timer;const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>{reject(Error('SSE timeout'));ctrl.abort();},Math.max(1,until-Date.now()));});
   try{const chunk=await Promise.race([reader.read(),timeout]);if(chunk.done)throw Error('SSE closed');buffer+=decoder.decode(chunk.value,{stream:true});}
   finally{clearTimeout(timer);}
  }
 },async close(){ctrl.abort();await reader.cancel().catch(()=>{});streams.delete(s);}};
 streams.add(s);return s;
}
async function counts(){return (await db.query(`SELECT (SELECT count(*)::int FROM orders) orders,(SELECT count(*)::int FROM idempotency_keys) keys,
 (SELECT count(*)::int FROM mock_game.attempts) game,(SELECT count(*)::int FROM mock_pay.ledger) ledger,
 (SELECT stock FROM products WHERE sku='FLASH-SKIN-01') stock,(SELECT used_count FROM vouchers WHERE code='SAVE10') voucher`)).rows[0];}
const empty={orders:0,keys:0,game:0,ledger:0,stock:100,voucher:0};
let clean=false,adminToken;
try{
 assert.deepEqual(await counts(),empty);
 const a=await create(),b=await create();
 let token;
 if(mode==='normal'){
  const lookup=await post('/api/v1/orders/track',{order_id:a.order_id,email:a.email});assert.equal(lookup.status,200,JSON.stringify(lookup.body));token=lookup.body.tracking_token;
  const denied=await json('/api/v1/orders/'+b.order_id+'/events',{headers:{Authorization:'Bearer '+token}});assert.equal(denied.status,404);
  assert.equal((await json('/api/v1/orders/'+a.order_id+'/events')).status,404);
  for(const cursor of ['bad','2'])assert.equal((await json('/api/v1/orders/'+a.order_id+'/events',{headers:{Authorization:'Bearer '+token,'Last-Event-ID':cursor}})).status,400);
  console.log('PASS SSE IDOR, missing credential, invalid/future cursor');
 }else{
  const r=await post('/api/v1/admin/login',{email:'viewer@example.com',password:'Viewer#2026-test'});assert.equal(r.status,200);token=adminToken=r.body.access_token;
  assert.equal((await post('/api/v1/orders/track',{order_id:a.order_id,email:a.email})).status,503);
  console.log('PASS Redis unavailable => guest tracking fails closed');
 }
 const first=await stream(a.order_id,token);
 const initial=await first.next();assert.equal(initial.seq,1);assert.equal(initial.status,'PENDING_PAYMENT');
 assert.deepEqual(Object.keys(initial).sort(),['badge','created_at','seq','status']);
 await aimAtOther(first.instance);
 const e=event(a,mode==='normal'?'payment.succeeded':'payment.failed');
 const start=performance.now(),webhook=await hook(e);assert.equal(webhook.status,200,JSON.stringify(webhook.body));
 const writer=webhook.headers.get('x-instance');assert.ok(writer&&writer!==first.instance,'webhook must reach other replica');
 const second=await first.next(2000);const ms=Math.round(performance.now()-start);
 assert.equal(second.seq,2);assert.equal(second.status,mode==='normal'?'PAID':'PAYMENT_FAILED');assert.ok(ms<=2000,'SSE exceeded 2 seconds: '+ms);
 console.log('PASS cross-replica '+writer+' -> '+first.instance+' delivered seq=2 in '+ms+'ms'+(mode==='redis-down'?' (DB fallback)':''));
 await first.close();
 // Wait for worker to commit missed events before reconnect in normal mode.
 const expected=mode==='normal'?['PENDING_PAYMENT','PAID','IN_QUEUE','IN_PROGRESS','COMPLETED']:['PENDING_PAYMENT','PAYMENT_FAILED'];
 const until=Date.now()+60000;
 while(Date.now()<until){
  const r=await db.query('SELECT status FROM orders WHERE id=$1',[a.order_id]);if(r.rows[0]?.status===expected.at(-1))break;
  await new Promise(r=>setTimeout(r,200));
 }
 const resumed=await stream(a.order_id,token,mode==='normal'?2:1);
 const from=mode==='normal'?3:2;
 for(let seq=from;seq<=expected.length;seq++){const row=await resumed.next();assert.equal(row.seq,seq);assert.equal(row.status,expected[seq-1]);}
 const dup=await hook(e);assert.equal(dup.status,200);assert.equal(dup.body.duplicate,true);
 await assert.rejects(resumed.next(800),/SSE timeout/);await resumed.close();
 const rows=(await db.query('SELECT seq,to_status AS status FROM order_events WHERE order_id=$1 ORDER BY seq',[a.order_id])).rows;
 assert.deepEqual(rows,expected.map((status,i)=>({seq:i+1,status})));
 console.log('PASS Last-Event-ID replay, ordered contiguous sequence, duplicate webhook creates no event');
 clean=true;
}finally{
 try{
  for(const s of [...streams])await s.close();
  if(adminToken)await db.query('DELETE FROM admin_sessions WHERE token_hash=$1',[createHash('sha256').update(adminToken).digest('hex')]);
  if(clean){await db.query("TRUNCATE mock_game.attempts,mock_pay.deliveries,mock_pay.ledger,fulfillment_dead_letters,fulfillment_jobs,payment_events,payment_refund_jobs,orders,order_items,order_events,idempotency_keys RESTART IDENTITY CASCADE");assert.deepEqual(await counts(),empty);console.log('CLEANUP PASS');}
  else console.error('Inspect possible test data before retrying; no destructive cleanup on failure.');
 }finally{await db.end();}
}
console.log('ALL SSE CHECKS PASSED ('+mode+')');
