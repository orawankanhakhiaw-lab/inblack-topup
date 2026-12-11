import {createHash} from 'node:crypto';
import type {Pool} from 'pg';
import {HttpError} from '../http/problem.js';
import {maskEmail,maskUid} from '../tracking/order-view.js';
import {isValidOrderId} from '../domain/order-number.js';
import {ORDER_STATUSES} from '../domain/order-status.js';
import type {Admin} from './auth.js';
type Filters={status?:string;from?:string;to?:string;q?:string;limit?:string;cursor?:string};
type Cursor={at:string;id:string;scope:string};
type Row={id:string;email:string;game_uid:string;created_at:Date;cursor_at:string;status:string;total_satang:number;paid_satang:number;refunded_satang:number};
const bad=()=>new HttpError(400,'INVALID_FILTER','invalid filters or cursor');
const date=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
export function parseFilters(f:Filters){
 const limit=f.limit===undefined?25:Number(f.limit);
 if(!Number.isInteger(limit)||limit<1||limit>100||f.limit!==undefined&&!/^\d+$/.test(f.limit))throw bad();
 if(f.status&&!ORDER_STATUSES.some(s=>s===f.status))throw bad();
 if(f.from!==undefined&&!date(f.from)||f.to!==undefined&&!date(f.to)||f.from&&f.to&&f.from>f.to)throw bad();
 const q=f.q?.trim()??'';if(q.length>254||q.includes('\0'))throw bad();
 const scope=createHash('sha256').update(JSON.stringify([f.status??'',f.from??'',f.to??'',q])).digest('hex');
 let cursor:Cursor|undefined;
 if(f.cursor){
  try{if(f.cursor.length>2048||!/^[A-Za-z0-9_-]+$/.test(f.cursor))throw bad();
   cursor=JSON.parse(Buffer.from(f.cursor,'base64url').toString()) as Cursor;
   if(cursor.scope!==scope||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(cursor.at)||!Number.isFinite(Date.parse(cursor.at))||new Date(cursor.at).toISOString().slice(0,23)!==cursor.at.slice(0,23)||!isValidOrderId(cursor.id))throw bad();
  }catch{throw bad();}
 }
 return {limit,q,scope,cursor};
}
export async function listOrders(db:Pool,admin:Admin,f:Filters){
 const {limit,q,scope,cursor}=parseFilters(f),args:unknown[]=[],where:string[]=[];
 const add=(v:unknown)=>{args.push(v);return '$'+args.length;};
 if(f.status)where.push('status='+add(f.status));
 if(f.from)where.push('created_at >= '+add(f.from+'T00:00:00+07:00')+'::timestamptz');
 if(f.to)where.push('created_at < ('+add(f.to+'T00:00:00+07:00')+'::timestamptz + interval \'24 hours\')');
 if(q){if(/^ORD-/i.test(q))where.push('id='+add(q.toUpperCase()));else if(admin.role==='viewer')throw new HttpError(403,'FORBIDDEN','viewer may search by order number only');else if(q.includes('@'))where.push('email='+add(q.toLowerCase()));else where.push('game_uid='+add(q));}
 if(cursor)where.push('(created_at,id)<('+add(cursor.at)+'::timestamptz,'+add(cursor.id)+')');
 const rows=(await db.query<Row>(`SELECT id,email,game_uid,status,total_satang,paid_satang,refunded_satang,created_at,
 to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') cursor_at FROM orders
 ${where.length?'WHERE '+where.join(' AND '):''} ORDER BY created_at DESC,id DESC LIMIT ${add(limit+1)}`,args)).rows;
 const page=rows.slice(0,limit),last=page.at(-1);
 return {items:page.map(({cursor_at:_,...r})=>({...r,email:admin.role==='viewer'?maskEmail(r.email):r.email,game_uid:admin.role==='viewer'?maskUid(r.game_uid):r.game_uid})),next_cursor:rows.length>limit&&last?Buffer.from(JSON.stringify({at:last.cursor_at,id:last.id,scope})).toString('base64url'):null};
}
export async function dashboard(db:Pool){
 return (await db.query(`SELECT
 (SELECT count(*)::int FROM orders WHERE created_at>=now()-interval '1 minute') orders_last_minute,
 (SELECT coalesce(sum(amount_satang),0)::text FROM payment_events WHERE type='payment.succeeded' AND outcome='PAID' AND received_at>=date_trunc('day',now() AT TIME ZONE 'Asia/Bangkok') AT TIME ZONE 'Asia/Bangkok') paid_today_satang,
 (SELECT count(*)::int FROM orders WHERE status IN ('PAID','IN_QUEUE','IN_PROGRESS')) queue_depth,
 (SELECT count(*)::int FROM fulfillment_dead_letters) dead_letters`)).rows[0];
}
export async function detail(db:Pool,admin:Admin,id:string){
 const row=(await db.query(`SELECT id,email,game_uid,status,payment_method,subtotal_satang,discount_satang,fee_satang,net_satang,total_satang,vat_satang,paid_satang,refunded_satang,created_at,
 (SELECT coalesce(sum(amount_satang),0)::int FROM payment_refund_jobs WHERE order_id=o.id AND state='PENDING') pending_refund_satang,
 (SELECT coalesce(jsonb_agg(jsonb_build_object('sku',sku,'name',name,'quantity',quantity,'unit_price_satang',unit_price_satang)),'[]') FROM order_items WHERE order_id=o.id) items,
 (SELECT coalesce(jsonb_agg(jsonb_build_object('seq',seq,'from',from_status,'to',to_status,'actor_type',actor_type,'reason',CASE WHEN $2 THEN NULL ELSE reason END,'created_at',created_at) ORDER BY seq),'[]') FROM order_events WHERE order_id=o.id) events,
 (SELECT coalesce(jsonb_agg(jsonb_build_object('event_id',CASE WHEN $2 THEN NULL ELSE event_id END,'type',type,'amount_satang',amount_satang,'outcome',outcome,'received_at',received_at) ORDER BY received_at),'[]') FROM payment_events WHERE order_id=o.id) payments,
 (SELECT coalesce(jsonb_agg(jsonb_build_object('reference',reference,'state',state,'attempts',attempts,'last_error',last_error,'updated_at',updated_at)),'[]') FROM fulfillment_jobs WHERE order_id=o.id) fulfillment
 FROM orders o WHERE id=$1`,[id,admin.role==='viewer'])).rows[0];
 if(!row)throw new HttpError(404,'ORDER_NOT_FOUND','order not found');
 row.game_attempts=(await db.query("SELECT to_regclass('mock_game.attempts') AS available")).rows[0]?.available?
 (await db.query(`SELECT a.reference,a.sku,a.qty,a.outcome,a.created_at FROM mock_game.attempts a JOIN fulfillment_jobs j ON j.reference=a.reference WHERE j.order_id=$1 ORDER BY a.id`,[id])).rows:[];
 if(admin.role==='viewer'){row.email=maskEmail(row.email);row.game_uid=maskUid(row.game_uid);}
 return row;
}
export async function audit(db:Pool,admin:Admin,orderId?:string,before?:string){
 if(before!==undefined&&(!/^\d{1,18}$/.test(before)||BigInt(before)<=0n))throw bad();
 return {items:(await db.query(`SELECT id::text,actor_id,action,order_id,CASE WHEN $3 THEN NULL ELSE reason END reason,created_at
 FROM admin_audit_logs WHERE ($1::text IS NULL OR order_id=$1) AND ($2::bigint IS NULL OR id<$2) ORDER BY id DESC LIMIT 100`,[orderId??null,before??null,admin.role==='viewer'])).rows};
}
