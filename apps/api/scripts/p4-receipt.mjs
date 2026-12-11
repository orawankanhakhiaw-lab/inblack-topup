// Only the isolated CI stack, with real Mailpit and PostgreSQL.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
const base=process.env.P0_TEST_BASE_URL,pay=process.env.P0_TEST_MOCK_URL,mail=process.env.P0_TEST_MAILPIT_URL,url=process.env.P0_TEST_DATABASE_URL;
assert.match(process.env.P4_TEST_PROJECT??'',/^inblack-ci-\d+-[a-f0-9]{8}$/);
assert.equal(process.env.APP_ENV,'test');assert.equal(process.env.P0_TEST_CONFIRM,'DISPOSABLE_DATABASE');
assert.equal(base,'http://localhost:18080');assert.equal(pay,'http://localhost:18081');assert.equal(mail,'http://localhost:18025');assert.equal(new URL(url).port,'15433');assert.equal(new URL(url).hostname,'localhost');
const db=new pg.Pool({connectionString:url}),sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function post(path,body,status=200,headers={}){
 const r=await fetch(base+path,{method:'POST',headers:{...(body===undefined?{}:{'content-type':'application/json'}),...headers},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
 assert.equal(r.status,status,path);return r.json();
}
async function until(fn,label){const end=Date.now()+60000;while(Date.now()<end){const v=await fn();if(v)return v;await sleep(250);}throw Error('Timed out: '+label);}
async function reset(){await until(async()=>{const r=await fetch(base+'/api/v1/_test/reset',{method:'POST',signal:AbortSignal.timeout(15000)});if(r.status===409)return false;assert.equal(r.status,200);return true;},'reset');}
const email='receipt-'+randomUUID()+'@example.test',badEmail='receipt-fail-'+randomUUID()+'@example.test';
const order=address=>post('/api/v1/orders',{email:address,game_uid:'RECEIPT-TEST',items:[{sku:'DIAMOND-1000',quantity:2}],voucher_code:'SAVE10',payment_method:'CREDIT_CARD'},201,{'Idempotency-Key':randomUUID()});
async function checkout(o,mode){const r=await fetch(pay+'/checkout',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({order_id:o.order_id,amount_satang:String(o.total_satang),mode})});assert.equal(r.status,202);await r.text();}
async function messages(address){const r=await fetch(mail+'/api/v1/messages',{signal:AbortSignal.timeout(5000)});assert.ok(r.ok);return (await r.json()).messages.filter(m=>m.To?.some(t=>t.Address===address)&&m.Subject==='InBlack payment receipt');}
try{
 await reset();
 const o=await order(email);
 assert.equal((await db.query("SELECT count(*)::int n FROM receipt_jobs WHERE order_id=$1",[o.order_id])).rows[0].n,0);
 assert.equal(o.total_satang,66980);assert.equal(o.vat_satang,4382);
 const login=await post('/api/v1/admin/login',{email:'superadmin@example.com',password:'Super#2026-test'});
 await post('/api/v1/admin/management/products',{target:'DIAMOND-1000',version:1,reason:'receipt locked price',values:{name:'Edited after order',price_satang:99900,stock_delta:0,active:true}},200,{Authorization:'Bearer '+login.access_token});
 await checkout(o,'duplicate');
 await until(async()=>(await db.query('SELECT state FROM receipt_jobs WHERE order_id=$1',[o.order_id])).rows[0]?.state==='SENT','receipt sent');
 await until(async()=>(await db.query('SELECT status FROM orders WHERE id=$1',[o.order_id])).rows[0]?.status==='COMPLETED','fulfillment complete');
 await until(async()=>(await db.query("SELECT count(*)::int AS n FROM mock_pay.deliveries WHERE state='PENDING'")).rows[0].n===0,'duplicate deliveries settled');
 assert.equal((await db.query("SELECT count(*)::int n FROM mock_pay.deliveries WHERE state='DELIVERED'")).rows[0].n,5);
 const m=await until(async()=>{const list=await messages(email);return list.length?list:false;},'Mailpit receipt');
 assert.equal(m.length,1);
 const detail=await (await fetch(mail+'/api/v1/message/'+m[0].ID)).json();
 assert.match(detail.Text,/669\.80/);assert.match(detail.Text,/43\.82/);assert.match(detail.Text,/698\.00/);assert.match(detail.Text,/1,000 Diamonds/);assert.doesNotMatch(detail.Text,/Edited after order|999\.00|RECEIPT-TEST/);
 assert.deepEqual((await db.query('SELECT state,attempts FROM receipt_jobs WHERE order_id=$1',[o.order_id])).rows,[{state:'SENT',attempts:1}]);
 // Reset voucher capacity for a different customer via a different order without reusing a key.
 const bad=await order(badEmail);await checkout(bad,'failed');
 await until(async()=>(await db.query('SELECT status FROM orders WHERE id=$1',[bad.order_id])).rows[0]?.status==='PAYMENT_FAILED','failed payment');
 assert.equal((await db.query('SELECT count(*)::int n FROM receipt_jobs WHERE order_id=$1',[bad.order_id])).rows[0].n,0);
 assert.equal((await messages(badEmail)).length,0);
 const wrongEmail="receipt-wrong-"+randomUUID()+"@example.test";const wrong=await order(wrongEmail);await checkout(wrong,"wrong_amount");
 await until(async()=>(await db.query("SELECT status FROM orders WHERE id=$1",[wrong.order_id])).rows[0]?.status==="NEEDS_REVIEW","wrong amount");
 assert.equal((await db.query("SELECT count(*)::int n FROM receipt_jobs WHERE order_id=$1",[wrong.order_id])).rows[0].n,0);assert.equal((await messages(wrongEmail)).length,0);
 assert.equal((await messages(email)).length,1);
 console.log('PASS actual Mailpit receipt, frozen price and VAT, duplicate webhook only one receipt, failed payment no receipt');
 await reset();assert.equal((await db.query('SELECT count(*)::int n FROM receipt_jobs')).rows[0].n,0);
 console.log('ALL RECEIPT CHECKS PASSED');
}finally{await db.end();}
