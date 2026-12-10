import type {Pool} from 'pg';
import {HttpError} from '../http/problem.js';
import {customerBadge,type OrderStatus} from '../domain/order-status.js';

export function parseLastEventId(value:unknown):number{
 if(value===undefined)return 0;
 if(typeof value!=='string'||!/^\d{1,10}$/.test(value)||Number(value)>2147483647)
  throw new HttpError(400,'INVALID_EVENT_CURSOR','invalid Last-Event-ID');
 return Number(value);
}
export async function latestSequence(db:Pool,id:string):Promise<number|null>{
 const r=await db.query<{seq:number}>(`SELECT coalesce((SELECT max(seq) FROM order_events WHERE order_id=o.id),0)::int seq
  FROM orders o WHERE o.id=$1`,[id]);return r.rows[0]?.seq??null;
}
export type PublicEvent={seq:number;status:OrderStatus;created_at:Date};
export async function replayEvents(db:Pool,id:string,after:number):Promise<PublicEvent[]>{
 return (await db.query<PublicEvent>(`SELECT seq,to_status AS status,created_at FROM order_events
   WHERE order_id=$1 AND seq>$2 ORDER BY seq LIMIT 100`,[id,after])).rows;
}
export function encodeEvent(e:PublicEvent):string{
 return 'id: '+e.seq+'\nevent: status\ndata: '+JSON.stringify({
  seq:e.seq,status:e.status,badge:customerBadge(e.status),created_at:e.created_at.toISOString()
 })+'\n\n';
}
