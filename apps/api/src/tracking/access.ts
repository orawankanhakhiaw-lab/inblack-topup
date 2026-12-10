import {customerSession} from '../customer/session.js';
import {createHash,randomBytes,randomInt} from 'node:crypto';
import type {Pool} from 'pg';
import type {Redis} from 'ioredis';
import {HttpError} from '../http/problem.js';
import {isValidOrderId} from '../domain/order-number.js';

export type TrackingRedis = Pick<Redis,'get'|'set'|'eval'>;
export const TRACK_TOKEN_SECONDS=900;
export const trackingHash=(value:string)=>createHash('sha256').update(value).digest('hex');
export const normalizeOrderId=(value:string)=>value.trim().toUpperCase();
export const normalizeEmail=(value:string)=>value.trim().toLowerCase();
export const notFound=()=>new HttpError(404,'ORDER_NOT_FOUND','order not found');
const unavailable=()=>new HttpError(503,'TRACKING_UNAVAILABLE','tracking temporarily unavailable');
export const trackingTokenKey=(token:string)=>'tracking:token:'+trackingHash(token);
export const rateKey=(scope:'ip'|'order',value:string)=>'tracking:rate:'+scope+':'+trackingHash(value);

// Sliding 60-second window. Redis server time and one atomic operation across replicas.
// IP attempts count even if the order's own limit rejects the request; rejected IP
// attempts do not extend the lock. No raw email/IP/order credentials in Redis keys.
export const RATE_SCRIPT=`
local t=redis.call('TIME')
local now=tonumber(t[1])*1000+math.floor(tonumber(t[2])/1000)
local cut=now-60000
for i=1,2 do redis.call('ZREMRANGEBYSCORE',KEYS[i],'-inf',cut) end
local function wait(key,limit)
 if redis.call('ZCARD',key)<limit then return 0 end
 local oldest=redis.call('ZRANGE',key,0,0,'WITHSCORES')
 return math.max(1,math.ceil((tonumber(oldest[2])+60000-now)/1000))
end
local ipWait=wait(KEYS[1],10)
local orderWait=wait(KEYS[2],5)
if ipWait>0 then return math.max(ipWait,orderWait) end
redis.call('ZADD',KEYS[1],now,ARGV[1])
redis.call('PEXPIRE',KEYS[1],60000)
if orderWait>0 then return orderWait end
redis.call('ZADD',KEYS[2],now,ARGV[1])
redis.call('PEXPIRE',KEYS[2],60000)
return 0
`;
export async function consumeTrackingAttempt(redis:TrackingRedis,ip:string,id:string):Promise<number>{
 try{
  const result=await redis.eval(RATE_SCRIPT,2,rateKey('ip',ip),rateKey('order',id),randomBytes(16).toString('hex'));
  if(typeof result!=='number'||!Number.isInteger(result)||result<0||result>60)throw Error('invalid rate response');
  return result;
 }catch{throw unavailable();}
}
export async function issueTrackingToken(redis:TrackingRedis,id:string){
 const token='trk_'+randomBytes(32).toString('hex');
 try{
  const result=await redis.set(trackingTokenKey(token),id,'EX',TRACK_TOKEN_SECONDS,'NX');
  if(result!=='OK')throw Error('token allocation failed');
 }catch{throw unavailable();}
 return token;
}
// Used by GET now and reusable for SSE. Authorization is scoped to an exact order.
// An admin uses the existing active, non-expired DB session, independent of guest tokens.
export async function authorizeOrder(db:Pool,redis:TrackingRedis,id:string,header:unknown,cookie?:unknown):Promise<void>{
 if(!isValidOrderId(id))throw notFound();
 if(header===undefined){
  const s=await customerSession(db,cookie);
  if(!s||!(await db.query('SELECT 1 FROM orders WHERE id=$1 AND email=$2',[id,s.email])).rowCount)throw notFound();
  return;
 }
 if(typeof header!=='string')throw notFound();
 if(/^Bearer trk_[0-9a-f]{64}$/.test(header)){
  let permitted:string|null;
  try{permitted=await redis.get(trackingTokenKey(header.slice(7)));}catch{throw unavailable();}
  if(permitted!==id)throw notFound();
  return;
 }
 if(!/^Bearer [0-9a-f]{64}$/.test(header))throw notFound();
 const admin=await db.query(`SELECT 1 FROM admin_sessions s JOIN admin_users a ON a.id=s.admin_id
  WHERE s.token_hash=$1 AND s.expires_at>now() AND a.active`,[trackingHash(header.slice(7))]);
 if(!admin.rowCount)throw notFound();
}
// Independent jitter + minimum duration on both lookup failure paths. Mitigation,
// not a constant-time guarantee under arbitrary DB/network load.
export async function paddedLookup<T>(fn:()=>Promise<T>):Promise<T>{
 const start=performance.now(),target=200+randomInt(0,31);
 try{return await fn();}
 finally{const remaining=target-(performance.now()-start);if(remaining>0)await new Promise(r=>setTimeout(r,remaining));}
}
