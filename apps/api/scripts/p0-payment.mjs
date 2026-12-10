// Only a disposable development stack. No production or shared DB.
import assert from 'node:assert/strict';
import {randomUUID,createHmac} from 'node:crypto';
import pg from 'pg';
const dbUrl=process.env.P0_TEST_DATABASE_URL,base=process.env.P0_TEST_BASE_URL??'http://localhost:8080';
const mock=process.env.P0_TEST_MOCK_URL??'http://localhost:8081',secret=process.env.PAYMENT_WEBHOOK_SECRET??'whsec_test_inblackm_2026';
if(process.env.P0_TEST_CONFIRM!=='DISPOSABLE_DATABASE'||!dbUrl)throw Error('Set P0_TEST_CONFIRM=DISPOSABLE_DATABASE and P0_TEST_DATABASE_URL');
for(const url of [dbUrl,base,mock])if(!['localhost','127.0.0.1','[::1]'].includes(new URL(url).hostname))throw Error('Use disposable local services');
const db=new pg.Pool({connectionString:dbUrl});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function json(url,options){const r=await fetch(url,{...options,signal:AbortSignal.timeout(10000)});return {status:r.status,body:await r.json()};}
async function create(sku='FLASH-SKIN-01',n=1,voucher){
 const r=await json(base+'/api/v1/orders',{method:'POST',headers:{'content-type':'application/json','Idempotency-Key':randomUUID()},body:JSON.stringify({
 items:[{sku,quantity:n}],email:randomUUID()+'@example.test',game_uid:'UID-123',payment_method:'PROMPTPAY',...(voucher?{voucher_code:voucher}:{})})});
 assert.equal(r.status,201,JSON.stringify(r));return r.body;
}
const event=(o,type='payment.succeeded',amount=o.total_satang)=>({event_id:'evt_'+randomUUID(),type,order_id:o.order_id,amount_satang:amount,currency:'THB',occurred_at:new Date().toISOString()});
async function hook(e,{secretOverride=secret,offset=0,raw=JSON.stringify(e,null,2),signedRaw=raw}={}){
 const t=Math.floor(Date.now()/1000)+offset,sig=createHmac('sha256',secretOverride).update(t+'.'+signedRaw).digest('hex');
 return json(base+'/api/v1/webhooks/payment',{method:'POST',headers:{'content-type':'application/json','X-IBH-Signature':`t=${t},v1=${sig}`},body:raw});
}
async function state(o){return (await db.query('SELECT status,paid_satang,refunded_satang FROM orders WHERE id=$1',[o.order_id])).rows[0];}
async function waitState(o,want,ms=30000){const until=Date.now()+ms;do{const s=await state(o);if(s.status===want)return s;await sleep(250);}while(Date.now()<until);assert.fail('timed out waiting for '+want+' '+JSON.stringify(await state(o)));}
async function expire(o){await db.query("UPDATE orders SET expires_at=now()-interval '1 second' WHERE id=$1",[o.order_id]);await waitState(o,'EXPIRED');}
async function counts(){return (await db.query(`SELECT (SELECT count(*)::int FROM orders) orders,(SELECT count(*)::int FROM payment_events) events,
 (SELECT count(*)::int FROM idempotency_keys) keys,(SELECT count(*)::int FROM mock_pay.ledger) ledger,
 (SELECT count(*)::int FROM mock_pay.deliveries) deliveries,(SELECT stock FROM products WHERE sku='FLASH-SKIN-01') stock,
 (SELECT used_count FROM vouchers WHERE code='SAVE10') voucher`)).rows[0];}
async function reset(){await db.query("BEGIN; TRUNCATE mock_pay.deliveries,mock_pay.ledger,payment_events,payment_refund_jobs,orders,order_items,order_events,idempotency_keys RESTART IDENTITY CASCADE; UPDATE products SET stock=100 WHERE sku='FLASH-SKIN-01'; UPDATE vouchers SET used_count=0; COMMIT;");}
async function checkout(o,mode){return json(mock+'/checkout',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({order_id:o.order_id,amount_satang:String(o.total_satang),mode})});}
let clean=false;
try{
 assert.deepEqual(await counts(),{orders:0,events:0,keys:0,ledger:0,deliveries:0,stock:100,voucher:0});clean=true;
 const o=await create(),e=event(o);
 for(const opts of [{secretOverride:'wrong'},{offset:-301},{offset:301},{signedRaw:JSON.stringify(e)}]){
  const r=await hook(e,opts);assert.equal(r.status,401);assert.equal(r.body.code,'INVALID_SIGNATURE');
 }
 assert.equal((await counts()).events,0);assert.equal((await state(o)).status,'PENDING_PAYMENT');
 const dup=await Promise.all(Array.from({length:20},()=>hook(e)));
 assert.ok(dup.every(r=>r.status===200));assert.equal(dup.filter(r=>!r.body.duplicate).length,1);
 assert.equal((await counts()).events,1);assert.equal((await state(o)).status,'PAID');
 assert.equal((await db.query("SELECT count(*)::int AS n FROM order_events WHERE order_id=$1 AND to_status='PAID'",[o.order_id])).rows[0].n,1);
 assert.equal((await hook({...e,amount_satang:e.amount_satang+1})).status,422);
 assert.equal((await hook(event(o,'payment.failed'))).status,200);assert.equal((await state(o)).status,'PAID');
 console.log('PASS HMAC raw bytes, stale/future rejection, 20 duplicate events => 1 PAID, changed event => 422, failed-after-success ignored');
 const wrong=await create('DIAMOND-1000');assert.equal((await hook(event(wrong,'payment.succeeded',wrong.total_satang+1))).status,200);
 assert.equal((await state(wrong)).status,'NEEDS_REVIEW');
 console.log('PASS wrong amount => NEEDS_REVIEW');
 const failed=await create();const before=(await counts()).stock;
 assert.equal((await hook(event(failed,'payment.failed'))).status,200);assert.equal((await state(failed)).status,'PAYMENT_FAILED');assert.equal((await counts()).stock,before+1);
 await hook(event(failed));assert.equal((await state(failed)).status,'NEEDS_REVIEW');
 console.log('PASS failed releases reservation; success-after-failed => NEEDS_REVIEW');
 const late=await create();await expire(late);const released=(await counts()).stock;
 assert.equal((await hook(event(late))).status,200);assert.equal((await state(late)).status,'PAID');assert.equal((await counts()).stock,released-1);
 console.log('PASS expired order with stock => reacquire and PAID');
 const v=await create('DIAMOND-1000',1,'SAVE10');assert.equal((await counts()).voucher,1);
 await expire(v);assert.equal((await counts()).voucher,0);
 assert.equal((await hook(event(v))).status,200);assert.equal((await state(v)).status,'PAID');assert.equal((await counts()).voucher,1);
 console.log('PASS expiry releases voucher; late payment reacquires voucher');
 // Exhaust remaining stock with different-email orders (limit 2 per email).
 const lateNo=await create();await expire(lateNo);
 const n=(await counts()).stock;
 for(let i=0;i<n;i+=2)await create('FLASH-SKIN-01',Math.min(2,n-i));
 assert.equal((await counts()).stock,0);
 // Use actual provider capture -> API refund job -> provider refund ledger -> signed confirmation.
 assert.equal((await checkout(lateNo,'success')).status,202);
 const refunded=await waitState(lateNo,'REFUNDED',45000);
 assert.equal(refunded.paid_satang,lateNo.total_satang);assert.equal(refunded.refunded_satang,lateNo.total_satang);
 assert.equal((await counts()).stock,0);
 const ledger=(await db.query("SELECT type,amount_satang FROM mock_pay.ledger WHERE order_id=$1 ORDER BY type",[lateNo.order_id])).rows;
 assert.deepEqual(ledger,[{type:'payment.refunded',amount_satang:lateNo.total_satang},{type:'payment.succeeded',amount_satang:lateNo.total_satang}]);
 console.log('PASS expired order without stock => real mock refund + signed confirmation; stock stays 0');
 const m=await create('DIAMOND-1000');assert.equal((await checkout(m,'duplicate')).status,202);await waitState(m,'PAID');
 const until=Date.now()+15000;while(Date.now()<until){const r=await db.query("SELECT count(*)::int AS n FROM mock_pay.deliveries d JOIN mock_pay.ledger l USING(event_id) WHERE l.order_id=$1 AND d.state='DELIVERED'",[m.order_id]);if(r.rows[0].n===5)break;await sleep(250);}
 assert.equal((await db.query("SELECT count(*)::int AS n FROM mock_pay.deliveries d JOIN mock_pay.ledger l USING(event_id) WHERE l.order_id=$1 AND d.state='DELIVERED'",[m.order_id])).rows[0].n,5);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM payment_events WHERE order_id=$1',[m.order_id])).rows[0].n,1);
 console.log('PASS mock-pay 5 duplicate deliveries => 1 recorded event');
 const delay=await create('DIAMOND-1000');assert.equal((await checkout(delay,'delayed')).status,202);
 await sleep(1000);assert.equal((await state(delay)).status,'PENDING_PAYMENT');
 const next=(await db.query("SELECT extract(epoch FROM (d.next_at-now()))::int AS seconds FROM mock_pay.deliveries d JOIN mock_pay.ledger l USING(event_id) WHERE l.order_id=$1",[delay.order_id])).rows[0].seconds;
 assert.ok(next>=55 && next<=60);
 // Optional end-to-end wait; default validates the actual durable 60-second scheduling without waiting a minute.
 if(process.env.P0_TEST_WAIT_DELAY==='1')await waitState(delay,'PAID',75000);
 console.log('PASS mock-pay 60-second delivery scheduled'+(process.env.P0_TEST_WAIT_DELAY==='1'?' and delivered':''));
}finally{
 try{if(clean){await reset();assert.deepEqual(await counts(),{orders:0,events:0,keys:0,ledger:0,deliveries:0,stock:100,voucher:0});console.log('CLEANUP PASS');}}finally{await db.end();}
}
console.log('ALL PAYMENT CHECKS PASSED');
