// Destructive test: only the disposable stack selected by scripts/test-all.mjs.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
const base=process.env.P0_TEST_BASE_URL,dbUrl=process.env.P0_TEST_DATABASE_URL,pay=process.env.P0_TEST_MOCK_URL,game=process.env.P0_TEST_GAME_URL;
if(process.env.P0_TEST_CONFIRM!=='DISPOSABLE_DATABASE'||![base,dbUrl,pay,game].every(v=>v&&['localhost','127.0.0.1'].includes(new URL(v).hostname)))throw Error('isolated local test stack required');
const db=new pg.Pool({connectionString:dbUrl});
const path='/api/v1/_test/reset',key='184062901, 1';
const req=async(url,status,body,headers={})=>{
 const r=await fetch(url,{method:'POST',headers:{...(body===undefined?{}:{'content-type':'application/json'}),...headers},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(20000)});
 assert.equal(r.status,status,url);return r.json();
};
const reset=async()=>assert.deepEqual(await req(base+path,200),{status:'reset',seeded:true});
const body={items:[{sku:'DIAMOND-1000',quantity:1},{sku:'FLASH-SKIN-01',quantity:1}],voucher_code:'SAVE10',payment_method:'PROMPTPAY',email:'reset-'+randomUUID()+'@example.test',game_uid:'RESET-1234'};
const headers={'Idempotency-Key':randomUUID()};
const tables=['management_audit_logs','reconciliation_runs','admin_audit_logs','admin_sessions','customer_sessions','customer_otp','idempotency_keys','fulfillment_dead_letters','fulfillment_jobs','payment_events','payment_refund_jobs','receipt_jobs','order_events','order_items','orders','mock_game.attempts','mock_pay.deliveries','mock_pay.ledger'];
async function verifyEmpty(){
 for(const t of tables)assert.equal((await db.query('SELECT count(*)::int AS n FROM '+t)).rows[0].n,0,t);
 const rows=(await db.query('SELECT sku,price_satang,stock,active,config_version FROM products ORDER BY sku')).rows;
 assert.deepEqual(rows.map(x=>[x.sku,x.price_satang,x.stock,x.active,x.config_version]),[['DIAMOND-1000',34900,null,true,1],['DIAMOND-5000',159000,null,true,1],['FLASH-SKIN-01',9900,100,true,1],['MONTHLY-PASS',17900,null,true,1]]);
 assert.deepEqual((await db.query('SELECT code,used_count FROM vouchers ORDER BY code')).rows,[{code:'FLAT20',used_count:0},{code:'SAVE10',used_count:0}]);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM admin_users WHERE active')).rows[0].n,4);
}
try{
 await reset();await verifyEmpty();
 const order=await req(base+'/api/v1/orders',201,body,headers);
 const track=await req(base+'/api/v1/orders/track',200,{order_id:order.order_id,email:body.email});
 assert.ok(track.tracking_token);
 const r=await fetch(pay+'/checkout',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({order_id:order.order_id,amount_satang:String(order.total_satang),mode:'delayed'})});
 assert.equal(r.status,202);await r.arrayBuffer();
 await req(game+'/topups',200,{reference:'reset-fixture',game_uid:'RESET-1234',sku:'DIAMOND-1000',qty:1});
 await db.query("UPDATE products SET price_satang=12345,config_version=2 WHERE sku='DIAMOND-1000'; UPDATE admin_users SET active=false WHERE role='viewer'");
 await req(base+path,403,undefined,{Origin:'https://invalid.example'});
 const c=await db.connect();
 try{
  await c.query('SELECT pg_advisory_lock_shared('+key+')');
  await req(base+path,409);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM orders')).rows[0].n,1);
  await c.query('SELECT pg_advisory_unlock_shared('+key+')');
  await c.query('SELECT pg_advisory_lock('+key+')');
  await req(base+'/api/v1/orders',503,body,headers);
  await req(game+'/topups',503,{reference:'blocked',game_uid:'RESET-1234',sku:'DIAMOND-1000',qty:1});
 }finally{c.release(true);}
 console.log('PASS browser denial, busy reset preserves rows, exclusive gate blocks API and simulator mutations');
 await reset();await verifyEmpty();
 const stale=await fetch(base+'/api/v1/orders/'+order.order_id,{headers:{Authorization:'Bearer '+track.tracking_token}});assert.equal(stale.status,404);await stale.arrayBuffer();
 await req(base+'/api/v1/admin/login',200,{email:'viewer@example.com',password:'Viewer#2026-test'});
 // Same idempotency key is usable again after reset, and stock/price/discount are restored.
 const fresh=await req(base+'/api/v1/orders',201,body,headers);assert.notEqual(fresh.order_id,order.order_id);
 await reset();await verifyEmpty();
 console.log('PASS reset restores seed, clears provider jobs, sessions and idempotency, revokes guest access; repeated reset passes');
 console.log('ALL RESET CHECKS PASSED');
}finally{await db.end();}
