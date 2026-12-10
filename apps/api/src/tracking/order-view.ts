import type {Pool} from 'pg';
import {customerBadge,type OrderStatus} from '../domain/order-status.js';
import {isValidOrderId} from '../domain/order-number.js';
export function maskEmail(value:string):string{
 const at=value.lastIndexOf('@');
 return at>0?value.slice(0,1)+'***@'+value.slice(at+1):'***';
}
export function maskUid(value:string):string{return value.length>4?'***'+value.slice(-4):'***';}
type Row = {
 id:string;email:string;game_uid:string;status:OrderStatus;payment_method:string;voucher_code:string|null;
 subtotal_satang:number;discount_satang:number;net_satang:number;fee_satang:number;total_satang:number;vat_satang:number;
 paid_satang:number;refunded_satang:number;expires_at:Date;created_at:Date;updated_at:Date;
 items:Array<{sku:string;name:string;unit_price_satang:number;quantity:number;line_total_satang:number}>;
 events:Array<{seq:number;status:OrderStatus;created_at:string}>;
};
// Explicit allowlist: no actor IDs, event metadata, reason, full email/UID or provider secrets.
// Both lookup failure paths use the same SQL path with a combined ID + email predicate.
export async function readOrderView(db:Pool,id:string,email?:string){
 const lookupId=isValidOrderId(id)?id:'';
 const lookupEmail=email===undefined?null:email.includes('\0')?'':email;
 const row=(await db.query<Row>(`SELECT o.id,o.email,o.game_uid,o.status,o.payment_method,o.voucher_code,
  o.subtotal_satang,o.discount_satang,o.net_satang,o.fee_satang,o.total_satang,o.vat_satang,
  o.paid_satang,o.refunded_satang,o.expires_at,o.created_at,o.updated_at,
  (SELECT coalesce(jsonb_agg(jsonb_build_object('sku',i.sku,'name',i.name,'unit_price_satang',i.unit_price_satang,'quantity',i.quantity,
    'line_total_satang',i.unit_price_satang::bigint*i.quantity) ORDER BY i.sku),'[]'::jsonb) FROM order_items i WHERE i.order_id=o.id) AS items,
  (SELECT coalesce(jsonb_agg(jsonb_build_object('seq',e.seq,'status',e.to_status,'created_at',e.created_at) ORDER BY e.seq),'[]'::jsonb)
    FROM order_events e WHERE e.order_id=o.id) AS events
  FROM orders o WHERE o.id=$1 AND ($2::text IS NULL OR o.email=$2)`,[lookupId,lookupEmail])).rows[0];
 if(!row)return null;
 const {id:order_id,email:rawEmail,game_uid:uid,events,...summary}=row;
 return {order_id,...summary,email:maskEmail(rawEmail),game_uid:maskUid(uid),badge:customerBadge(row.status),
  events:events.map(e=>({...e,badge:customerBadge(e.status)}))};
}
