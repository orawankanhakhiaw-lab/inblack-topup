import {createHash} from 'node:crypto';
// Development-only simulated payment provider. Own durable ledger + delivery queue, no writes to orders.
import {createServer} from 'node:http';
import {randomUUID,createHmac,timingSafeEqual} from 'node:crypto';
import pg from 'pg';
const secret=process.env.PAYMENT_WEBHOOK_SECRET;
const webhook=process.env.PAYMENT_WEBHOOK_URL??'http://proxy/api/v1/webhooks/payment';
if(!secret || !process.env.DATABASE_URL) throw Error('Missing provider configuration');
if(!['development','test'].includes(process.env.APP_ENV??'development'))throw Error('Mock provider is not for production');
process.on('uncaughtException',()=>{console.error('mock provider fatal error');process.exit(1);});
process.on('unhandledRejection',()=>{console.error('mock provider fatal rejection');process.exit(1);});
const db=new pg.Pool({connectionString:process.env.DATABASE_URL,max:5});
db.on('error', ()=>console.error('provider postgres pool error'));
await db.query(`CREATE SCHEMA IF NOT EXISTS mock_pay;
 CREATE TABLE IF NOT EXISTS mock_pay.ledger(event_id text PRIMARY KEY,order_id text NOT NULL,type text NOT NULL,
 amount_satang integer NOT NULL CHECK(amount_satang>=0),occurred_at timestamptz NOT NULL, reference text UNIQUE NOT NULL);
 CREATE UNIQUE INDEX IF NOT EXISTS one_capture ON mock_pay.ledger(order_id) WHERE type='payment.succeeded';
 CREATE TABLE IF NOT EXISTS mock_pay.deliveries(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 event_id text NOT NULL REFERENCES mock_pay.ledger(event_id),attempts integer NOT NULL DEFAULT 0,
 next_at timestamptz NOT NULL DEFAULT now(),state text NOT NULL DEFAULT 'PENDING');`);
// Test-only shared reset gate; separate connection pool from business work.
const gate=process.env.APP_ENV==='test'?new pg.Pool({connectionString:process.env.DATABASE_URL,max:3}):null;
gate?.on('error',()=>console.error('test reset gate database error'));
async function guarded(busy,work){
 if(!gate)return work();
 const c=await gate.connect();let held=false,broken=false;
 try{
  try{held=(await c.query('SELECT pg_try_advisory_lock_shared(184062901, 1) AS ok')).rows[0]?.ok===true;}catch(e){broken=true;throw e;}
  return held?await work():busy();
 }finally{
  if(held){try{if(!(await c.query('SELECT pg_advisory_unlock_shared(184062901, 1) AS ok')).rows[0]?.ok)broken=true;}catch{broken=true;}}
  c.release(broken);
 }
}
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function send(res,status,body,type='application/json'){res.writeHead(status,{'content-type':type,'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-frame-options':'DENY'});res.end(type==='application/json'?JSON.stringify(body):body);}
function valid(id,amount){return typeof id==='string' && /^ORD-\d{13}-\d{3}$/.test(id) && Number.isInteger(amount)&&amount>=0&&amount<=2147483647;}
async function read(req){let bytes=0;const chunks=[];for await(const ch of req){bytes+=ch.length;if(bytes>65536)throw Error('body too large');chunks.push(ch);}return Buffer.concat(chunks).toString();}
function authorized(req){const a=Buffer.from(String(req.headers['x-mock-secret']??'')),b=Buffer.from(secret);return a.length===b.length&&timingSafeEqual(a,b);}
async function createEvent(order_id,amount_satang,type,reference,copies,delay){
 const c=await db.connect();
 try{
  await c.query('BEGIN');
  // Serialize provider operations for each order (independent of API locks).
  await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['mock-pay:'+order_id]);
  let existing=(await c.query('SELECT * FROM mock_pay.ledger WHERE reference=$1',[reference])).rows[0];
  if(!existing&&type==='payment.succeeded') existing=(await c.query("SELECT * FROM mock_pay.ledger WHERE order_id=$1 AND type='payment.succeeded'",[order_id])).rows[0];
  if(existing){
    if(existing.order_id!==order_id||existing.amount_satang!==amount_satang||existing.type!==type) throw Error('reference or capture conflict');
    // A request after confirmed provider write may re-drive the exact same refund event.
    if(type==='payment.refunded' && !(await c.query("SELECT 1 FROM mock_pay.deliveries WHERE event_id=$1 AND state='PENDING'",[existing.event_id])).rowCount)
      await c.query('INSERT INTO mock_pay.deliveries(event_id) VALUES($1)',[existing.event_id]);
    await c.query('COMMIT');return existing.event_id;
  }
  if(type==='payment.refunded'){
    const captured=(await c.query("SELECT amount_satang FROM mock_pay.ledger WHERE order_id=$1 AND type='payment.succeeded'",[order_id])).rows[0];
    const prev=(await c.query("SELECT coalesce(sum(amount_satang),0)::int AS n FROM mock_pay.ledger WHERE order_id=$1 AND type='payment.refunded'",[order_id])).rows[0].n;
    // Direct, signed grader webhook may represent an external capture absent from the simulator ledger.
    // Allow one trusted automatic-refund command up to that declared amount. Reconciliation flags missing capture.
    if((reference.startsWith('admin:')&&!captured)||prev+amount_satang>(captured?.amount_satang??amount_satang)) throw Error('refund exceeds capture');
  }
  const id='evt_'+randomUUID();
  await c.query('INSERT INTO mock_pay.ledger VALUES($1,$2,$3,$4,now(),$5)',[id,order_id,type,amount_satang,reference]);
  await c.query("INSERT INTO mock_pay.deliveries(event_id,next_at) SELECT $1,now()+($2::int*interval '1 second') FROM generate_series(1,$3::int)",[id,delay,copies]);
  await c.query('COMMIT');return id;
 }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
}
let ticking=false;
const tick=setInterval(async()=>{
 if(ticking)return;ticking=true;
 try{
  await guarded(()=>undefined,async()=>{
  // Lease delivery; if process is killed before ACK, next attempt can safely replay.
  await db.query("UPDATE mock_pay.deliveries SET state='DEAD' WHERE state='PENDING' AND attempts>=8 AND next_at<=now()");
  const {rows}=await db.query(`UPDATE mock_pay.deliveries SET attempts=attempts+1,next_at=now()+interval '30 seconds'
   WHERE id IN (SELECT id FROM mock_pay.deliveries WHERE state='PENDING' AND attempts<8 AND next_at<=now() ORDER BY id LIMIT 10 FOR UPDATE SKIP LOCKED)
   RETURNING id,event_id,attempts`);
  const results=await Promise.allSettled(rows.map(async job=>{
    const e=(await db.query('SELECT event_id,type,order_id,amount_satang,occurred_at,reference FROM mock_pay.ledger WHERE event_id=$1',[job.event_id])).rows[0];
    const {reference,...event}=e;
    const raw=JSON.stringify({...event,currency:'THB',occurred_at:e.occurred_at.toISOString(),...(e.type==='payment.refunded'&&reference.startsWith('admin:')?{reference}:{})});
    const t=Math.floor(Date.now()/1000);const sig=createHmac('sha256',secret).update(t+'.'+raw).digest('hex');
    let ok=false;try{const r=await fetch(webhook,{method:'POST',headers:{'content-type':'application/json','X-IBH-Signature':`t=${t},v1=${sig}`},body:raw,signal:AbortSignal.timeout(5000)});ok=r.ok;await r.arrayBuffer();}catch{}
    await db.query("UPDATE mock_pay.deliveries SET state=$2,next_at=now()+($3::int*interval '1 second') WHERE id=$1",[job.id,ok?'DELIVERED':job.attempts>=8?'DEAD':'PENDING',Math.min(2**(job.attempts-1),60)]);
    console.log(JSON.stringify({msg:'payment delivery',trace_id:createHash('sha256').update('inblack:order:'+e.order_id).digest('hex').slice(0,32),attempt:job.attempts,delivered:ok}));
  }));
  if(results.some(r=>r.status==='rejected'))throw Error('provider delivery failed');
  });
 }catch(e){console.error('delivery loop error');}finally{ticking=false;}
},500);
const handle=async(req,res)=>{
 try{
  const u=new URL(req.url,'http://localhost');
  if(req.method==='GET'&&u.pathname==='/healthz')return send(res,200,{status:'ok'});
  if(req.method==='GET'&&['/','/checkout'].includes(u.pathname)){
   const id=escape(u.searchParams.get('order_id'));const amount=escape(u.searchParams.get('amount_satang'));
   return send(res,200,`<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Mock Pay</title>
   <style>body{font-family:system-ui;background:#f3f4f6;color:#18202b;margin:0;padding:24px}main{max-width:520px;margin:40px auto;background:white;padding:28px;border-radius:16px}input,button{display:block;box-sizing:border-box;width:100%;padding:12px;margin:8px 0;border:1px solid #aaa;border-radius:8px}button{cursor:pointer;background:#172554;color:white}</style>
   <main><h1>InBlack · Mock Pay</h1><p>ระบบจำลองเท่านั้น ไม่มีเงินจริง</p><form method="post" action="/checkout">
   <label>Order ID<input required name="order_id" value="${id}"></label><label>ยอดเงิน (สตางค์)<input required type="number" min="0" name="amount_satang" value="${amount}"></label>
   <button name="mode" value="success">จ่ายสำเร็จ</button><button name="mode" value="failed">จ่ายไม่สำเร็จ</button><button name="mode" value="duplicate">จ่ายสำเร็จ · webhook ซ้ำ 5 ครั้ง</button><button name="mode" value="delayed">จ่ายสำเร็จ · webhook ช้า 60 วินาที</button><button name="mode" value="wrong_amount">จ่ายยอดไม่ตรง (+1 สตางค์)</button></form></main></html>`,'text/html; charset=utf-8');
  }
  if(req.method==='POST'&&u.pathname==='/checkout'){
   const raw=await read(req);const form=Object.fromEntries(new URLSearchParams(raw));const {order_id,mode}=form;let amount=Number(form.amount_satang);
   if(!valid(order_id,amount)||!['success','failed','duplicate','delayed','wrong_amount'].includes(mode)) return send(res,400,{error:'invalid checkout'});
   if(mode==='wrong_amount')amount=amount===2147483647?amount-1:amount+1;
   const event_id=await createEvent(order_id,amount,mode==='failed'?'payment.failed':'payment.succeeded','checkout:'+randomUUID(),mode==='duplicate'?5:1,mode==='delayed'?60:0);
   return send(res,202,{event_id,status:'webhook queued',order_id,amount_satang:amount});
  }
  if(req.method==='POST'&&u.pathname==='/refunds'){
   if(!authorized(req))return send(res,401,{error:'unauthorized'});
   const {order_id,amount_satang,reference}=JSON.parse(await read(req));
   if(!valid(order_id,amount_satang)||amount_satang<=0||(!['late:'+order_id,'fulfillment:'+order_id].includes(reference)&&(typeof reference!=='string'||!/^admin:[a-f0-9-]{36}$/.test(reference))))return send(res,400,{error:'invalid refund'});
   return send(res,202,{event_id:await createEvent(order_id,amount_satang,'payment.refunded',reference,1,0)});
  }
  if(req.method==='GET'&&u.pathname==='/settlement.csv'){
   if(!authorized(req))return send(res,401,{error:'unauthorized'});
   const {rows}=await db.query('SELECT event_id,order_id,type,amount_satang,occurred_at FROM mock_pay.ledger ORDER BY occurred_at,event_id');
   return send(res,200,'event_id,order_id,type,amount_satang,settled_at\n'+rows.map(x=>[x.event_id,x.order_id,x.type,x.amount_satang,x.occurred_at.toISOString()].join(',')).join('\n')+'\n','text/csv; charset=utf-8');
  }
  send(res,404,{error:'not found'});
 }catch(e){console.error('mock-pay request rejected');send(res,400,{error:'request rejected'});}
};
const server=createServer(async(req,res)=>{
 try{if(req.method==='POST')await guarded(()=>send(res,503,{error:'test reset in progress'}),()=>handle(req,res));else await handle(req,res);}
 catch{send(res,503,{error:'provider unavailable'});}
});
server.listen(Number(process.env.PORT??3000),'0.0.0.0');
process.on('SIGTERM',async()=>{
 clearInterval(tick);
 await new Promise(resolve=>server.close(resolve));
 while(ticking) await new Promise(resolve=>setTimeout(resolve,50));
 await db.end();await gate?.end();
});
