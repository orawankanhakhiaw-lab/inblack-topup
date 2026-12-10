import {createHash,createHmac,timingSafeEqual} from 'node:crypto';
import type {Pool} from 'pg';
export const COOKIE='__Host-inblack_customer';
export const SESSION_SECONDS=86400;
export const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
export const mac=(secret:string,s:string)=>createHmac('sha256',secret).update(s).digest('hex');
export function equal(a:string,b:string){return a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));}
export function cookieToken(header:unknown){
 if(typeof header!=='string')return null;
 const matches=header.split(';').map(x=>x.trim()).filter(x=>x.startsWith(COOKIE+'='));
 if(matches.length!==1)return null;
 const token=matches[0]!.slice(COOKIE.length+1);
 return /^[a-f0-9]{64}$/.test(token)?token:null;
}
export const cookie=(token:string,maxAge=SESSION_SECONDS)=>COOKIE+'='+token+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age='+maxAge;
export async function customerSession(db:Pool,header:unknown){
 const token=cookieToken(header);if(!token)return null;
 const row=(await db.query<{email:string;expires_at:Date}>('SELECT email,expires_at FROM customer_sessions WHERE token_hash=$1 AND expires_at>now()',[hash(token)])).rows[0];
 return row?{...row,token}:null;
}
