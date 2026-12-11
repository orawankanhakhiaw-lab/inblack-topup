import {orderTraceId} from '../http/trace.js';
import type {Pool,PoolClient} from 'pg';
import {buildTransition,type OrderStatus} from '../domain/order-status.js';
import {release,type Order} from '../payments/process-payment.js';
import {backoffMs,classify,MAX_ACTIVE_MS,MAX_ATTEMPTS,type ProviderObservation} from './policy.js';

type Job = {order_item_id:string;order_id:string;reference:string;state:'READY'|'DISPATCHING'|'SUCCEEDED'|'DEAD';attempts:number;provider_attempts_before:number;started_at:Date;next_attempt_at:Date;sku:string;quantity:number;game_uid:string};
type Log={info:(obj:object,msg:string)=>void;error:(obj:object,msg:string)=>void};
async function tx<T>(c:PoolClient,fn:()=>Promise<T>):Promise<T>{
 await c.query('BEGIN');try{const v=await fn();await c.query('COMMIT');return v;}catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}
}
async function change(c:PoolClient,o:Order,to:OrderStatus,reason:string){
 const t=buildTransition(o.status,to,{type:'system',id:'worker'},reason);
 await c.query('UPDATE orders SET status=$2,updated_at=now() WHERE id=$1',[o.id,to]);
 await c.query(`INSERT INTO order_events(order_id,seq,from_status,to_status,actor_type,actor_id,reason)
 SELECT $1,coalesce(max(seq),0)+1,$2,$3,$4,$5,$6 FROM order_events WHERE order_id=$1`,[o.id,t.from,t.to,t.actor.type,t.actor.id,t.reason]);
 o.status=to;
}
async function getOrder(c:PoolClient,id:string){
 return (await c.query<Order>('SELECT * FROM orders WHERE id=$1 FOR UPDATE',[id])).rows[0];
}
async function observe(url:string,ref:string):Promise<ProviderObservation|null>{
 try{
  const r=await fetch(url+'/topups/'+encodeURIComponent(ref),{signal:AbortSignal.timeout(2000)});
  if(r.status===404)return {attempts:0,successes:0};
  if(!r.ok)return null;
  const v=await r.json() as Record<string,unknown>;
  if(typeof v.attempts!=='number'||!Number.isSafeInteger(v.attempts)||v.attempts<0||typeof v.successes!=='number'||!Number.isSafeInteger(v.successes)||v.successes<0||v.successes>v.attempts)return null;
  return {attempts:v.attempts,successes:v.successes};
 }catch{return null;}
}
async function submit(url:string,j:Job):Promise<void>{
 try{
  const r=await fetch(url+'/topups',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({reference:j.reference,game_uid:j.game_uid,sku:j.sku,qty:j.quantity}),signal:AbortSignal.timeout(2000)});
  await r.arrayBuffer(); // Never infer success/failure from HTTP alone. GET is authoritative.
 }catch{/* ambiguous: reconcile before any repeat */}
}
async function defer(c:PoolClient,j:Job,reason:string,state:'READY'|'DISPATCHING',ms:number){
 await c.query("UPDATE fulfillment_jobs SET state=$2,last_error=$3,next_attempt_at=now()+($4::int*interval '1 millisecond'),updated_at=now() WHERE order_item_id=$1",[j.order_item_id,state,reason,ms]);
}
async function fail(c:PoolClient,j:Job,reason:string,uncertain:boolean){
 await tx(c,async()=>{
  const o=await getOrder(c,j.order_id);if(!o||o.status!=='IN_PROGRESS')return;
  await c.query("UPDATE fulfillment_jobs SET state='DEAD',last_error=$2,updated_at=now() WHERE order_item_id=$1",[j.order_item_id,reason]);
  await c.query('INSERT INTO fulfillment_dead_letters(order_item_id,order_id,reference,reason,uncertain) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',[j.order_item_id,j.order_id,j.reference,reason,uncertain]);
  // Don't send remaining lines after a terminal failure. Partial/uncertain delivery must not be fully refunded or released.
  const delivered=(await c.query("SELECT 1 FROM fulfillment_jobs WHERE order_id=$1 AND state IN ('SUCCEEDED','DISPATCHING')",[o.id])).rowCount;
  if(uncertain||delivered){
   await change(c,o,'NEEDS_REVIEW',reason);
  }else{
   await release(c,o);
   await change(c,o,'FAILED',reason);
   if(o.paid_satang>0)await c.query('INSERT INTO payment_refund_jobs(order_id,reference,amount_satang) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[o.id,'fulfillment:'+o.id,o.paid_satang]);
  }
  await c.query("UPDATE fulfillment_jobs SET state='DEAD',last_error='order halted',updated_at=now() WHERE order_id=$1 AND state='READY'",[o.id]);
 });
}
async function succeed(c:PoolClient,j:Job){
 await tx(c,async()=>{
  const o=await getOrder(c,j.order_id);if(!o||o.status!=='IN_PROGRESS')return;
  await c.query("UPDATE fulfillment_jobs SET state='SUCCEEDED',last_error=NULL,updated_at=now() WHERE order_item_id=$1",[j.order_item_id]);
  if(!(await c.query("SELECT 1 FROM fulfillment_jobs WHERE order_id=$1 AND state<>'SUCCEEDED' LIMIT 1",[o.id])).rowCount)await change(c,o,'COMPLETED','all game topups confirmed');
 });
}
// Work on one order using a PostgreSQL session advisory lock across HTTP; no open SQL transaction during HTTP.
export async function fulfillOne(db:Pool,url:string,log:Log,testPauseMs=0):Promise<boolean>{
 const c=await db.connect();let locked:string|undefined;let broken=false;
 try{
  const candidates=(await c.query<{id:string}>(`SELECT id FROM orders o WHERE status IN ('PAID','IN_QUEUE')
    OR (status='IN_PROGRESS' AND (SELECT j.next_attempt_at FROM fulfillment_jobs j JOIN order_items i ON i.id=j.order_item_id WHERE j.order_id=o.id AND j.state IN ('READY','DISPATCHING') ORDER BY i.sku COLLATE "C" LIMIT 1)<=now())
    ORDER BY updated_at,id LIMIT 20`)).rows;
  for(const row of candidates){
   if((await c.query<{ok:boolean}>('SELECT pg_try_advisory_lock(hashtextextended($1,0)) AS ok',['fulfill:'+row.id])).rows[0]?.ok){locked=row.id;break;}
  }
  if(!locked)return false;
  const id=locked;
  const j=await tx(c,async()=>{
   const o=await getOrder(c,id);
   if(!o||!['PAID','IN_QUEUE','IN_PROGRESS'].includes(o.status))return undefined;
   if(o.status==='PAID')await change(c,o,'IN_QUEUE','durably queued');
   if(o.status==='IN_QUEUE'){
    await c.query(`INSERT INTO fulfillment_jobs(order_item_id,order_id,reference)
      SELECT id,order_id,order_id||':'||sku FROM order_items WHERE order_id=$1 ON CONFLICT(order_item_id) DO NOTHING`,[id]);
    await change(c,o,'IN_PROGRESS','worker claimed order');
   }
   // Sequential per order: never start line 2 until line 1 is proven successful.
   return (await c.query<Job>(`SELECT j.*,i.sku,i.quantity,o.game_uid FROM fulfillment_jobs j
    JOIN order_items i ON i.id=j.order_item_id JOIN orders o ON o.id=j.order_id
    WHERE j.order_id=$1 AND j.state IN ('READY','DISPATCHING') ORDER BY i.sku COLLATE "C" LIMIT 1`,[id])).rows[0];
  });
  if(!j||j.next_attempt_at.getTime()>Date.now())return true;
  const trace_id=orderTraceId(j.order_id);
  log.info({trace_id},'fulfillment job processing');
  const obs=await observe(url,j.reference);
  const age=Date.now()-j.started_at.getTime();
  if(obs?.successes===1){await succeed(c,j);return true;}
  if(obs && obs.successes>1){await fail(c,j,'provider reported multiple successful topups',true);return true;}
  if(j.state==='DISPATCHING'){
   const decision=classify(obs,j.provider_attempts_before);
   if(decision==='DEFINITIVE_FAILURE'){
    if(j.attempts>=MAX_ATTEMPTS||age>=MAX_ACTIVE_MS)await fail(c,j,'game provider retries exhausted',false);
    else await defer(c,j,'provider confirmed failure','READY',backoffMs(j.attempts));
   }else if(age>=MAX_ACTIVE_MS)await fail(c,j,'ambiguous provider outcome; retry unsafe',true);
   else await defer(c,j,'awaiting definitive provider outcome','DISPATCHING',1500);
   return true;
  }
  // Only READY (no dispatch in flight) may initiate a new POST. Persist intent before network.
  if(!obs){
   if(age>=MAX_ACTIVE_MS)await fail(c,j,'provider unavailable; no safe observation',true);
   else await defer(c,j,'provider lookup unavailable','READY',1500);
   return true;
  }
  if(age>=MAX_ACTIVE_MS||j.attempts>=MAX_ATTEMPTS){await fail(c,j,'fulfillment deadline exceeded',false);return true;}
  await c.query("UPDATE fulfillment_jobs SET state='DISPATCHING',attempts=attempts+1,provider_attempts_before=$2,next_attempt_at=now(),updated_at=now() WHERE order_item_id=$1",[j.order_item_id,obs.attempts]);
  log.info({trace_id},'fulfillment dispatch persisted');
  await submit(url,j);
  // Test-only fault injection: preserve DISPATCHING long enough to kill the process.
  if(testPauseMs>0)await new Promise(resolve=>setTimeout(resolve,testPauseMs));
  // Recovery uses persisted DISPATCHING even if worker died after provider commit.
  const after=await observe(url,j.reference);
  const decision=classify(after,obs.attempts);
  if(decision==='SUCCEEDED')await succeed(c,j);
  else if(decision==='DEFINITIVE_FAILURE'){
   if(j.attempts+1>=MAX_ATTEMPTS)await fail(c,j,'game provider retries exhausted',false);
   else await defer(c,j,'provider confirmed failure','READY',backoffMs(j.attempts+1));
  }else await defer(c,j,'awaiting definitive provider outcome','DISPATCHING',1500);
  return true;
 }catch(err){broken=true;log.error({err,order_id:locked},'fulfillment error');throw err;}
 finally{
  if(locked&&!broken){try{await c.query('SELECT pg_advisory_unlock(hashtextextended($1,0))',['fulfill:'+locked]);}catch{broken=true;}}
  c.release(broken); // destroy a broken connection so session lock cannot leak
 }
}
export function startFulfillment(db:Pool,url:string,log:Log,guard:(fn:()=>Promise<void>)=>Promise<void>=fn=>fn(),testPauseMs=0){
 let active:Promise<void>|undefined;
 const timer=setInterval(()=>{
  if(active)return;
  active=guard(async()=>{await fulfillOne(db,url,log,testPauseMs);}).catch(err=>log.error({err},'worker tick failed')).finally(()=>{active=undefined;});
 },500);
 return async()=>{clearInterval(timer);await active;};
}
