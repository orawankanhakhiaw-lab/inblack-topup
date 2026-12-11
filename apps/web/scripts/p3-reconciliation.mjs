import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createHash,randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
const require=createRequire(new URL('../../api/package.json',import.meta.url)),{Pool}=require('pg');
const base=process.env.P0_TEST_BASE_URL??'http://localhost:8080',url=process.env.P0_TEST_DATABASE_URL;
if(process.env.P3_TEST_CONFIRM!=='DISPOSABLE_DATABASE'||!url)throw Error('Run only on isolated disposable DB');
for(const u of [base,url])assert.ok(['localhost','127.0.0.1','[::1]'].includes(new URL(u).hostname));
const db=new Pool({connectionString:url}),tokens=[],email='recon-'+randomUUID()+'@example.test',id='ORD-2587965432159-229',unknown='ORD-1000000000000-'+String(1000000000000%997).padStart(3,'0'),date='2026-12-11T00:00:00Z';
const header='event_id,order_id,type,amount_satang,settled_at\n',row=(e,o,t,a)=>[e,o,t,a,date].join(',')+'\n',capture=row('recon-cap',id,'payment.succeeded',34900),refund=row('recon-ref',id,'payment.refunded',100);
let seeded=false,browser;
async function req(path,token,body,code=200,content='application/json'){const r=await fetch(base+'/api/v1/admin'+path,{method:body===undefined?'GET':'POST',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':content})},...(body===undefined?{}:{body:content==='application/json'?JSON.stringify(body):body})});const v=await r.json();assert.equal(r.status,code,path+' '+JSON.stringify(v));assert.match(r.headers.get('cache-control'),/no-store/);return v;}
const report=(token,body,code=200)=>req('/reconciliation',token,body,code,'text/csv');
try{
 assert.equal((await db.query('SELECT (SELECT count(*) FROM orders)+(SELECT count(*) FROM payment_events)+(SELECT count(*) FROM reconciliation_runs) n')).rows[0].n,'0');
 await db.query(`INSERT INTO orders(id,email,game_uid,status,payment_method,subtotal_satang,discount_satang,net_satang,fee_satang,total_satang,vat_satang,paid_satang,refunded_satang,expires_at) VALUES($1,$2,'RECON-TEST','COMPLETED','PROMPTPAY',34900,0,34900,0,34900,2283,34900,100,now())`,[id,email]);seeded=true;
 for(const [eid,type,amount,outcome] of [['recon-cap','payment.succeeded',34900,'PAID'],['recon-ref','payment.refunded',100,'PARTIAL_REFUND']])await db.query('INSERT INTO payment_events(event_id,order_id,type,amount_satang,currency,occurred_at,request_hash,outcome) VALUES($1,$2,$3,$4,\'THB\',$5,$6,$7)',[eid,id,type,amount,date,'fixture',outcome]);
 const roles={};for(const [role,password] of Object.entries({viewer:'Viewer#2026-test',support:'Support#2026-test',finance:'Finance#2026-test',superadmin:'Super#2026-test'})){const v=await req('/login',null,{email:role+'@example.com',password});roles[role]=v.access_token;tokens.push(v.access_token);}
 await report(null,header,401);await report(roles.viewer,header,403);await report(roles.support,header,403);await req('/reconciliation',roles.support,undefined,403);
 await report(roles.finance,header+'invalid',400);await req('/reconciliation',roles.finance,{},415);
 const same=await report(roles.finance,header+capture+refund);assert.equal(same.summary.balanced,true);assert.equal(same.summary.provider.paid_satang,34900);
 const bad=header+row('recon-cap',id,'payment.failed',35000)+capture+row('missing',unknown,'payment.succeeded',99);
 const diff=await report(roles.superadmin,bad);for(const k of ['MISSING_IN_SYSTEM','MISSING_IN_PROVIDER','AMOUNT_MISMATCH','STATUS_MISMATCH','DUPLICATE_PROVIDER_EVENT','BALANCE_MISMATCH'])assert.ok(diff.summary.counts[k]>0,k);
 assert.equal(diff.summary.balanced,false);
 const hist=await req('/reconciliation',roles.finance);assert.ok(hist.items.some(x=>x.run_id===same.run_id&&x.csv_sha256===createHash('sha256').update(header+capture+refund).digest('hex')));
 assert.deepEqual((await db.query('SELECT paid_satang,refunded_satang,status FROM orders WHERE id=$1',[id])).rows[0],{paid_satang:34900,refunded_satang:100,status:'COMPLETED'});
 assert.equal((await db.query('SELECT count(*)::int n FROM payment_events')).rows[0].n,2);
 console.log('PASS RBAC, strict CSV, balanced and six discrepancy categories, read-only monetary data, audit hash');
 browser=await chromium.launch({headless:true,...(process.env.P1_CHROMIUM_PATH?{executablePath:process.env.P1_CHROMIUM_PATH,args:['--no-sandbox']}:{})});
 const page=await browser.newPage({viewport:{width:320,height:900}});await page.goto(base+'/admin');
 await page.getByLabel('อีเมล').fill('finance@example.com');await page.getByLabel('รหัสผ่าน').fill('Finance#2026-test');await page.getByRole('button',{name:'เข้าสู่ระบบ'}).click();
 await page.getByRole('heading',{name:'ตรวจสอบยอดเงิน (Reconciliation)'}).waitFor();
 await page.getByLabel('Settlement CSV').setInputFiles({name:'settlement.csv',mimeType:'text/csv',buffer:Buffer.from(bad)});await page.getByRole('button',{name:'ตรวจสอบ CSV'}).click();
 await page.getByRole('heading',{name:'พบความคลาดเคลื่อน / Differences found'}).waitFor();await page.getByLabel('ประเภทความคลาดเคลื่อน').selectOption('MISSING_IN_SYSTEM');assert.ok(await page.getByText(unknown,{exact:false}).count());assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.getByRole('button',{name:'ออกจากระบบ'}).click();
 console.log('PASS finance CSV upload, filter, summary and 320px UI');
 console.log('ALL RECONCILIATION CHECKS PASSED');
}finally{
 await browser?.close();
 if(seeded){await db.query('DELETE FROM payment_events WHERE order_id=$1',[id]);await db.query('DELETE FROM orders WHERE id=$1 AND email=$2',[id,email]);await db.query('TRUNCATE reconciliation_runs');}
 for(const t of tokens)await db.query('DELETE FROM admin_sessions WHERE token_hash=$1',[createHash('sha256').update(t).digest('hex')]);
 await db.end();console.log('CLEANUP PASS');
}
