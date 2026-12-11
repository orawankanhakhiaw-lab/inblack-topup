import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {chromium} from 'playwright';
const require=createRequire(new URL('../../api/package.json',import.meta.url));
const {Pool}=require('pg');
const base=process.env.P0_TEST_BASE_URL??'http://localhost:8080', dbUrl=process.env.P0_TEST_DATABASE_URL;
if(process.env.P1_TEST_CONFIRM!=='DISPOSABLE_DATABASE'||!dbUrl)throw Error('Set P1_TEST_CONFIRM=DISPOSABLE_DATABASE and P0_TEST_DATABASE_URL');
for(const url of [base,dbUrl])assert.ok(['localhost','127.0.0.1','[::1]'].includes(new URL(url).hostname),'local disposable services only');
const db=new Pool({connectionString:dbUrl});
const baseline=async()=>(await db.query(`SELECT (SELECT count(*)::int FROM orders) orders,(SELECT count(*)::int FROM idempotency_keys) keys,(SELECT count(*)::int FROM mock_game.attempts) game,(SELECT count(*)::int FROM mock_pay.ledger) ledger,(SELECT count(*)::int FROM admin_audit_logs) audit,(SELECT stock FROM products WHERE sku='FLASH-SKIN-01') stock,(SELECT used_count FROM vouchers WHERE code='SAVE10') voucher`)).rows[0];
const empty={orders:0,keys:0,game:0,ledger:0,audit:0,stock:100,voucher:0};
let browser, safe=false, token;
const email=randomUUID()+'@example.test';
async function post(path,body,headers={}){const r=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});assert.ok(r.ok,await r.clone().text());return r.json();}
try{
 assert.deepEqual(await baseline(),empty);
 browser=await chromium.launch({headless:true,...(process.env.P1_CHROMIUM_PATH?{executablePath:process.env.P1_CHROMIUM_PATH,args:['--no-sandbox']}:{})});
 const page=await browser.newPage({viewport:{width:320,height:850}});
 const pageErrors=[];page.on('pageerror',e=>pageErrors.push(e.message));
 await page.addInitScript(()=>{window.__cspViolations=[];document.addEventListener('securitypolicyviolation',e=>window.__cspViolations.push(e.violatedDirective));});
 // Test parser-inserted inline script, not CDP evaluation (which can bypass CSP).
 const probe=await browser.newPage();
 await probe.addInitScript(()=>{window.__cspViolations=[];document.addEventListener('securitypolicyviolation',e=>window.__cspViolations.push(e.violatedDirective));});
 await probe.route(base+'/',async route=>{
  const response=await route.fetch();
  const body=(await response.text()).replace('</body>','<script>window.__unexpectedInlineScript=true</script></body>');
  await route.fulfill({response,body});
 });
 const landing=await probe.goto(base);assert.match(landing.headers()['content-security-policy'],/nonce-/);
 await probe.waitForFunction(()=>window.__cspViolations.some(v=>v.startsWith('script-src')));
 assert.equal(await probe.evaluate(()=>!!window.__unexpectedInlineScript),false);
 await probe.close();
 console.log('PASS browser enforces nonce CSP (untrusted inline script blocked)');
 await page.goto(base);
 await page.getByRole('heading',{name:'เลือกสินค้า'}).waitFor();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'320px overflow');
 await page.getByRole('link',{name:'1,000 Diamonds',exact:true}).click();
 await page.getByRole('heading',{name:'1,000 Diamonds',exact:true}).waitFor();
 await page.getByRole('link',{name:'กลับร้านค้า'}).click();
 await page.getByRole('button',{name:'เพิ่มลงตะกร้า 1,000 Diamonds',exact:true}).click();
 await page.getByRole('button',{name:'เพิ่ม DIAMOND-1000',exact:true}).click();
 await page.getByLabel('โค้ดส่วนลด (ถ้ามี)').fill('INVALID');
 await page.getByText('ไม่พบโค้ดส่วนลด',{exact:true}).waitFor();
 assert.ok(await page.getByRole('button',{name:'ยืนยันสั่งซื้อ'}).isDisabled());
 await page.getByLabel('โค้ดส่วนลด (ถ้ามี)').fill('save10');
 await page.getByLabel('โค้ดส่วนลด (ถ้ามี)').fill('SAVE10');
 await page.getByLabel('ช่องทางชำระเงิน').selectOption('CREDIT_CARD');
 await page.waitForFunction(()=>document.querySelector('[data-testid=total]')?.textContent==='฿669.80');
 const expected=await post('/api/v1/orders/quote',{items:[{sku:'DIAMOND-1000',quantity:2}],voucher_code:'SAVE10',payment_method:'CREDIT_CARD'});
 assert.equal(expected.total_satang,66980);
 console.log('PASS catalog, product details, 320px layout, quote exact to backend satang');
 await page.getByLabel('Game UID').fill('UID-123');
 await page.getByLabel('อีเมล',{exact:true}).fill(email);
 // Drop the first successful response after the server commits; retry must use same key/body.
 let firstKey, firstBody, intercepted=0;
 await page.route('**/api/v1/orders',async route=>{
  if(route.request().method()!=='POST'){await route.continue();return;}
  const req=route.request(),key=req.headers()['idempotency-key'],body=req.postData();
  if(intercepted++===0){firstKey=key;firstBody=body;const response=await route.fetch();assert.equal(response.status(),201);await route.abort('failed');}
  else{assert.equal(key,firstKey);assert.equal(body,firstBody);await route.continue();}
 });
 await page.getByRole('button',{name:'ยืนยันสั่งซื้อ'}).click();
 await page.getByRole('button',{name:'ส่งคำขอเดิมซ้ำ'}).click();
 await page.getByRole('heading',{name:'สร้างออเดอร์สำเร็จ'}).waitFor();
 const id=await page.locator('.payment .order-id').textContent();
 assert.equal((await baseline()).orders,1);assert.equal(intercepted,2);
 await page.getByText('เชื่อมต่อสด',{exact:true}).waitFor();
 await page.getByLabel('ผลการชำระจำลอง').selectOption('duplicate');
 await page.getByRole('button',{name:'จำลองชำระเงิน'}).click();
 await page.waitForFunction(()=>document.querySelector('[data-testid=order-status]')?.textContent==='เสร็จสิ้น',{},{timeout:60000});
 assert.equal((await db.query('SELECT paid_satang FROM orders WHERE id=$1',[id])).rows[0].paid_satang,expected.total_satang);
 console.log('PASS lost response retry creates one order, duplicate mock-pay, live SSE COMPLETED');
 const login=await post('/api/v1/admin/login',{email:'finance@example.com',password:'Finance#2026-test'});token=login.access_token;
 await post('/api/v1/admin/orders/'+id+'/refund',{amount_satang:expected.total_satang,reason:'storefront E2E test'},{Authorization:'Bearer '+token,'Idempotency-Key':randomUUID()});
 await page.waitForFunction(()=>document.querySelector('[data-testid=order-status]')?.textContent==='คืนเงินแล้ว',{},{timeout:60000});
 console.log('PASS admin refund API updates browser timeline live');
 await page.goto(base+'/track');
 assert.equal(await page.locator('meta[name=robots]').getAttribute('content'),'noindex, nofollow');
 await page.getByLabel('เลขออเดอร์').fill('ORD-2587965432159-458');
 await page.getByLabel('อีเมล').fill(email);
 await page.getByRole('button',{name:'ค้นหาออเดอร์'}).click();
 await page.getByText('เลขออเดอร์หรือ checksum ไม่ถูกต้อง').waitFor();
 await page.getByLabel('เลขออเดอร์').fill(id);
 await page.getByRole('button',{name:'ค้นหาออเดอร์'}).click();
 await page.waitForFunction(()=>document.querySelector('[data-testid=order-status]')?.textContent==='คืนเงินแล้ว');
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'tracking 320px overflow');
 assert.deepEqual(pageErrors,[]);assert.deepEqual(await page.evaluate(()=>window.__cspViolations),[]);
 console.log('PASS checksum, noindex, guest re-lookup and timeline at 320px');
 safe=true;
}finally{
 await browser?.close();
 try{
  if(safe){
   await db.query("BEGIN; TRUNCATE admin_audit_logs,mock_game.attempts,mock_pay.deliveries,mock_pay.ledger,fulfillment_dead_letters,fulfillment_jobs,payment_events,payment_refund_jobs,orders,order_items,order_events,idempotency_keys RESTART IDENTITY CASCADE; UPDATE products SET stock=100 WHERE sku='FLASH-SKIN-01'; UPDATE vouchers SET used_count=0; COMMIT;");
   assert.deepEqual(await baseline(),empty);console.log('CLEANUP PASS');
  }else console.error('Test failed; inspect database before cleanup. No automatic destructive cleanup.');
  if(token)await db.query("DELETE FROM admin_sessions WHERE token_hash=encode(digest($1,'sha256'),'hex')",[token]);
 }finally{await db.end();}
}
console.log('ALL STOREFRONT CHECKS PASSED');
