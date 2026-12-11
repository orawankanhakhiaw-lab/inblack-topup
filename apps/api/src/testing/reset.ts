// Only registered in APP_ENV=test. Separate pool prevents a request holding
// the gate from exhausting the business pool while waiting for a transaction.
import {readFile} from 'node:fs/promises';
import type {FastifyInstance} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import type {Redis} from 'ioredis';
import {SEED_FILE} from '../db/seed.js';
import {HttpError} from '../http/problem.js';

// Same two-int advisory lock in API, worker and both simulators.
// Distinct key space from the existing bigint business advisory locks.
const KEY='184062901, 1';
export async function withResetGate<T>(pool:Pool, exclusive:boolean, busy:()=>T, work:(c:PoolClient)=>Promise<T>):Promise<T>{
 const c=await pool.connect();
 let held=false,broken=false;
 const suffix=exclusive?'':'_shared';
 try{
  try{held=(await c.query<{ok:boolean}>(`SELECT pg_try_advisory_lock${suffix}(${KEY}) AS ok`)).rows[0]?.ok===true;}catch(e){broken=true;throw e;}
  if(!held)return busy();
  return await work(c);
 }finally{
  if(held){try{
   const r=await c.query<{ok:boolean}>(`SELECT pg_advisory_unlock${suffix}(${KEY}) AS ok`);
   if(r.rows[0]?.ok!==true)broken=true;
  }catch{broken=true;}}
  c.release(broken);
 }
}
export const RESET_PATH='/api/v1/_test/reset';
// Every mutating API handler holds a shared gate until the handler settles.
// No gate on SSE or ordinary read-only GETs; no indefinite stream lock.
export function registerMutationGate(app:FastifyInstance,pool:Pool){
 app.addHook('onRoute',route=>{
  if(route.url===RESET_PATH)return;
  const methods=Array.isArray(route.method)?route.method:[route.method];
  if(!methods.some(m=>['POST','PUT','PATCH','DELETE'].includes(m)))return;
  const handler=route.handler;
  route.handler=async function(req,reply){
   return withResetGate(pool,false,()=>{throw new HttpError(503,'TEST_RESET_BUSY','test reset in progress; retry');},async()=>handler.call(this,req,reply));
  };
 });
}
// Explicit list: never truncate migration bookkeeping or unrelated schemas.
// Seed from scratch, including changed product configs and rotated admin passwords.
export const RESET_SQL=`TRUNCATE public.management_audit_logs,public.reconciliation_runs,public.admin_audit_logs,
 public.admin_sessions,public.customer_sessions,public.customer_otp,public.idempotency_keys,
 public.fulfillment_dead_letters,public.fulfillment_jobs,public.payment_events,public.payment_refund_jobs,public.receipt_jobs,
 public.order_events,public.order_items,public.orders,public.products,public.vouchers,public.admin_users,
 mock_game.attempts,mock_pay.deliveries,mock_pay.ledger RESTART IDENTITY`;
export async function resetData(c:PoolClient,redis:Pick<Redis,'flushdb'>,seed:string):Promise<void>{
 await c.query('BEGIN');
 try{
  await c.query("SET LOCAL lock_timeout = '5s'");
  await c.query(RESET_SQL);
  await c.query(seed);
  // Dedicated Redis DB in an isolated test project only. A Redis error rolls
  // SQL back; if SQL commit fails after Redis flush, tokens remain revoked.
  if(await redis.flushdb()!=='OK')throw Error('test Redis flush failed');
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}
}
export function registerTestReset(app:FastifyInstance,appEnv:string,pool:Pool,redis:Pick<Redis,'flushdb'>,loadSeed=()=>readFile(SEED_FILE,'utf8')){
 if(appEnv!=='test')return;
 app.post(RESET_PATH,async(req,reply)=>{
  // Local test runner uses direct HTTP. No browser cross-origin reset.
  if(req.headers.origin!==undefined||req.headers['sec-fetch-site']!==undefined)throw new HttpError(403,'TEST_RESET_BROWSER_DENIED','test reset is for local automation only');
  const seed=await loadSeed();
  const stop=Date.now()+5000;
  do{
   const result=await withResetGate(pool,true,()=>false,async c=>{await resetData(c,redis,seed);return true;});
   if(result)return {status:'reset',seeded:true};
   await new Promise(r=>setTimeout(r,100));
  }while(Date.now()<stop);
  reply.header('Retry-After','1');
  throw new HttpError(409,'TEST_RESET_BUSY','test operations in progress; retry when idle');
 });
}
