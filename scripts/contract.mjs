import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {randomUUID,createHmac,createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import SwaggerParser from '@apidevtools/swagger-parser';
import Ajv from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
const spec=await SwaggerParser.validate(fileURLToPath(new URL('../openapi.yaml',import.meta.url)));
assert.equal(spec.openapi,'3.1.0');
const operations=new Map();
for(const [path,methods] of Object.entries(spec.paths))for(const [method,op] of Object.entries(methods)){
 if(!op.operationId)continue;
 assert.ok(!operations.has(op.operationId),'duplicate operationId');operations.set(op.operationId,{path,method:method.toUpperCase(),op});
}
const ajv=new Ajv({allErrors:true,strict:false,validateFormats:true});addFormats(ajv);
const validators=new Map();
for(const [id,{op}] of operations)for(const [status,response] of Object.entries(op.responses))for(const [type,entry] of Object.entries(response.content??{})){
 if(entry.schema)validators.set(id+':'+status+':'+type,ajv.compile(entry.schema));
}
const validate=(fn,value,label)=>assert.ok(fn(value),label+': '+ajv.errorsText(fn.errors,{separator:'; '}));
const validateStatusEvent=ajv.compile(spec.components.schemas.StatusEvent);
console.log('PASS OpenAPI '+spec.openapi+', '+operations.size+' operations, '+validators.size+' response schemas compiled');
if(process.argv.includes('--spec-only'))process.exit(0);
const base=process.env.P0_TEST_BASE_URL??'http://localhost:18080',pay=process.env.P0_TEST_MOCK_URL??'http://localhost:18081',game=process.env.P0_TEST_GAME_URL??'http://localhost:18082',mail=process.env.P0_TEST_MAILPIT_URL??'http://localhost:18025',dbUrl=process.env.P0_TEST_DATABASE_URL;
if(process.env.P2_CONTRACT_CONFIRM!=='DISPOSABLE_DATABASE'||!dbUrl)throw Error('Use isolated disposable stack and P2_CONTRACT_CONFIRM=DISPOSABLE_DATABASE');
for(const u of [base,pay,game,mail,dbUrl])assert.ok(['localhost','127.0.0.1','[::1]'].includes(new URL(u).hostname),'local only');
const require=createRequire(new URL('../apps/api/package.json',import.meta.url)),{Pool}=require('pg'),db=new Pool({connectionString:dbUrl});
const seen=new Set(),sleep=ms=>new Promise(r=>setTimeout(r,ms)),secret=process.env.PAYMENT_WEBHOOK_SECRET??'whsec_test_inblackm_2026';
let cases=0,clean=false,adminToken,superToken;
const email='contract-'+randomUUID()+'@example.test';
async function check(id,status,{params={},query='',body,form,csv,headers={},sse=false}={}){
 const entry=operations.get(id);assert.ok(entry,id);
 let path=entry.path;for(const [key,value] of Object.entries(params))path=path.replace('{'+key+'}',encodeURIComponent(value));
 assert.ok(!path.includes('{'));
 const target=entry.op.servers?.[0]?.url?.endsWith(':8081')?pay:entry.op.servers?.[0]?.url?.endsWith(':8082')?game:base;
 const options={method:entry.method,headers:{...headers},signal:AbortSignal.timeout(20000)};
 if(body!==undefined){options.headers['Content-Type']='application/json';options.body=JSON.stringify(body);}
 if(form!==undefined){options.headers['Content-Type']='application/x-www-form-urlencoded';options.body=new URLSearchParams(form);}
 if(csv!==undefined){options.headers['Content-Type']='text/csv';options.body=csv;}
 const r=await fetch(target+path+query,options);
 assert.equal(r.status,status,id+' status');
 const type=r.headers.get('content-type')?.split(';')[0];const fn=validators.get(id+':'+status+':'+type);
 assert.ok(fn,id+' undocumented content type/status: '+type+'/'+status);
 let value;
 if(sse){
  assert.ok(r.body);const reader=r.body.getReader(),decoder=new TextDecoder();let buffer='';
  try{while(!buffer.includes('data:')){const chunk=await reader.read();assert.ok(!chunk.done,'SSE ended');buffer+=decoder.decode(chunk.value,{stream:true});}
   while(!/data:.*\n\n/.test(buffer)){const chunk=await reader.read();assert.ok(!chunk.done);buffer+=decoder.decode(chunk.value,{stream:true});}
   const frame=buffer.match(/data: (.*)\n\n/)?.[1];assert.ok(frame);validate(validateStatusEvent,JSON.parse(frame),'SSE StatusEvent');value=buffer;
  }finally{await reader.cancel();}
 }else{const raw=await r.text();value=type.includes('json')?JSON.parse(raw):raw;}
 validate(fn,value,id+' response');seen.add(id);cases++;return {value,headers:r.headers};
}
const get=(id,status=200,options={})=>check(id,status,options);
const post=(id,status,body,headers={},params={})=>check(id,status,{body,headers,params});
async function waitStatus(id,status){for(let i=0;i<180;i++){const r=(await db.query('SELECT status FROM orders WHERE id=$1',[id])).rows[0];if(r?.status===status)return;await sleep(250);}throw Error('order status timeout '+status);}
async function waitDeliveries(){for(let i=0;i<80;i++){const n=(await db.query("SELECT count(*)::int n FROM mock_pay.deliveries WHERE state='PENDING'")).rows[0].n;if(!n)return;await sleep(250);}throw Error('pending provider deliveries');}
try{
 const baseline=(await db.query("SELECT (SELECT count(*)::int FROM orders) orders,(SELECT count(*)::int FROM idempotency_keys) keys,(SELECT count(*)::int FROM mock_pay.ledger) ledger,(SELECT count(*)::int FROM mock_game.attempts) game,(SELECT stock FROM products WHERE sku='FLASH-SKIN-01') stock,(SELECT used_count FROM vouchers WHERE code='SAVE10') voucher")).rows[0];
 assert.deepEqual(baseline,{orders:0,keys:0,ledger:0,game:0,stock:100,voucher:0});
 for(const id of ['health','readiness','webHealth','prometheusMetrics','listProducts'])await get(id);
 await get('productDetail',200,{params:{slug:'diamond-1000'}});await get('productDetail',404,{params:{slug:'not-found'}});
 const cart={items:[{sku:'DIAMOND-1000',quantity:1}],payment_method:'PROMPTPAY'};
 await post('quoteOrder',200,cart);await post('quoteOrder',400,{});
 const orderBody={...cart,email,game_uid:'CONTRACT-1234'};
 await post('createOrder',400,orderBody);
 const idem={'Idempotency-Key':randomUUID()},order=(await post('createOrder',201,orderBody,idem)).value,id=order.order_id,params={id};
 const replay=(await post('createOrder',201,orderBody,idem)).value;assert.deepEqual(replay,order);
 await post('trackOrder',404,{order_id:id,email:'wrong@example.test'});
 const tracked=(await post('trackOrder',200,{order_id:id,email})).value,auth={Authorization:'Bearer '+tracked.tracking_token};
 await get('orderDetail',404,{params});await get('orderDetail',200,{params,headers:auth});
 await get('streamOrderEvents',404,{params});await get('streamOrderEvents',200,{params,headers:auth,sse:true});
 await post('paymentWebhook',401,{});
 await get('mockCheckoutForm');await check('directMockCheckout',400,{form:{order_id:'invalid'}});
 await check('proxyMockCheckout',202,{form:{order_id:id,amount_satang:String(order.total_satang),mode:'success'}});
 await waitStatus(id,'COMPLETED');
 const event={event_id:'evt_'+randomUUID(),order_id:id,type:'payment.failed',amount_satang:order.total_satang,currency:'THB',occurred_at:new Date().toISOString()},t=Math.floor(Date.now()/1000);
 const sig=createHmac('sha256',secret).update(t+'.'+JSON.stringify(event)).digest('hex');
 await post('paymentWebhook',200,event,{'X-IBH-Signature':'t='+t+',v1='+sig});
 await post('adminLogin',401,{email:'finance@example.com',password:'wrong'});
 adminToken=(await post('adminLogin',200,{email:'finance@example.com',password:'Finance#2026-test'})).value.access_token;
 const adminHeaders={Authorization:'Bearer '+adminToken};
 await get('adminDashboard',200,{headers:adminHeaders});await get('adminOrders',200,{headers:adminHeaders,query:'?status=COMPLETED'});
 await get('adminOrderDetail',200,{headers:adminHeaders,params});await get('adminAuditLogs',200,{headers:adminHeaders});
 await post('adminRetryFulfillment',409,{reason:'not eligible'},{...adminHeaders,'Idempotency-Key':randomUUID()},params);
 await post('refundOrder',401,{amount_satang:order.total_satang,reason:'contract'}, {'Idempotency-Key':randomUUID()},params);
 await post('refundOrder',202,{amount_satang:order.total_satang,reason:'contract'},{Authorization:'Bearer '+adminToken,'Idempotency-Key':randomUUID()},params);
 await waitStatus(id,'REFUNDED');await waitDeliveries();
 await post('mockRefund',401,{order_id:id,amount_satang:1,reference:'invalid'});
 await get('mockSettlement',401);const settlement=(await get('mockSettlement',200,{headers:{'X-Mock-Secret':secret}})).value;
 await check('reconcileSettlement',401,{csv:settlement});
 const reconciliation=(await check('reconcileSettlement',200,{csv:settlement,headers:adminHeaders})).value;
 assert.ok(reconciliation.summary.counts.MISSING_IN_PROVIDER>=1);
 await get('reconciliationHistory',200,{headers:adminHeaders});
 const ref='contract-'+randomUUID();await get('mockObserve',404,{params:{reference:ref}});
 await post('mockTopup',200,{reference:ref,game_uid:'CONTRACT-TEST',sku:'DIAMOND-1000',qty:1});await get('mockObserve',200,{params:{reference:ref}});await get('mockGameStats');
 const origin={Origin:base};await post('requestCustomerOtp',403,{email},{Origin:'https://invalid.example'});
 await post('requestCustomerOtp',200,{email},origin);
 let otp;for(let i=0;i<40&&!otp;i++){
  const inbox=await (await fetch(mail+'/api/v1/messages',{signal:AbortSignal.timeout(5000)})).json();
  const msg=inbox.messages.find(m=>m.To?.some(t=>t.Address===email));
  if(msg){const detail=await (await fetch(mail+'/api/v1/message/'+msg.ID,{signal:AbortSignal.timeout(5000)})).json();otp=detail.Text?.match(/login code: (\d{6})/)?.[1];}
  if(!otp)await sleep(250);
 }assert.ok(otp,'Mailpit OTP absent');
 await post('verifyCustomerOtp',401,{email,code:otp==='000000'?'000001':'000000'},origin);
 const result=await post('verifyCustomerOtp',200,{email,code:otp},origin);const cookie=result.headers.get('set-cookie');assert.match(cookie,/HttpOnly; Secure; SameSite=Strict/);
 const sessionHeaders={Cookie:cookie.split(';')[0]};await get('getCustomerSession',401);const session=(await get('getCustomerSession',200,{headers:sessionHeaders})).value;
 await get('listMyOrders',401,{query:'?tab=past'});await get('listMyOrders',200,{query:'?tab=past',headers:sessionHeaders});
 await post('logoutCustomer',403,{}, {...origin,...sessionHeaders});
 await post('logoutCustomer',200,{}, {...origin,...sessionHeaders,'X-CSRF-Token':session.csrf_token});
 await get('managementList',403,{headers:adminHeaders});
 superToken=(await post('adminLogin',200,{email:'superadmin@example.com',password:'Super#2026-test'})).value.access_token;
 const superHeaders={Authorization:'Bearer '+superToken};
 const management=(await get('managementList',200,{headers:superHeaders})).value;
 const current=management.products.find(x=>x.sku==='FLASH-SKIN-01');assert.ok(current);
 await post('manageResource',403,{},adminHeaders,{resource:'products'});
 await post('manageResource',400,{},superHeaders,{resource:'products'});
 await post('manageResource',200,{target:current.sku,version:current.config_version,reason:'contract no-op',values:{name:current.name,price_satang:current.price_satang,stock_delta:0,active:current.active}},superHeaders,{resource:'products'});
 await post('adminLogout',200,{},superHeaders);
 await post('adminLogout',200,{},adminHeaders);
 await post('resetTestData',403,undefined,{Origin:'https://invalid.example'});
 await post('resetTestData',200);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM orders')).rows[0].n,0);
 assert.deepEqual([...operations.keys()].filter(id=>!seen.has(id)),[],'uncovered operations');
 clean=true;console.log('PASS '+cases+' live responses covering '+seen.size+'/'+operations.size+' documented operations (selected status cases)');
}finally{
 try{
  if(superToken)await db.query('DELETE FROM admin_sessions WHERE token_hash=$1',[createHash('sha256').update(superToken).digest('hex')]);
  if(adminToken)await db.query('DELETE FROM admin_sessions WHERE token_hash=$1',[createHash('sha256').update(adminToken).digest('hex')]);
  if(clean){await db.query("BEGIN; TRUNCATE management_audit_logs,reconciliation_runs,admin_audit_logs,mock_game.attempts,mock_pay.deliveries,mock_pay.ledger,fulfillment_dead_letters,fulfillment_jobs,payment_events,payment_refund_jobs,orders,order_items,order_events,idempotency_keys RESTART IDENTITY CASCADE; UPDATE products SET stock=100 WHERE sku='FLASH-SKIN-01'; UPDATE vouchers SET used_count=0; COMMIT;");await db.query('DELETE FROM customer_sessions WHERE email=$1',[email]);await db.query('DELETE FROM customer_otp WHERE email=$1',[email]);console.log('CLEANUP PASS');}
  else console.error('Contract failed; isolated stack retains test data until suite cleanup.');
 }finally{await db.end();}
}
console.log('ALL CONTRACT CHECKS PASSED');
