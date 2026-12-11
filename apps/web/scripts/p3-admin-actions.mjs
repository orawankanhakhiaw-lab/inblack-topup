import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {chromium} from 'playwright';
const require=createRequire(new URL('../../api/package.json',import.meta.url)),{Pool}=require('pg');
const base=process.env.P0_TEST_BASE_URL??'http://localhost:8080',url=process.env.P0_TEST_DATABASE_URL;
if(process.env.P3_TEST_CONFIRM!=='DISPOSABLE_DATABASE'||!url)throw Error('Requires isolated disposable DB + stopped worker');
for(const u of [base,url])assert.ok(['localhost','127.0.0.1','[::1]'].includes(new URL(u).hostname));
const db=new Pool({connectionString:url}),uid='P3-TEST-'+randomUUID(),email='p3-actions-'+randomUUID()+'@example.test';
const id=n=>'ORD-'+String(n).padStart(13,'0')+'-'+String(n%997).padStart(3,'0');
const partial=id(8000000000001),completed=id(8000000000002),unknown=id(8000000000003),keys=[],tokens=[];
let seeded=false,browser;
async function post(path,body,token,key,status){const r=await fetch(base+'/api/v1/admin'+path,{method:'POST',headers:{'content-type':'application/json',...(token?{Authorization:'Bearer '+token}:{}),...(key?{'Idempotency-Key':key}:{})},body:JSON.stringify(body)});const raw=await r.text();assert.equal(r.status,status,path+' '+raw);return JSON.parse(raw);}
try{
 // Refuse any live/nonempty DB. Test uses direct synthetic fixtures, not real payments.
 const n=(await db.query('SELECT (SELECT count(*) FROM orders)+(SELECT count(*) FROM order_events)+(SELECT count(*) FROM admin_audit_logs)+(SELECT count(*) FROM payment_refund_jobs)+(SELECT count(*) FROM fulfillment_jobs)+(SELECT count(*) FROM payment_events)+(SELECT count(*) FROM fulfillment_dead_letters)+(SELECT count(*) FROM order_items) n')).rows[0].n;assert.equal(Number(n),0);
 seeded=true;
 for(const [order,status] of [[partial,'NEEDS_REVIEW'],[completed,'COMPLETED'],[unknown,'NEEDS_REVIEW']])await db.query(`INSERT INTO orders(id,email,game_uid,status,payment_method,subtotal_satang,discount_satang,net_satang,fee_satang,total_satang,vat_satang,paid_satang,expires_at)
 VALUES($1,$2,$3,$4,'PROMPTPAY',52800,0,52800,0,52800,3454,52800,now()+interval '1 hour')`,[order,email,uid,status]);
 for(const order of [partial,unknown]){
  const items=(await db.query(`INSERT INTO order_items(order_id,product_id,sku,name,unit_price_satang,quantity)
 SELECT $1,id,sku,name,price_satang,1 FROM products WHERE sku IN ('DIAMOND-1000','MONTHLY-PASS') RETURNING id,sku`,[order])).rows;
  for(const i of items){
   const success=i.sku==='DIAMOND-1000',ref=order+':'+i.sku,state=success?'SUCCEEDED':'DEAD',reason=success?null:order===unknown?'ambiguous provider outcome; retry unsafe':'game provider retries exhausted';
   await db.query('INSERT INTO fulfillment_jobs(order_item_id,order_id,reference,state,attempts,last_error) VALUES($1,$2,$3,$4,5,$5)',[i.id,order,ref,state,reason]);
   if(!success)await db.query('INSERT INTO fulfillment_dead_letters(order_item_id,order_id,reference,reason,uncertain) VALUES($1,$2,$3,$4,$5)',[i.id,order,ref,reason,order===unknown]);
  }
 }
 const supp=await post('/login',{email:'support@example.com',password:'Support#2026-test'},null,null,200);tokens.push(supp.access_token);
 const key=randomUUID();keys.push(key);
 const r=await post('/orders/'+partial+'/retry-fulfillment',{reason:'definite failure'},supp.access_token,key,202);
 assert.deepEqual(await post('/orders/'+partial+'/retry-fulfillment',{reason:'definite failure'},supp.access_token,key,202),r);
 const jobs=(await db.query('SELECT state,attempts FROM fulfillment_jobs WHERE order_id=$1 ORDER BY state',[partial])).rows;assert.deepEqual(jobs,[{state:'READY',attempts:0},{state:'SUCCEEDED',attempts:5}]);
 assert.equal((await db.query('SELECT count(*)::int n FROM order_events WHERE order_id=$1',[partial])).rows[0].n,1);
 assert.equal((await db.query('SELECT count(*)::int n FROM admin_audit_logs WHERE order_id=$1',[partial])).rows[0].n,1);
 const unknownKey=randomUUID();keys.push(unknownKey);await post('/orders/'+unknown+'/retry-fulfillment',{reason:'unsafe'},supp.access_token,unknownKey,409);
 console.log('PASS safe retry only resets definitively failed lines, retains successful line, replay and audit; ambiguous retry denied');
 browser=await chromium.launch({headless:true,...(process.env.P1_CHROMIUM_PATH?{executablePath:process.env.P1_CHROMIUM_PATH,args:['--no-sandbox']}:{})});
 const page=await browser.newPage({viewport:{width:320,height:900}});
 page.on('request',request=>{if(request.url().endsWith('/refund')&&request.method()==='POST'){const k=request.headers()['idempotency-key'];if(k)keys.push(k);}});
 await page.goto(base+'/admin');
 async function login(role,password){await page.getByLabel('อีเมล').fill(role+'@example.com');await page.getByLabel('รหัสผ่าน').fill(password);await page.getByRole('button',{name:'เข้าสู่ระบบ'}).click();await page.getByRole('heading',{name:'Admin Dashboard'}).waitFor();}
 async function find(order){await page.getByLabel('ค้นหา',{exact:true}).fill(order);await page.getByRole('button',{name:'ค้นหา',exact:true}).click();const row=page.getByRole('row').filter({hasText:order});await row.getByRole('button',{name:'ดูรายละเอียด'}).click();await page.getByRole('heading',{name:order,exact:true}).waitFor();}
 await login('viewer','Viewer#2026-test');await find(completed);assert.equal(await page.getByText(email,{exact:true}).count(),0);assert.equal(await page.getByRole('button',{name:'ตรวจสอบการคืนเงิน'}).count(),0);
 await page.getByRole('button',{name:'ออกจากระบบ'}).click();await page.getByRole('heading',{name:'Admin Login'}).waitFor();
 await login('finance','Finance#2026-test');await find(completed);await page.getByLabel('เหตุผล').fill('browser two-step refund');await page.getByLabel('ยอดคืน (สตางค์)').fill('100');
 await page.getByRole('button',{name:'ตรวจสอบการคืนเงิน'}).click();await page.getByRole('heading',{name:'ยืนยันขั้นที่ 2'}).waitFor();
 assert.equal((await db.query('SELECT count(*)::int n FROM payment_refund_jobs')).rows[0].n,0);
 await page.getByRole('button',{name:'ยืนยันส่งคำขอ'}).click();await page.getByText('รับคำขอแล้ว (ยังไม่ยืนยันผลจาก provider)',{exact:true}).waitFor();
 assert.equal((await db.query('SELECT amount_satang FROM payment_refund_jobs WHERE order_id=$1',[completed])).rows[0].amount_satang,100);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.getByRole('button',{name:'ออกจากระบบ'}).click();
 console.log('PASS viewer masked, finance two-step refund UI, no request until confirmation, 320px');
 console.log('ALL ADMIN ACTION CHECKS PASSED');
}finally{
 await browser?.close();
 if(seeded){
  // All these fixture tables were empty before test. No worker may run during this suite.
  assert.equal((await db.query('SELECT count(*)::int n FROM orders WHERE email<>$1',[email])).rows[0].n,0,'unrelated orders appeared; do not truncate');
  await db.query('TRUNCATE admin_audit_logs,fulfillment_dead_letters,fulfillment_jobs,payment_refund_jobs,order_events,order_items,orders RESTART IDENTITY CASCADE');
  await db.query('DELETE FROM idempotency_keys WHERE idem_key=ANY($1::text[])',[keys]);
 }
 for(const token of tokens)await db.query('DELETE FROM admin_sessions WHERE token_hash=$1',[createHash('sha256').update(token).digest('hex')]);
 await db.end();console.log('CLEANUP PASS');
}
