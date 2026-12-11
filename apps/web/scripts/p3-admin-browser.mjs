import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=process.env.P0_TEST_BASE_URL??'http://localhost:8080';
const browser=await chromium.launch({headless:true,...(process.env.P1_CHROMIUM_PATH?{executablePath:process.env.P1_CHROMIUM_PATH,args:['--no-sandbox']}:{})});
try{
 const page=await browser.newPage({viewport:{width:320,height:850}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 const r=await page.goto(base+'/admin');assert.equal(r.status(),200);assert.match(r.headers()['content-security-policy'],/nonce-/);
 assert.equal(await page.locator('meta[name=robots]').getAttribute('content'),'noindex, nofollow');
 await page.getByRole('heading',{name:'Admin Login'}).waitFor();
 for(const [role,password] of [['viewer','Viewer#2026-test'],['finance','Finance#2026-test']]){
  await page.getByLabel('อีเมล').fill(role+'@example.com');await page.getByLabel('รหัสผ่าน').fill(password);await page.getByRole('button',{name:'เข้าสู่ระบบ'}).click();
  await page.getByRole('heading',{name:'Admin Dashboard'}).waitFor();
  await page.getByRole('heading',{name:'รายการออเดอร์'}).waitFor();
  await page.waitForFunction(()=>document.querySelector('.admin-stats strong')?.textContent!=='—');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'320px overflow');
  await page.getByRole('button',{name:'ออกจากระบบ'}).click();await page.getByRole('heading',{name:'Admin Login'}).waitFor();
 }
 assert.deepEqual(errors,[]);console.log('PASS admin noindex, authenticated dashboard and logout, 320px, browser errors absent');
}finally{await browser.close();}
