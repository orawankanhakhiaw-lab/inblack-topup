import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {chromium} from 'playwright';
const require=createRequire(new URL('../../api/package.json',import.meta.url));const {Pool}=require('pg');
const base=process.env.P0_TEST_BASE_URL??'http://localhost:8080',mail=process.env.P0_TEST_MAILPIT_URL??'http://localhost:8025',dbUrl=process.env.P0_TEST_DATABASE_URL;
if(process.env.P2_TEST_CONFIRM!=='DISPOSABLE_DATABASE'||!dbUrl)throw Error('Set P2_TEST_CONFIRM=DISPOSABLE_DATABASE and P0_TEST_DATABASE_URL');
for(const u of [base,mail,dbUrl])assert.ok(['localhost','127.0.0.1','[::1]'].includes(new URL(u).hostname));
const db=new Pool({connectionString:dbUrl}),suffix=randomUUID(),a='otp-a-'+suffix+'@example.test',b='otp-b-'+suffix+'@example.test',c='otp-c-'+suffix+'@example.test',d='otp-d-'+suffix+'@example.test';
const auth='/api/v1/auth/',sleep=ms=>new Promise(r=>setTimeout(r,ms));
const req=(path,opts={})=>fetch(base+path,{...opts,signal:AbortSignal.timeout(20000)});
const post=(path,data,headers={})=>req(path,{method:'POST',headers:{'Content-Type':'application/json',Origin:base,...headers},body:JSON.stringify(data)});
async function code(email){
 for(let i=0;i<30;i++){
  const r=await fetch(mail+'/api/v1/messages');assert.ok(r.ok);
  const m=(await r.json()).messages.find(m=>m.To?.some(t=>t.Address===email)&&m.Subject==='InBlack login code');
  if(m){const detail=await (await fetch(mail+'/api/v1/message/'+m.ID)).json();const match=detail.Text?.match(/login code: (\d{6})/);assert.ok(match,'OTP absent from SMTP text');return match[1];}
  await sleep(300);
 }throw Error('No email captured');
}
async function send(email){assert.equal((await post(auth+'otp/request',{email})).status,200);return code(email);}
const verify=(email,code)=>post(auth+'otp/verify',{email,code});
let browser,clean=false;
try{
 assert.equal((await db.query('SELECT count(*)::int AS n FROM orders')).rows[0].n,0,'use empty disposable DB');
 const create=async email=>{const r=await post('/api/v1/orders',{email,items:[{sku:'DIAMOND-1000',quantity:1}],game_uid:'OTP-1234',payment_method:'PROMPTPAY'},{'Idempotency-Key':randomUUID()});assert.equal(r.status,201);return (await r.json()).order_id;};
 const own=await create(a),other=await create(b);
 assert.equal((await post(auth+'otp/request',{email:a},{Origin:'https://evil.test'})).status,403);
 const otp=await send(a);
 assert.equal((await post(auth+'otp/request',{email:a})).status,429);
 const digest=(await db.query('SELECT digest FROM customer_otp WHERE email=$1',[a])).rows[0].digest;assert.match(digest,/^[0-9a-f]{64}$/);assert.notEqual(digest,otp);
 const replies=await Promise.all(Array.from({length:5},()=>verify(a,otp)));
 assert.equal(replies.filter(r=>r.status===200).length,1);
 const success=replies.find(r=>r.status===200),set=success.headers.get('set-cookie');assert.match(set,/HttpOnly; Secure; SameSite=Strict/);
 assert.equal((await success.json()).authenticated,true);
 const cookie=set.split(';')[0],headers={Cookie:cookie};
 assert.equal((await req('/api/v1/orders/'+own,{headers})).status,200);
 assert.equal((await req('/api/v1/orders/'+other,{headers})).status,404);
 assert.equal((await req('/api/v1/orders/'+other+'/events',{headers})).status,404);
 const stream=await req('/api/v1/orders/'+own+'/events',{headers});assert.equal(stream.status,200);await stream.body.cancel();
 const session=await (await req(auth+'session',{headers})).json();
 assert.equal(session.email,a);
 assert.equal((await post(auth+'logout',{},headers)).status,403);
 assert.equal((await post(auth+'logout',{}, {...headers,'X-CSRF-Token':session.csrf_token,Origin:'https://evil.test'})).status,403);
 assert.equal((await post(auth+'logout',{}, {...headers,'X-CSRF-Token':session.csrf_token})).status,200);
 assert.equal((await req(auth+'session',{headers})).status,401);
 assert.equal((await req('/api/v1/orders/'+own,{headers})).status,404);
 console.log('PASS SMTP, hashed OTP, concurrent one-time use, secure cookie, IDOR, SSE auth, CSRF, logout revocation');
 const expired=await send(c);
 await db.query("UPDATE customer_otp SET expires_at=now()-interval '1 second' WHERE email=$1",[c]);
 assert.equal((await verify(c,expired)).status,401);
 const bad=await send(d),wrong=bad==='000000'?'000001':'000000';
 for(let i=0;i<4;i++)assert.equal((await verify(d,wrong)).status,401);
 const blocked=await verify(d,wrong);assert.equal(blocked.status,429);assert.equal(blocked.headers.get('retry-after'),'900');
 assert.equal((await verify(d,bad)).status,429);
 assert.equal((await post(auth+'otp/request',{email:d})).status,429);
 await db.query("UPDATE customer_otp SET locked_until=now()-interval '1 second',sent_at=now()-interval '61 seconds' WHERE email=$1",[d]);
 assert.equal((await post(auth+'otp/request',{email:d})).status,200);
 console.log('PASS 5-minute expiration, five failures lock 15 minutes, resend cannot bypass, unlock');
 browser=await chromium.launch({headless:true,...process.env.P1_CHROMIUM_PATH?{executablePath:process.env.P1_CHROMIUM_PATH}:{},args:['--no-sandbox']});
 const page=await browser.newPage({viewport:{width:320,height:800}});const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'/my-orders');assert.equal(await page.locator('meta[name=robots]').getAttribute('content'),'noindex, nofollow');
 await page.getByLabel('อีเมล').fill(b);await page.getByRole('button',{name:'ส่งรหัส OTP',exact:true}).click();
 await page.getByLabel('รหัส OTP 6 หลัก').fill(await code(b));await page.getByRole('button',{name:'ยืนยันรหัส OTP'}).click();
 await page.getByText(other,{exact:true}).waitFor();assert.equal(await page.getByText(own,{exact:true}).count(),0);
 const cookies=await page.context().cookies();assert.ok(cookies.some(c=>c.name==='__Host-inblack_customer'&&c.httpOnly&&c.secure&&c.sameSite==='Strict'));
 await page.getByRole('button',{name:'ดูรายละเอียด'}).click();await page.getByText('เชื่อมต่อสด',{exact:true}).waitFor();
 await db.query("UPDATE orders SET expires_at=now()-interval '1 second' WHERE id=$1",[other]);
 await page.waitForFunction(()=>document.querySelector('[data-testid=order-status]')?.textContent==='หมดอายุ',{},{timeout:20000});
 await page.getByRole('button',{name:'ที่ผ่านมา',exact:true}).click();await page.getByText(other,{exact:true}).waitFor();
 await page.getByRole('button',{name:'ปัจจุบัน',exact:true}).click();await page.getByText('ไม่มีออเดอร์ในกลุ่มนี้').waitFor();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'320px overflow');
 await page.reload();await page.getByRole('button',{name:'ออกจากระบบ'}).waitFor();await page.getByRole('button',{name:'ออกจากระบบ'}).click();await page.getByRole('button',{name:'ส่งรหัส OTP',exact:true}).waitFor();assert.deepEqual(errors,[]);
 console.log('PASS browser OTP login, own list, tabs, live details, 320px, reload and logout');
 clean=true;
}finally{
 await browser?.close();
 try{if(clean){await db.query('TRUNCATE orders,order_items,order_events,idempotency_keys RESTART IDENTITY CASCADE');await db.query('DELETE FROM customer_sessions WHERE email=ANY($1)',[[a,b,c,d]]);await db.query('DELETE FROM customer_otp WHERE email=ANY($1)',[[a,b,c,d]]);console.log('CLEANUP PASS');}else console.error('Inspect test data before cleanup; no automatic destructive cleanup.');}finally{await db.end();}
}
console.log('ALL OTP AND MY ORDERS CHECKS PASSED');
