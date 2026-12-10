import {randomInt,randomBytes} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import {hash,mac,equal,SESSION_SECONDS} from './session.js';
export const otpCode=()=>String(randomInt(0,1000000)).padStart(6,'0');
export const otpDigest=(secret:string,email:string,code:string)=>mac(secret,'otp:'+email+':'+code);
type Row={digest:string|null;attempts:number;locked_until:Date|null;expires_at:Date;sent_at:Date|null;ts:Date};
async function locked<T>(db:Pool,email:string,fn:(c:PoolClient,r:Row)=>Promise<T>){
 const c=await db.connect();
 try{
  await c.query('BEGIN');
  await c.query('INSERT INTO customer_otp(email) VALUES($1) ON CONFLICT DO NOTHING',[email]);
  const r=(await c.query<Row>('SELECT *,clock_timestamp() AS ts FROM customer_otp WHERE email=$1 FOR UPDATE',[email])).rows[0];
  if(!r)throw Error('OTP row missing');
  if(r.locked_until&&r.locked_until<=r.ts){
   await c.query('UPDATE customer_otp SET attempts=0,locked_until=NULL,digest=NULL WHERE email=$1',[email]);
   r.attempts=0;r.locked_until=null;r.digest=null;
  }
  const result=await fn(c,r);await c.query('COMMIT');return result;
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
const remaining=(until:Date|null,now:Date)=>until?Math.max(0,Math.ceil((+until-+now)/1000)):0;
export async function requestOtp(db:Pool,secret:string,email:string){
 return locked(db,email,async(c,r)=>{
  const retry=remaining(r.locked_until,r.ts)||remaining(r.sent_at?new Date(+r.sent_at+60000):null,r.ts);
  if(retry)return {retry};
  const code=otpCode();
  await c.query("UPDATE customer_otp SET digest=$2,expires_at=now()+interval '5 minutes',sent_at=now() WHERE email=$1",[email,otpDigest(secret,email,code)]);
  return {code};
 });
}
export async function verifyOtp(db:Pool,secret:string,email:string,code:string){
 return locked(db,email,async(c,r)=>{
  const retry=remaining(r.locked_until,r.ts);if(retry)return {retry};
  if(!r.digest||r.expires_at<=r.ts||!equal(r.digest,otpDigest(secret,email,code))){
   const attempts=r.attempts+1;
   await c.query("UPDATE customer_otp SET attempts=$2,locked_until=CASE WHEN $2=5 THEN now()+interval '15 minutes' ELSE NULL END WHERE email=$1",[email,attempts]);
   return attempts===5?{retry:900}:{invalid:true};
  }
  const token=randomBytes(32).toString('hex');
  await c.query('UPDATE customer_otp SET digest=NULL,attempts=0,locked_until=NULL WHERE email=$1',[email]);
  await c.query("INSERT INTO customer_sessions(token_hash,email,expires_at) VALUES($1,$2,now()+$3*interval '1 second')",[hash(token),email,SESSION_SECONDS]);
  return {token};
 });
}
