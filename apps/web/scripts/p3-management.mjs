import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {chromium} from 'playwright';
const require=createRequire(new URL('../../api/package.json',import.meta.url)),{Pool}=require('pg');
const base=process.env.P0_TEST_BASE_URL??'http://localhost:8080',url=process.env.P0_TEST_DATABASE_URL;
assert.equal(process.env.P3_TEST_CONFIRM,'DISPOSABLE_DATABASE');assert.ok(url);
for(const u of [base,url])assert.ok(['localhost','127.0.0.1','[::1]'].includes(new URL(u).hostname));
const db=new Pool({connectionString:url}),tokens=[],sku='TEST-MANAGEMENT-'+randomUUID().slice(0,8).toUpperCase(),code=sku+'-V',email=sku.toLowerCase()+'@example.test';
let fixture=false,browser,adminId;
async function request(path,token,body,status=200,headers={}){const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'}),...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});const value=await r.json();assert.equal(r.status,status,JSON.stringify(value));return value;}
const login=async(email,password)=>{const a=await request('/api/v1/admin/login',null,{email,password});tokens.push(a.access_token);return a.access_token;};
const list=(t,status)=>request('/api/v1/admin/management',t,undefined,status);
const change=(t,resource,target,version,values,status=200)=>request('/api/v1/admin/management/'+resource,t,{target,version,reason:'management integration fixture',values},status);
try{
 assert.equal((await db.query('SELECT (SELECT count(*) FROM orders)+(SELECT count(*) FROM management_audit_logs) n')).rows[0].n,'0');
 const superToken=await login('superadmin@example.com','Super#2026-test'),finance=await login('finance@example.com','Finance#2026-test');
 await list(null,401);await list(finance,403);await change(finance,'products',sku,0,{},403);
 const create={slug:sku.toLowerCase(),name:'Management test',price_satang:20000,stock:10,per_email_limit:null,per_order_limit:1,active:true};
 fixture=true;
 const p=(await change(superToken,'products',sku,0,create)).item;assert.equal(p.stock,10);
 await change(superToken,'products',sku,0,create,409);
 const update={name:'Management updated',price_satang:21000,stock_delta:5,active:true};
 const races=await Promise.all([0,1].map(async()=>{const r=await fetch(base+'/api/v1/admin/management/products',{method:'POST',headers:{Authorization:'Bearer '+superToken,'Content-Type':'application/json'},body:JSON.stringify({target:sku,version:1,reason:'race',values:update})});await r.text();return r.status;}));assert.deepEqual(races.sort(),[200,409]);
 let version=2;
 const stockRace=await Promise.all([change(superToken,'products',sku,version,{...update,stock_delta:5}),...Array.from({length:10},(_,i)=>request('/api/v1/orders',null,{email:i+'-'+email,game_uid:'MGMT-TEST',items:[{sku,quantity:1}],payment_method:'PROMPTPAY'},201,{'Idempotency-Key':randomUUID()}))]);
 version=stockRace[0].item.config_version;
 assert.equal((await db.query('SELECT stock FROM products WHERE sku=$1',[sku])).rows[0].stock,10);
 await change(superToken,'products',sku,version,{...update,stock_delta:-11},409);
 const voucher={kind:'percent',percent:10,cap_satang:1000,amount_satang:null,min_subtotal_satang:0,max_uses:2,per_email_limit:1,active:true};
 await change(superToken,'vouchers',code,0,voucher);
 const {max_uses:_a,per_email_limit:_b,...vEdit}=voucher;
 await change(superToken,'vouchers',code,1,{...vEdit,percent:12});
 await change(superToken,'vouchers',code,2,{...voucher,max_uses:1},400);
 const admin=(await change(superToken,'admins',email,0,{role:'support',active:true,password:'Management-test-123'})).item;adminId=admin.id;
 assert.ok(!('password_hash' in admin));const old=await login(email,'Management-test-123');await list(old,403);
 await change(superToken,'admins',adminId,1,{role:'viewer',active:true,password:'Management-test-456'});
 await request('/api/v1/admin/dashboard',old,undefined,401);
 await request('/api/v1/admin/login',null,{email,password:'Management-test-123'},401);
 const replacement=await login(email,'Management-test-456');await request('/api/v1/admin/dashboard',replacement);await list(replacement,403);
 const listing=await list(superToken);const self=listing.admins.find(x=>x.email==='superadmin@example.com');await change(superToken,'admins',self.id,self.config_version,{role:'viewer',active:true},409);
 assert.doesNotMatch(JSON.stringify(listing),/password_hash|Management-test-123|Management-test-456/);assert.ok(listing.audit.length>=7);await assert.rejects(db.query("UPDATE management_audit_logs SET reason='tampered' WHERE id=$1",[listing.audit[0].id]));
 console.log('PASS superadmin RBAC, create/edit product and voucher, stale version, stock race with ten real orders, password rotation/session revocation, append-only audit');
 browser=await chromium.launch({headless:true,...(process.env.P1_CHROMIUM_PATH?{executablePath:process.env.P1_CHROMIUM_PATH,args:['--no-sandbox']}:{})});
 const page=await browser.newPage({viewport:{width:320,height:900}});await page.goto(base+'/admin');await page.getByLabel('อีเมล',{exact:true}).fill('superadmin@example.com');await page.getByLabel('รหัสผ่าน',{exact:true}).fill('Super#2026-test');await page.getByRole('button',{name:'เข้าสู่ระบบ'}).click();
 await page.getByRole('heading',{name:'จัดการระบบ (Superadmin Management)'}).waitFor();await page.getByLabel('เลือกรายการ').selectOption(sku);await page.getByLabel('ราคา (สตางค์)',{exact:true}).fill('22000');await page.getByLabel('เหตุผลการเปลี่ยนแปลง').fill('browser price');await page.getByRole('button',{name:'ตรวจสอบการเปลี่ยนแปลง'}).click();await page.getByRole('button',{name:'ยืนยันบันทึกการจัดการ'}).click();await page.getByText('บันทึกสำเร็จ / Saved',{exact:true}).waitFor();
 assert.equal((await db.query('SELECT price_satang FROM products WHERE sku=$1',[sku])).rows[0].price_satang,22000);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.getByRole('button',{name:'ออกจากระบบ'}).click();
 console.log('PASS superadmin browser edit, two-step confirmation, audit and 320px');
 console.log('ALL MANAGEMENT CHECKS PASSED');
}finally{
 await browser?.close();
 if(fixture){await db.query('TRUNCATE management_audit_logs,orders,order_items,order_events,idempotency_keys CASCADE');await db.query('DELETE FROM products WHERE sku=$1',[sku]);await db.query('DELETE FROM vouchers WHERE code=$1',[code]);if(adminId){await db.query('DELETE FROM admin_sessions WHERE admin_id=$1',[adminId]);await db.query('DELETE FROM admin_users WHERE id=$1',[adminId]);}}
 for(const t of tokens)await db.query('DELETE FROM admin_sessions WHERE token_hash=$1',[createHash('sha256').update(t).digest('hex')]);
 await db.end();console.log('CLEANUP PASS');
}
