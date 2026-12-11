import {createHash,randomBytes} from 'node:crypto';
import type {Pool} from 'pg';
import {HttpError} from '../http/problem.js';
export type Admin = {id:string;role:'viewer'|'support'|'finance'|'superadmin'};
const hash=(token:string)=>createHash('sha256').update(token).digest('hex');
export async function login(db:Pool,email:string,password:string){
 // bcrypt has a 72-byte input boundary. Do not silently accept a truncated password.
 if(Buffer.byteLength(password)>72)throw new HttpError(401,'INVALID_CREDENTIALS','invalid credentials');
 const c=await db.connect();
 try{
  await c.query('BEGIN');
  const a=(await c.query<Admin>("SELECT id,role FROM admin_users WHERE email=$1 AND active AND password_hash=crypt($2,password_hash) FOR SHARE",[email.toLowerCase(),password])).rows[0];
  if(!a)throw new HttpError(401,'INVALID_CREDENTIALS','invalid credentials');
  const token=randomBytes(32).toString('hex');
  await c.query('INSERT INTO admin_sessions(token_hash,admin_id) VALUES($1,$2)',[hash(token),a.id]);
  await c.query('COMMIT');
  return {access_token:token,token_type:'Bearer',expires_in:28800,role:a.role};
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
export async function requireAdmin(db:Pool,header:unknown):Promise<Admin>{
 if(typeof header!=='string'||!/^Bearer [a-f0-9]{64}$/.test(header))throw new HttpError(401,'UNAUTHORIZED','valid admin session required');
 const a=(await db.query<Admin>(`SELECT a.id,a.role FROM admin_sessions s JOIN admin_users a ON a.id=s.admin_id
 WHERE s.token_hash=$1 AND s.expires_at>now() AND a.active`,[hash(header.slice(7))])).rows[0];
 if(!a)throw new HttpError(401,'UNAUTHORIZED','valid admin session required');
 return a;
}

export async function requireFinance(db:Pool,header:unknown):Promise<Admin>{
 const a=await requireAdmin(db,header);
 if(!['finance','superadmin'].includes(a.role))throw new HttpError(403,'FORBIDDEN','finance role required');
 return a;
}
export async function logout(db:Pool,header:unknown){
 await requireAdmin(db,header);
 await db.query('DELETE FROM admin_sessions WHERE token_hash=$1',[hash((header as string).slice(7))]);
 return {ok:true};
}
