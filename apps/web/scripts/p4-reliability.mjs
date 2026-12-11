// Only invoked by the isolated CI runner. Never use on the primary stack.
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {chromium} from 'playwright';
import {waitWorkerExit} from './wait-worker-exit.mjs';
const {Pool}=createRequire(new URL('../../api/package.json',import.meta.url))('pg');
const project=process.env.P4_TEST_PROJECT,base=process.env.P0_TEST_BASE_URL,pay=process.env.P0_TEST_MOCK_URL,url=process.env.P0_TEST_DATABASE_URL;
assert.match(project??'',/^inblack-ci-\d+-[a-f0-9]{8}$/);
assert.equal(process.env.APP_ENV,'test');assert.equal(process.env.P0_TEST_CONFIRM,'DISPOSABLE_DATABASE');
assert.equal(base,'http://localhost:18080');assert.equal(pay,'http://localhost:18081');assert.equal(new URL(url).port,'15433');assert.equal(new URL(url).hostname,'localhost');
const db=new Pool({connectionString:url}),sleep=ms=>new Promise(r=>setTimeout(r,ms));
function docker(args,extra={},timeout=60000){
 const r=spawnSync('docker',['compose','-f','docker-compose.yml','-p',project,...args],{encoding:'utf8',env:{...process.env,...extra},timeout});
 if(r.error)throw r.error;assert.equal(r.status,0,r.stderr);return r.stdout;
}
async function post(path,body,status=200,headers={}){
 const r=await fetch(base+path,{method:'POST',headers:{...(body===undefined?{}:{'content-type':'application/json'}),...headers},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
 assert.equal(r.status,status,path);return r.json();
}
async function wait(fn,ms,label){
 const deadline=Date.now()+ms;do{const value=await fn();if(value)return value;await sleep(100);}while(Date.now()<deadline);throw Error('Timed out: '+label);
}
async function reset(){
 await wait(async()=>{const r=await fetch(base+'/api/v1/_test/reset',{method:'POST',signal:AbortSignal.timeout(15000)});if(r.status===409)return false;assert.equal(r.status,200);return true;},30000,'reset');
}
let browser;
try{
 await reset();
 docker(['up','-d','--force-recreate','worker','mock-game'],{FULFILLMENT_TEST_PAUSE_MS:'25000',SUCCESS_BUT_TIMEOUT_RATE:'1'});
 assert.equal(docker(['exec','-T','worker','printenv','FULFILLMENT_TEST_PAUSE_MS']).trim(),'25000');
 assert.equal(docker(['exec','-T','mock-game','printenv','SUCCESS_BUT_TIMEOUT_RATE']).trim(),'1');
 await wait(async()=>{try{return (await fetch(process.env.P0_TEST_GAME_URL+'/healthz',{signal:AbortSignal.timeout(1000)})).ok;}catch{return false;}},30000,'game ready');
 const payload='<img src=x onerror=alert(1)>';
 const login=await post('/api/v1/admin/login',{email:'superadmin@example.com',password:'Super#2026-test'});
 const product=await post('/api/v1/admin/management/products',{target:'DIAMOND-1000',version:1,reason:'XSS test fixture',values:{name:payload,price_satang:34900,stock_delta:0,active:true}},200,{Authorization:'Bearer '+login.access_token});
 assert.equal(product.item.name,payload);
 browser=await chromium.launch({headless:true});
 const page=await browser.newPage();let dialogs=0;page.on('dialog',async d=>{dialogs++;await d.dismiss();});
 const safe=async()=>{assert.equal(await page.locator('img[src="x"],[onerror="alert(1)"]').count(),0);assert.equal(dialogs,0);};
 for(const path of ['/','/th','/en','/products/diamond-1000','/th/products/diamond-1000','/en/products/diamond-1000']){
  assert.equal((await page.goto(base+path)).status(),200);
  await page.getByText(payload,{exact:true}).first().waitFor();await safe();
  if(path.includes('/products/')){
   const ld=JSON.parse(await page.locator('script[type="application/ld+json"]').textContent());assert.equal(ld.name,payload);
  }else{
   await page.getByRole('button',{name:new RegExp(escapeRegex(payload))}).click();
   await page.locator('.cart-line').getByText(payload,{exact:true}).waitFor();await safe();
  }
 }
 const create=await post('/api/v1/orders',{email:'trace-'+randomUUID()+'@example.test',game_uid:'TRACE-CANARY-123',items:[{sku:'DIAMOND-1000',quantity:1}],payment_method:'PROMPTPAY'},201,{'Idempotency-Key':randomUUID()});
 const id=create.order_id,trace=createHash('sha256').update('inblack:order:'+id).digest('hex').slice(0,32);
 const checkout=await fetch(pay+'/checkout',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({order_id:id,amount_satang:String(create.total_satang),mode:'duplicate'})});
 assert.equal(checkout.status,202);await checkout.text();
 const job=await wait(async()=>(await db.query("SELECT j.reference FROM fulfillment_jobs j JOIN mock_game.attempts a ON a.reference=j.reference WHERE j.order_id=$1 AND j.state='DISPATCHING' AND a.outcome='SUCCESS'",[id])).rows[0],60000,'provider committed while dispatching');
 docker(['kill','worker']);
 await waitWorkerExit(remaining=>docker(['ps','-a','--format','json','worker'],{},remaining));
 console.log('PASS worker exited with code 137 (SIGKILL)');
 assert.equal((await db.query('SELECT status FROM orders WHERE id=$1',[id])).rows[0].status,'IN_PROGRESS');
 const at=Date.now();docker(['start','worker']);
 await wait(async()=>(await db.query('SELECT status FROM orders WHERE id=$1',[id])).rows[0].status==='COMPLETED',Math.max(1,120000-(Date.now()-at)),'recovery within 120 seconds');
 assert.ok(Date.now()-at<120000);
 assert.deepEqual((await db.query('SELECT state,attempts FROM fulfillment_jobs WHERE order_id=$1',[id])).rows,[{state:'SUCCEEDED',attempts:1}]);
 assert.deepEqual((await db.query('SELECT outcome FROM mock_game.attempts WHERE reference=$1',[job.reference])).rows,[{outcome:'SUCCESS'}]);
 assert.deepEqual((await db.query('SELECT to_status FROM order_events WHERE order_id=$1 ORDER BY seq',[id])).rows.map(x=>x.to_status),['PENDING_PAYMENT','PAID','IN_QUEUE','IN_PROGRESS','COMPLETED']);
 assert.equal((await db.query('SELECT refunded_satang FROM orders WHERE id=$1',[id])).rows[0].refunded_satang,0);
 console.log('PASS actual worker kill/restart, recovered in '+(Date.now()-at)+'ms, one provider attempt and no refund');
 await page.goto(base+'/admin');await page.getByLabel('อีเมล',{exact:true}).fill('superadmin@example.com');await page.getByLabel('รหัสผ่าน',{exact:true}).fill('Super#2026-test');await page.getByRole('button',{name:'เข้าสู่ระบบ'}).click();
 await page.getByRole('heading',{name:'จัดการระบบ (Superadmin Management)'}).waitFor();
 await page.getByLabel('เลือกรายการ').selectOption('DIAMOND-1000');
 assert.equal(await page.getByLabel('ชื่อสินค้า',{exact:true}).inputValue(),payload);
 await page.getByRole('row').filter({hasText:id}).getByRole('button',{name:'ดูรายละเอียด'}).click();
 await page.locator('.admin-history p').filter({hasText:'name: '+payload}).waitFor();await safe();
 console.log('PASS stored product HTML rendered as text in catalog, cart, product, JSON-LD and admin');
 const logs=docker(['logs','--no-color','api-1','api-2','worker','mock-pay','mock-game']);
 for(const msg of ['order creation response','payment webhook processed','fulfillment dispatch persisted','game attempt committed','payment delivery']){
  const lines=logs.split(/\r?\n/).filter(l=>l.includes(trace)&&l.includes(msg));assert.ok(lines.length,'missing correlated '+msg);
  for(const line of lines){const obj=JSON.parse(line.slice(line.indexOf('{')));assert.equal(obj.trace_id,trace);if(msg==='order creation response'||msg==='payment webhook processed')assert.ok(obj.request_id);}
 }
 assert.ok(!logs.includes('TRACE-CANARY-123'));assert.ok(!logs.includes(payload));
 console.log('PASS correlated trace across create, webhook, worker and providers without raw UID or product payload');
 await browser.close();browser=undefined;
 // Remove fault injection before the remaining tests. Wait for provider gate to drain.
 docker(['up','-d','--force-recreate','worker','mock-game'],{FULFILLMENT_TEST_PAUSE_MS:'0',SUCCESS_BUT_TIMEOUT_RATE:'0'});
 await wait(async()=>docker(['logs','--no-color','worker']).includes('worker started'),30000,'worker startup');
 await wait(async()=>{try{return (await fetch(process.env.P0_TEST_GAME_URL+'/healthz',{signal:AbortSignal.timeout(1000)})).ok;}catch{return false;}},30000,'game ready');
 await reset();
 console.log('ALL RELIABILITY CHECKS PASSED');
}finally{await browser?.close();await db.end();}
function escapeRegex(s){return s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');}
