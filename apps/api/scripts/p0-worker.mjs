// Only run against disposable local services. Mutates and resets test database.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
const dbUrl=process.env.P0_TEST_DATABASE_URL,base=process.env.P0_TEST_BASE_URL??'http://localhost:8080',pay=process.env.P0_TEST_MOCK_URL??'http://localhost:8081',game=process.env.P0_TEST_GAME_URL??'http://localhost:8082',mode=process.env.P0_TEST_WORKER_MODE??'success';
if(process.env.P0_TEST_CONFIRM!=='DISPOSABLE_DATABASE'||!dbUrl)throw Error('Set P0_TEST_CONFIRM and P0_TEST_DATABASE_URL');
for(const u of [dbUrl,base,pay,game])if(!['localhost','127.0.0.1','[::1]'].includes(new URL(u).hostname))throw Error('local disposable services only');
if(!['success','success-timeout','fail','timeout'].includes(mode))throw Error('invalid mode');
const db=new pg.Pool({connectionString:dbUrl});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function json(url,options={}){const r=await fetch(url,{...options,signal:AbortSignal.timeout(10000)});return {status:r.status,body:await r.json()};}
async function counts(){return (await db.query(`SELECT (SELECT count(*)::int FROM orders) orders,(SELECT count(*)::int FROM mock_game.attempts) game,
 (SELECT count(*)::int FROM mock_pay.ledger) pay,(SELECT count(*)::int FROM idempotency_keys) keys,
 (SELECT stock FROM products WHERE sku='FLASH-SKIN-01') stock,(SELECT used_count FROM vouchers WHERE code='SAVE10') voucher`)).rows[0];}
async function reset(){await db.query("BEGIN; TRUNCATE mock_game.attempts,mock_pay.deliveries,mock_pay.ledger,fulfillment_dead_letters,fulfillment_jobs,payment_events,payment_refund_jobs,orders,order_items,order_events,idempotency_keys RESTART IDENTITY CASCADE; UPDATE products SET stock=100 WHERE sku='FLASH-SKIN-01'; UPDATE vouchers SET used_count=0; COMMIT;");}
let clean=false,terminal=false;
try{
 assert.deepEqual(await counts(),{orders:0,game:0,pay:0,keys:0,stock:100,voucher:0});clean=true;
 const r=await json(base+'/api/v1/orders',{method:'POST',headers:{'content-type':'application/json','Idempotency-Key':randomUUID()},body:JSON.stringify({
 items:[{sku:'DIAMOND-1000',quantity:1},{sku:'FLASH-SKIN-01',quantity:1}],email:randomUUID()+'@example.test',game_uid:'UID-123',payment_method:'PROMPTPAY',voucher_code:'SAVE10'})});
 assert.equal(r.status,201,JSON.stringify(r));const o=r.body,id=o.order_id;
 const checkout=await json(pay+'/checkout',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({order_id:id,amount_satang:String(o.total_satang),mode:'duplicate'})});
 assert.equal(checkout.status,202);
 const success=['success','success-timeout'].includes(mode),want=success?'COMPLETED':'REFUNDED';
 let current;const deadline=Date.now()+120000;
 do{current=(await db.query('SELECT status,paid_satang,refunded_satang FROM orders WHERE id=$1',[id])).rows[0];
   if(current.status===want)break;
   if(current.status==='NEEDS_REVIEW')assert.fail('unexpected NEEDS_REVIEW');
   await sleep(200);
 }while(Date.now()<deadline);
 assert.equal(current.status,want,JSON.stringify(current));terminal=true;
 const jobs=(await db.query('SELECT reference,state,attempts FROM fulfillment_jobs WHERE order_id=$1 ORDER BY reference',[id])).rows;
 const stats=(await json(game+'/stats')).body;
 const events=(await db.query('SELECT to_status FROM order_events WHERE order_id=$1 ORDER BY seq',[id])).rows.map(x=>x.to_status);
 assert.deepEqual(events,success?['PENDING_PAYMENT','PAID','IN_QUEUE','IN_PROGRESS','COMPLETED']:['PENDING_PAYMENT','PAID','IN_QUEUE','IN_PROGRESS','FAILED','REFUNDED']);
 if(success){
  assert.equal(jobs.length,2);for(const j of jobs){assert.equal(j.state,'SUCCEEDED');assert.equal(j.attempts,1);assert.equal(stats[j.reference],1);}
  assert.equal((await counts()).stock,99);assert.equal((await counts()).voucher,1);
  console.log('PASS '+mode+' => COMPLETED, 2 lines, exactly 1 success per reference, no duplicate POST');
 }else{
  assert.equal(jobs.length,2);assert.ok(jobs.every(j=>j.state==='DEAD'));assert.equal(jobs[0].attempts,5);assert.equal(jobs[1].attempts,0);
  assert.equal(stats[jobs[0].reference],0);assert.equal(stats[jobs[1].reference],undefined);
  assert.equal((await db.query('SELECT count(*)::int n FROM fulfillment_dead_letters WHERE order_id=$1',[id])).rows[0].n,1);
  assert.equal(current.refunded_satang,current.paid_satang);
  assert.equal((await counts()).stock,100);assert.equal((await counts()).voucher,0);
  console.log('PASS '+mode+' => 5 attempts, DLQ, no successful topup, signed refund, restored stock/voucher');
 }
 // Wait for the five payment callback deliveries to finish before cleanup.
 const until=Date.now()+15000;let complete=false;
 do{const n=(await db.query("SELECT count(*)::int AS n FROM mock_pay.deliveries WHERE state='PENDING'")).rows[0].n;if(n===0){complete=true;break;}await sleep(250);}while(Date.now()<until);
 assert.ok(complete,'mock-pay deliveries still pending');
 assert.equal((await db.query("SELECT count(*)::int AS n FROM payment_events WHERE order_id=$1 AND type='payment.succeeded'",[id])).rows[0].n,1);
 console.log('PASS duplicate payment delivery did not duplicate fulfillment');
}finally{
 try{if(clean&&terminal){await reset();assert.deepEqual(await counts(),{orders:0,game:0,pay:0,keys:0,stock:100,voucher:0});console.log('CLEANUP PASS');}
 else if(clean)console.error('Test left active/unknown order: stop worker and inspect; no automatic destructive cleanup.');}finally{await db.end();}
}
console.log('ALL WORKER CHECKS PASSED');
