import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';
const base=process.env.P0_TEST_BASE_URL??'http://localhost:8080',url=process.env.P0_TEST_DATABASE_URL;
if(process.env.P3_TEST_CONFIRM!=='DISPOSABLE_DATABASE'||!url)throw Error('Set P3_TEST_CONFIRM=DISPOSABLE_DATABASE; use isolated, empty test database with worker disabled.');
for(const u of [base,url])assert.ok(['localhost','127.0.0.1','[::1]'].includes(new URL(u).hostname),'local only');
const db=new pg.Pool({connectionString:url}),tag='p3-'+randomUUID(),tokens=[];
const id=n=>'ORD-'+String(n).padStart(13,'0')+'-'+String(n%997).padStart(3,'0');
const retryKey=randomUUID(),prefix=tag+'@example.test',origin='/api/v1/admin';
const creds={viewer:'Viewer#2026-test',support:'Support#2026-test',finance:'Finance#2026-test',superadmin:'Super#2026-test'};
async function req(path,token,body,key,status=200){const r=await fetch(base+origin+path,{method:body===undefined?'GET':'POST',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'content-type':'application/json'}),...(key?{'Idempotency-Key':key}:{})},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(20000)});const v=await r.json();assert.equal(r.status,status,path+' '+JSON.stringify(v));assert.match(r.headers.get('cache-control'),/no-store/);return v;}
let seeded=false;
try{
 assert.equal((await db.query('SELECT count(*)::int n FROM orders')).rows[0].n,0,'only empty disposable DB');
 // Synthetic expired fixtures: no stock/voucher/reservation, no provider money, never active.
 await db.query(`INSERT INTO orders(id,email,game_uid,status,payment_method,subtotal_satang,discount_satang,net_satang,fee_satang,total_satang,vat_satang,expires_at,created_at,updated_at)
 SELECT 'ORD-'||lpad((7000000000000+n)::text,13,'0')||'-'||lpad(((7000000000000+n)%997)::text,3,'0'),$1,'BENCH-'||n,
 CASE WHEN n%2=0 THEN 'EXPIRED' ELSE 'PAYMENT_FAILED' END,'PROMPTPAY',34900,0,34900,0,34900,2283,now()-interval '1 day',now()-interval '2 days'-(n/10)*interval '1 microsecond',now()-interval '1 day' FROM generate_series(1,100000) n`,[prefix]);seeded=true;await db.query('ANALYZE orders');
 await req('/orders',undefined,undefined,undefined,401);
 const roles={};for(const [role,password] of Object.entries(creds)){const v=await req('/login',undefined,{email:role+'@example.com',password});assert.equal(v.role,role);roles[role]=v.access_token;tokens.push(v.access_token);}
 const viewer=roles.viewer,support=roles.support;
 const first=await req('/orders?limit=25&status=EXPIRED',viewer);
 assert.equal(first.items.length,25);assert.ok(first.items.every(x=>x.email!==prefix&&x.game_uid.startsWith('***')));
 await req('/orders?q='+encodeURIComponent(prefix),viewer,undefined,undefined,403);
 const own=await req('/orders?q='+encodeURIComponent(prefix)+'&limit=3',support);assert.equal(own.items[0].email,prefix);
 await req('/orders?cursor=bad',support,undefined,undefined,400);
 await req('/orders?status=EXPIRED&from=2026-02-30',support,undefined,undefined,400);
 const order=first.items[0].id;
 const view=await req('/orders/'+order,viewer);assert.notEqual(view.email,prefix);assert.notEqual(view.game_uid,own.items[0].game_uid);
 await req('/audit-logs',viewer,undefined,undefined,403);await req('/audit-logs',support);
 await req('/orders/'+order+'/refund',support,{amount_satang:1,reason:'test'},randomUUID(),403);
 await req('/orders/'+order+'/retry-fulfillment',viewer,{reason:'test'},randomUUID(),403);
 await req('/orders/'+order+'/retry-fulfillment',support,{reason:'test'},retryKey,409);
 await req('/dashboard',viewer);
 console.log('PASS authorization, four roles, PII masking, search, input validation, unsafe retry and refund denied');
 // Equal timestamps exercise ID tie break; new order inserted above cursor cannot shift next page.
 const expected=(await db.query("SELECT id FROM orders WHERE status='EXPIRED' ORDER BY created_at DESC,id DESC LIMIT 50")).rows.map(x=>x.id);
 assert.deepEqual(first.items.map(x=>x.id),expected.slice(0,25));
 await db.query(`INSERT INTO orders(id,email,game_uid,status,payment_method,subtotal_satang,discount_satang,net_satang,fee_satang,total_satang,vat_satang,expires_at)
 VALUES($1,$2,'NEW-BENCH','EXPIRED','PROMPTPAY',34900,0,34900,0,34900,2283,now())`,[id(7000000100001),prefix]);
 const second=await req('/orders?limit=25&status=EXPIRED&cursor='+encodeURIComponent(first.next_cursor),viewer);
 assert.deepEqual(second.items.map(x=>x.id),expected.slice(25));
 await req('/orders?status=FAILED&cursor='+encodeURIComponent(first.next_cursor),viewer,undefined,undefined,400);
 console.log('PASS keyset cursor: exact microseconds and ID tie-break; insert between pages causes no duplicate or skip');
 const times=[];for(let i=0;i<60;i++){const t=performance.now();await req('/orders?status=EXPIRED&limit=50',support);times.push(performance.now()-t);}
 times.sort((a,b)=>a-b);const p95=times[Math.ceil(times.length*.95)-1];console.log('100,000 rows; 60 sequential filtered HTTP requests; p95='+p95.toFixed(2)+'ms');assert.ok(p95<200,'target p95 <200ms');
 await req('/logout',viewer,{});await req('/orders',viewer,undefined,undefined,401);
 console.log('PASS logout revocation');
 console.log('ALL ADMIN API AND LOAD CHECKS PASSED');
}finally{
 if(seeded){await db.query('DELETE FROM idempotency_keys WHERE idem_key=$1',[retryKey]);await db.query('DELETE FROM orders WHERE email=$1',[prefix]);}
 for(const token of tokens)await db.query('DELETE FROM admin_sessions WHERE token_hash=$1',[createHash('sha256').update(token).digest('hex')]);
 await db.end();console.log('CLEANUP PASS: synthetic fixtures and test sessions removed');
}
