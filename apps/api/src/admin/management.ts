import type {Pool} from 'pg';
import {HttpError} from '../http/problem.js';
import {requireAdmin} from './auth.js';
export const CONFIG_LOCK=727013;
type Resource='products'|'vouchers'|'admins';
const fields={products:'sku,slug,name,price_satang,stock,per_email_limit,per_order_limit,active,config_version',vouchers:'code,kind,percent,cap_satang,amount_satang,min_subtotal_satang,max_uses,used_count,per_email_limit,active,config_version',admins:'id,email,role,active,config_version'};
const tables={products:'products',vouchers:'vouchers',admins:'admin_users'};
const keys={products:'sku',vouchers:'code',admins:'id'};
const fail=(message='invalid management request')=>{throw new HttpError(400,'INVALID_MANAGEMENT_INPUT',message);};
const conflict=(message:string)=>{throw new HttpError(409,'MANAGEMENT_CONFLICT',message);};
const integer=(v:unknown,min=0,max=2147483647):number=>{if(typeof v!=='number'||!Number.isInteger(v)||v<min||v>max) return fail('invalid integer') as never;return v;};
const nullable=(v:unknown,min=1)=>v===null?null:integer(v,min);
const str=(v:unknown,max:number,pattern?:RegExp):string=>{if(typeof v!=='string'||!v.trim()||v.length>max||(pattern&&!pattern.test(v)))return fail('invalid text') as never;return v.trim();};
const flag=(v:unknown):boolean=>{if(typeof v!=='boolean')return fail('invalid boolean') as never;return v;};
const object=(v:unknown,allowed:string[]):Record<string,unknown>=>{
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!allowed.includes(k)))return fail() as never;
 return v as Record<string,unknown>;
};
export function validateManagement(resource:Resource,raw:unknown){
 const b=object(raw,['target','version','reason','values']),version=integer(b.version),reason=str(b.reason,500);
 const target=resource==='products'?str(b.target,100,/^[A-Z0-9_-]+$/):resource==='vouchers'?str(b.target,64,/^[A-Z0-9_-]+$/):str(b.target,254,version===0?/^[^@\s]+@[^@\s]+\.[^@\s]+$/:/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
 const v=resource==='products'?object(b.values,version===0?['slug','name','price_satang','stock','per_email_limit','per_order_limit','active']:['name','price_satang','stock_delta','active']):resource==='vouchers'?object(b.values,version===0?['kind','percent','cap_satang','amount_satang','min_subtotal_satang','max_uses','per_email_limit','active']:['kind','percent','cap_satang','amount_satang','min_subtotal_satang','active']):object(b.values,['role','active','password']);
 let values:Record<string,unknown>;
 if(resource==='products'){
  values={name:str(v.name,200),price_satang:integer(v.price_satang),active:flag(v.active)};
  if(version===0)Object.assign(values,{slug:str(v.slug,100,/^[a-z0-9]+(?:-[a-z0-9]+)*$/),stock:nullable(v.stock,0),per_email_limit:nullable(v.per_email_limit),per_order_limit:nullable(v.per_order_limit)});
  else values.stock_delta=integer(v.stock_delta,-2147483647);
 }else if(resource==='vouchers'){
  const kind=str(v.kind,10,/^(percent|fixed)$/);
  if(kind==='percent'&&v.amount_satang!==null||kind==='fixed'&&(v.percent!==null||v.cap_satang!==null))fail('invalid voucher shape');
  values={kind,percent:kind==='percent'?integer(v.percent,1,100):null,cap_satang:kind==='percent'?integer(v.cap_satang):null,amount_satang:kind==='fixed'?integer(v.amount_satang,1):null,min_subtotal_satang:integer(v.min_subtotal_satang),active:flag(v.active)};
  if(version===0)Object.assign(values,{max_uses:nullable(v.max_uses),per_email_limit:nullable(v.per_email_limit)});
 }else{
  values={role:str(v.role,12,/^(viewer|support|finance|superadmin)$/),active:flag(v.active)};
  if(version===0||v.password!==undefined){const password=str(v.password,72);if(Buffer.byteLength(password)>72||password.length<12||password!==v.password)fail('password requires 12-72 bytes without surrounding spaces');values.password=password;}
 }
 return {target:resource==='admins'&&version===0?target.toLowerCase():target,version,reason,values};
}
function superOnly(role:string){if(role!=='superadmin')throw new HttpError(403,'FORBIDDEN','superadmin role required');}
export async function managementList(db:Pool,authorization:unknown){
 superOnly((await requireAdmin(db,authorization)).role);
 const products=(await db.query('SELECT '+fields.products+' FROM products ORDER BY sku LIMIT 1000')).rows;
 const vouchers=(await db.query('SELECT '+fields.vouchers+' FROM vouchers ORDER BY code LIMIT 1000')).rows;
 const admins=(await db.query('SELECT '+fields.admins+' FROM admin_users ORDER BY email LIMIT 1000')).rows;
 const audit=(await db.query('SELECT id::text,actor_id,resource,target,reason,before_data,after_data,created_at FROM management_audit_logs ORDER BY id DESC LIMIT 100')).rows;
 return {products,vouchers,admins,audit};
}
export async function manage(db:Pool,authorization:unknown,resource:Resource,raw:unknown){
 superOnly((await requireAdmin(db,authorization)).role);
 const b=validateManagement(resource,raw),c=await db.connect();
 try{
  await c.query('BEGIN');
  await c.query('SELECT pg_advisory_xact_lock($1)',[CONFIG_LOCK]);
  // Re-check the session and role after acquiring the management lock.
  const actor=(await c.query<{id:string;role:string}>(`SELECT a.id,a.role FROM admin_users a JOIN admin_sessions s ON s.admin_id=a.id WHERE s.token_hash=encode(digest($1,'sha256'),'hex') AND a.active AND s.expires_at>now()`,[(authorization as string).slice(7)])).rows[0];
  if(!actor)throw new HttpError(401,'UNAUTHORIZED','valid admin session required');superOnly(actor.role);
  const table=tables[resource],key=keys[resource],cols=fields[resource],v=b.values;
  let before=null,after;
  if(b.version===0){
   const {password,...safe}=v;
   const data={...safe,[resource==='admins'?'email':key]:b.target};
   const names=Object.keys(data),params=Object.values(data);
   const placeholders=names.map((_,i)=>'$'+(i+1));
   if(resource==='admins'){names.push('password_hash');params.push(password);placeholders.push("crypt($"+params.length+",gen_salt('bf',10))");}
   after=(await c.query('INSERT INTO '+table+'('+names.join(',')+') VALUES('+placeholders.join(',')+') RETURNING '+cols,params)).rows[0];
  }else{
   before=(await c.query('SELECT '+cols+' FROM '+table+' WHERE '+key+'=$1 FOR UPDATE',[b.target])).rows[0];
   if(!before)throw new HttpError(404,'NOT_FOUND','management target not found');
   if(before.config_version!==b.version)conflict('stale configuration version; refresh before retry');
   if(resource==='admins'&&b.target===actor.id&&(v.role!=='superadmin'||!v.active))conflict('cannot demote or deactivate own account');
   const {password,stock_delta,...safe}=v;const data={...safe};
   if(resource==='products'){
    if(before.stock===null&&stock_delta!==0)conflict('unlimited stock cannot be adjusted');
    if(before.stock!==null){const next=before.stock+(stock_delta as number);if(next<0||next>2147483647)conflict('stock adjustment out of range');
     if(stock_delta as number>0){const reserved=Number((await c.query('SELECT coalesce(sum(oi.quantity),0)::text n FROM order_items oi JOIN products p ON p.id=oi.product_id WHERE p.sku=$1',[b.target])).rows[0].n);if(next+reserved>2147483647)conflict('stock adjustment may overflow on release');}
     data.stock=next;}
   }
   const params=Object.values(data);const sets=Object.keys(data).map((k,i)=>k+'=$'+(i+1));
   if(resource==='admins'&&password!==undefined){params.push(password);sets.push("password_hash=crypt($"+params.length+",gen_salt('bf',10))");}
   params.push(b.target);
   after=(await c.query('UPDATE '+table+' SET '+sets.join(',')+',config_version=config_version+1'+(resource==='products'?',updated_at=now()':'')+' WHERE '+key+'=$'+params.length+' RETURNING '+cols,params)).rows[0];
   if(resource==='admins'&&(password!==undefined||v.role!==before.role||v.active!==before.active))await c.query('DELETE FROM admin_sessions WHERE admin_id=$1',[b.target]);
  }
  await c.query('INSERT INTO management_audit_logs(actor_id,resource,target,reason,before_data,after_data) VALUES($1,$2,$3,$4,$5,$6)',[actor.id,resource,String(after[key]),b.reason,before,after]);
  await c.query('COMMIT');return {item:after};
 }catch(e){await c.query('ROLLBACK');if((e as {code?:string}).code==='23505')conflict('target already exists');throw e;}finally{c.release();}
}
