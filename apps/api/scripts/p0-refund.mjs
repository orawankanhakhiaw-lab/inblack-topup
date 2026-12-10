// Disposable local test only; do not run against any real orders.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
const dbUrl=process.env.P0_TEST_DATABASE_URL,base=process.env.P0_TEST_BASE_URL??'http://localhost:8080',pay=process.env.P0_TEST_MOCK_URL??'http://localhost:8081';
if(process.env.P0_TEST_CONFIRM!=='DISPOSABLE_DATABASE'||!dbUrl)throw Error('Set P0_TEST_CONFIRM and P0_TEST_DATABASE_URL');
for(const u of [dbUrl,base,pay])if(!['localhost','127.0.0.1','[::1]'].includes(new URL(u).hostname))throw Error('local disposable services only');
const db=new pg.Pool({connectionString:dbUrl});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function post(url,body,headers={}){const r=await fetch(url,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body),signal:AbortSignal.timeout(20000)});const raw=await r.text();return {status:r.status,raw,body:JSON.parse(raw)};}
async function login(role,password){const r=await post(base+'/api/v1/admin/login',{email:role+'@example.com',password});assert.equal(r.status,200,JSON.stringify(r));return r.body.access_token;}
async function poll(fn){const deadline=Date.now()+60000;do{const v=await fn();if(v)return;await sleep(200);}while(Date.now()<deadline);assert.fail('timed out waiting for confirmation');}
async function baseline(){return (await db.query(`SELECT (SELECT count(*)::int FROM orders) orders,(SELECT count(*)::int FROM mock_pay.ledger) ledger,
 (SELECT count(*)::int FROM mock_game.attempts) game,(SELECT count(*)::int FROM idempotency_keys) keys,
 (SELECT count(*)::int FROM admin_audit_logs) audit,(SELECT stock FROM products WHERE sku='FLASH-SKIN-01') stock,
 (SELECT used_count FROM vouchers WHERE code='SAVE10') voucher`)).rows[0];}
const empty={orders:0,ledger:0,game:0,keys:0,audit:0,stock:100,voucher:0};
let safe=false;const tokens=[];
try{
 assert.deepEqual(await baseline(),empty);
 const [viewer,support,finance,superadmin]=await Promise.all([login('viewer','Viewer#2026-test'),login('support','Support#2026-test'),login('finance','Finance#2026-test'),login('superadmin','Super#2026-test')]);tokens.push(viewer,support,finance,superadmin);
 assert.equal((await post(base+'/api/v1/admin/login',{email:'finance@example.com',password:'incorrect'})).status,401);
 const created=await post(base+'/api/v1/orders',{items:[{sku:'DIAMOND-1000',quantity:1},{sku:'FLASH-SKIN-01',quantity:1}],email:randomUUID()+'@example.test',game_uid:'UID-123',payment_method:'PROMPTPAY',voucher_code:'SAVE10'},{'Idempotency-Key':randomUUID()});
 assert.equal(created.status,201,created.raw);
 const {order_id:id,total_satang:paid}=created.body;
 const checkout=await fetch(pay+'/checkout',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({order_id:id,amount_satang:String(paid),mode:'success'})});
 assert.equal(checkout.status,202);
 const current=async()=>(await db.query('SELECT status,paid_satang,refunded_satang FROM orders WHERE id=$1',[id])).rows[0];
 await poll(async()=> (await current()).status==='COMPLETED');
 const refund=(amount,token=finance,key=randomUUID(),reason='test refund')=>post(base+'/api/v1/admin/orders/'+id+'/refund',{amount_satang:amount,reason},{...(token?{authorization:'Bearer '+token}:{}),...(key?{'Idempotency-Key':key}:{})});
 assert.equal((await refund(100,null)).status,401);
 assert.equal((await refund(100,viewer)).status,403);
 assert.equal((await refund(100,support)).status,403);
 assert.equal((await refund(100,finance,null)).status,400);
 assert.equal((await refund(0)).status,400);
 assert.equal((await refund(1.5)).status,400);
 assert.equal((await refund(100,finance,randomUUID(),'  ')).status,422);
 assert.equal((await refund(paid+1)).body.code,'REFUND_EXCEEDS_PAID');
 assert.equal((await db.query('SELECT count(*)::int n FROM payment_refund_jobs')).rows[0].n,0);
 console.log('PASS auth, RBAC, required key, reason, positive integer and over-refund checks');
 const firstAmount=Math.floor(paid/4),key=randomUUID();
 const same=await Promise.all(Array.from({length:20},()=>refund(firstAmount,finance,key)));
 assert.ok(same.every(x=>x.status===202&&x.raw===same[0].raw),JSON.stringify(same));
 assert.equal((await refund(firstAmount+1,finance,key)).status,422);
 await poll(async()=> (await current()).refunded_satang===firstAmount);
 assert.equal((await current()).status,'COMPLETED');
 console.log('PASS 20 same-key requests => 1 refund and identical response; partial preserves status');
 // Issue independent concurrent requests; one fits, the others must fail even before provider confirms.
 const amount=Math.floor(paid/2);
 const race=await Promise.all(Array.from({length:20},()=>refund(amount)));
 assert.equal(race.filter(x=>x.status===202).length,1,JSON.stringify(race));
 assert.equal(race.filter(x=>x.status===409&&x.body.code==='REFUND_EXCEEDS_PAID').length,19);
 await poll(async()=> (await current()).refunded_satang===firstAmount+amount);
 assert.equal((await current()).status,'COMPLETED');
 console.log('PASS 20 different keys => 1 accepted, 19 rejected; pending balance is reserved atomically');
 const remaining=paid-firstAmount-amount;
 const last=await refund(remaining,superadmin);
 assert.equal(last.status,202,last.raw);
 await poll(async()=> (await current()).status==='REFUNDED');
 assert.deepEqual(await current(),{status:'REFUNDED',paid_satang:paid,refunded_satang:paid});
 assert.equal((await refund(1)).status,409);
 const jobs=(await db.query('SELECT reference,amount_satang,state FROM payment_refund_jobs WHERE order_id=$1',[id])).rows;
 assert.equal(jobs.length,3);assert.ok(jobs.every(j=>j.state==='CONFIRMED'));
 const ledger=(await db.query("SELECT reference,amount_satang,event_id FROM mock_pay.ledger WHERE order_id=$1 AND type='payment.refunded'",[id])).rows;
 assert.equal(ledger.length,3);assert.equal(ledger.reduce((sum,x)=>sum+x.amount_satang,0),paid);
 // Replay a real signed callback by asking provider delivery queue to re-send exact original event.
 await db.query('INSERT INTO mock_pay.deliveries(event_id) VALUES($1)',[ledger[0].event_id]);
 await poll(async()=> (await db.query("SELECT count(*)::int n FROM mock_pay.deliveries WHERE state='PENDING'")).rows[0].n===0);
 assert.equal((await current()).refunded_satang,paid);
 assert.equal((await db.query("SELECT count(*)::int n FROM payment_events WHERE type='payment.refunded'")).rows[0].n,3);
 assert.equal((await db.query("SELECT count(*)::int n FROM order_events WHERE to_status='REFUNDED'")).rows[0].n,1);
 const b=await baseline();assert.equal(b.audit,3);assert.equal(b.stock,99);assert.equal(b.voucher,1);
 console.log('PASS full cumulative refund, signed replay, 3 provider refunds/audits, no restock of delivered items');
 safe=true;
}finally{
 try{
  if(safe){
   await db.query("BEGIN; TRUNCATE admin_audit_logs,mock_game.attempts,mock_pay.deliveries,mock_pay.ledger,fulfillment_dead_letters,fulfillment_jobs,payment_events,payment_refund_jobs,orders,order_items,order_events,idempotency_keys RESTART IDENTITY CASCADE; UPDATE products SET stock=100 WHERE sku='FLASH-SKIN-01'; UPDATE vouchers SET used_count=0; COMMIT;");
   assert.deepEqual(await baseline(),empty);console.log('CLEANUP PASS');
  }else console.error('If test created an order, inspect it before cleanup; no automatic destructive cleanup after failure.');
  if(tokens.length)await db.query("DELETE FROM admin_sessions WHERE token_hash IN (SELECT encode(digest(t,'sha256'),'hex') FROM unnest($1::text[]) t)",[tokens]);
 }finally{await db.end();}
}
console.log('ALL REFUND CHECKS PASSED');
