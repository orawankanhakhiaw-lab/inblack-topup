import type { Pool, PoolClient } from 'pg';
import { buildTransition, type OrderStatus } from '../domain/order-status.js';
import { HttpError } from '../http/problem.js';
import { requestHash } from '../http/idempotency.js';
import { RELEASED_STATUSES } from '../orders/create-order.js';

export interface PaymentEvent {
  event_id: string; order_id: string; type: 'payment.succeeded' | 'payment.failed' | 'payment.refunded';
  amount_satang: number; currency: 'THB'; occurred_at: string; reference?: string;
}
export interface Order {
  id: string; email: string; status: OrderStatus; voucher_code: string | null;
  total_satang: number; paid_satang: number; refunded_satang: number; expires_at: Date;
}
type Item = { sku: string; product_id: string; quantity: number; stock: number | null; per_email_limit: number | null };

async function transition(c: PoolClient, o: Order, to: OrderStatus, reason: string, eventId: string, system = false) {
  const t = buildTransition(o.status, to, system ? { type: 'system', id: 'expiry-job' } : { type: 'provider', id: 'mock-pay' }, reason);
  await c.query('UPDATE orders SET status=$2, updated_at=now() WHERE id=$1', [o.id,to]);
  await c.query(`INSERT INTO order_events(order_id,seq,from_status,to_status,actor_type,actor_id,reason,metadata)
    SELECT $1,coalesce(max(seq),0)+1,$2,$3,$4,$5,$6,jsonb_build_object('event_id',$7::text)
    FROM order_events WHERE order_id=$1`, [o.id,t.from,t.to,t.actor.type,t.actor.id,t.reason,eventId]);
  // Same transaction as the verified PAID transition; replay cannot enqueue twice.
  if(to==='PAID')await c.query('INSERT INTO receipt_jobs(order_id) VALUES($1) ON CONFLICT DO NOTHING',[o.id]);
  o.status = to;
}

// Lock ordering matches createOrder: email+SKU, then voucher, then SKU.
// Caller holds the order row lock, preventing payment/expiry/refund races for this order.
async function lockReservation(c: PoolClient,o: Order) {
  const {rows:items} = await c.query<Item>(`SELECT oi.sku,oi.product_id,oi.quantity,p.stock,p.per_email_limit
    FROM order_items oi JOIN products p ON p.id=oi.product_id WHERE oi.order_id=$1 ORDER BY oi.sku COLLATE "C"`,[o.id]);
  for (const i of items) if(i.per_email_limit!==null)
    await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[`email-limit:${o.email}:${i.sku}`]);
  const voucher = o.voucher_code ? (await c.query<{max_uses:number|null;used_count:number;per_email_limit:number|null;active:boolean}>(
    'SELECT max_uses,used_count,per_email_limit,active FROM vouchers WHERE code=$1 FOR UPDATE',[o.voucher_code])).rows[0] : undefined;
  for (const i of items) if(i.stock!==null)
    await c.query('SELECT id FROM products WHERE id=$1 FOR UPDATE',[i.product_id]);
  return {items,voucher};
}
export async function release(c:PoolClient,o:Order) {
  const {items,voucher}=await lockReservation(c,o);
  if(voucher?.max_uses!=null) await c.query('UPDATE vouchers SET used_count=used_count-1 WHERE code=$1',[o.voucher_code]);
  for(const i of items) if(i.stock!==null)
    await c.query('UPDATE products SET stock=stock+$2,updated_at=now() WHERE id=$1',[i.product_id,i.quantity]);
}
// Re-reserve original quantities, not today's price. Savepoint undoes partial reservations.
async function reserveAgain(c:PoolClient,o:Order):Promise<boolean> {
  const {items,voucher}=await lockReservation(c,o);
  await c.query('SAVEPOINT late_reservation');
  let ok=true;
  for(const i of items) if(i.per_email_limit!==null){
    const {rows}=await c.query<{qty:number}>(`SELECT coalesce(sum(oi.quantity),0)::int AS qty FROM order_items oi JOIN orders o ON o.id=oi.order_id
      WHERE oi.product_id=$1 AND o.email=$2 AND o.status<>ALL($3::text[])`,[i.product_id,o.email,[...RELEASED_STATUSES]]);
    if((rows[0]?.qty??0)+i.quantity>i.per_email_limit) ok=false;
  }
  if(voucher){
    if(!voucher.active || (voucher.max_uses!==null && voucher.used_count>=voucher.max_uses)) ok=false;
    if(voucher.per_email_limit!==null){
      const {rows}=await c.query<{n:number}>('SELECT count(*)::int AS n FROM orders WHERE email=$1 AND voucher_code=$2 AND status<>ALL($3::text[])',[o.email,o.voucher_code,[...RELEASED_STATUSES]]);
      if((rows[0]?.n??0)>=voucher.per_email_limit) ok=false;
    }
    if(ok && voucher.max_uses!==null) await c.query('UPDATE vouchers SET used_count=used_count+1 WHERE code=$1',[o.voucher_code]);
  }
  if(ok) for(const i of items) if(i.stock!==null){
    const r=await c.query('UPDATE products SET stock=stock-$2,updated_at=now() WHERE id=$1 AND active AND stock >= $2',[i.product_id,i.quantity]);
    if(r.rowCount!==1){ok=false;break;}
  }
  if(!ok) await c.query('ROLLBACK TO SAVEPOINT late_reservation');
  await c.query('RELEASE SAVEPOINT late_reservation');
  return ok;
}

export async function processPayment(db:Pool,e:PaymentEvent):Promise<{outcome:string;duplicate:boolean}>{
  const c=await db.connect();
  try{
    await c.query('BEGIN');
    // Same order events serialize, even if event IDs differ.
    const o=(await c.query<Order>('SELECT id,email,status,voucher_code,total_satang,paid_satang,refunded_satang,expires_at FROM orders WHERE id=$1 FOR UPDATE',[e.order_id])).rows[0];
    if(!o) throw new HttpError(404,'ORDER_NOT_FOUND','order not found');
    const hash=requestHash(e);
    const inserted=await c.query(`INSERT INTO payment_events(event_id,order_id,type,amount_satang,currency,occurred_at,request_hash,reference)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(event_id) DO NOTHING`,[e.event_id,e.order_id,e.type,e.amount_satang,e.currency,e.occurred_at,hash,e.reference??null]);
    if(inserted.rowCount===0){
      const prev=(await c.query<{request_hash:string;outcome:string}>('SELECT request_hash,outcome FROM payment_events WHERE event_id=$1',[e.event_id])).rows[0];
      if(!prev || prev.request_hash!==hash) throw new HttpError(422,'EVENT_ID_REUSED','event_id already used with different payload');
      await c.query('COMMIT');return {outcome:prev.outcome,duplicate:true};
    }
    let outcome='IGNORED';
    if(e.type==='payment.failed'){
      if(o.status==='PENDING_PAYMENT'){
        await release(c,o);
        await transition(c,o,'PAYMENT_FAILED','provider reported payment failure',e.event_id);
        outcome='PAYMENT_FAILED';
      }
    }else if(e.type==='payment.succeeded'){
      const prior=await c.query("SELECT 1 FROM payment_events WHERE order_id=$1 AND type='payment.succeeded' AND event_id<>$2 LIMIT 1",[o.id,e.event_id]);
      if(prior.rowCount){
        outcome='ADDITIONAL_PAYMENT_REVIEW'; // ledger retains every distinct capture, no second fulfillment.
      }else{
        await c.query('UPDATE orders SET paid_satang=$2 WHERE id=$1',[o.id,e.amount_satang]);
        if(e.amount_satang!==o.total_satang){
          if(['PENDING_PAYMENT','EXPIRED','PAYMENT_FAILED'].includes(o.status)) await transition(c,o,'NEEDS_REVIEW','payment amount mismatch',e.event_id);
          outcome='AMOUNT_MISMATCH';
        }else{
          // Check TTL even when expiry worker has not run yet.
          if(o.status==='PENDING_PAYMENT' && o.expires_at.getTime()<=Date.now()){
            await release(c,o); await transition(c,o,'EXPIRED','payment arrived after expiry',e.event_id);
          }
          if(o.status==='PENDING_PAYMENT'){
            await transition(c,o,'PAID','payment verified',e.event_id);outcome='PAID';
          }else if(o.status==='EXPIRED'){
            if(await reserveAgain(c,o)){
              await transition(c,o,'PAID','late payment: reservation reacquired',e.event_id);outcome='PAID';
            }else{
              await c.query('INSERT INTO payment_refund_jobs(order_id,reference,amount_satang) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[o.id,'late:'+o.id,e.amount_satang]);
              outcome='REFUND_PENDING';
            }
          }else if(o.status==='PAYMENT_FAILED'){
            await transition(c,o,'NEEDS_REVIEW','success after payment failure',e.event_id);outcome='NEEDS_REVIEW';
          }
        }
      }
    }else {
      // Manual refunds must carry the signed command reference. Legacy automatic events
      // have no reference; match only one pending automatic command, never a manual job.
      const {rows:jobs}=await c.query<{reference:string;amount_satang:number;state:string}>(`SELECT reference,amount_satang,state FROM payment_refund_jobs
        WHERE order_id=$1 AND state='PENDING' AND (($2::text IS NOT NULL AND reference=$2) OR
          ($2::text IS NULL AND requested_by IS NULL AND amount_satang=$3)) FOR UPDATE`,[o.id,e.reference??null,e.amount_satang]);
      const job=jobs.length===1?jobs[0]:undefined;
      const cumulative=o.refunded_satang+e.amount_satang;
      if(job && ['EXPIRED','FAILED','COMPLETED','NEEDS_REVIEW'].includes(o.status) && e.amount_satang===job.amount_satang &&
         cumulative<=o.paid_satang && cumulative<=o.total_satang){
        await c.query('UPDATE orders SET refunded_satang=$2,updated_at=now() WHERE id=$1',[o.id,cumulative]);
        await c.query("UPDATE payment_refund_jobs SET state='CONFIRMED' WHERE reference=$1",[job.reference]);
        if(cumulative===o.paid_satang){
          // Fulfilled items are not returned to stock. Automatic failure/expiry already released their reservation.
          await transition(c,o,'REFUNDED','provider confirmed full refund',e.event_id);outcome='REFUNDED';
        }else outcome='PARTIAL_REFUND';
      }else outcome='REFUND_REVIEW';
    }
    await c.query('UPDATE payment_events SET outcome=$2 WHERE event_id=$1',[e.event_id,outcome]);
    await c.query('COMMIT');return {outcome,duplicate:false};
  }catch(err){await c.query('ROLLBACK').catch(()=>undefined);throw err;}finally{c.release();}
}

// One order per transaction to preserve lock order across concurrent workers/replicas.
// Shared with worker in next P0; SKIP LOCKED lets other replicas continue.
export async function expireOne(db:Pool):Promise<boolean>{
  const c=await db.connect();
  try{
    await c.query('BEGIN');
    const o=(await c.query<Order>(`SELECT id,email,status,voucher_code,total_satang,paid_satang,refunded_satang,expires_at
      FROM orders WHERE status='PENDING_PAYMENT' AND expires_at<=now() ORDER BY expires_at,id LIMIT 1 FOR UPDATE SKIP LOCKED`)).rows[0];
    if(o){
      await release(c,o);
      await transition(c,o,'EXPIRED','payment deadline expired','expiry:'+o.id,true);
    }
    await c.query('COMMIT');return !!o;
  }catch(err){await c.query('ROLLBACK').catch(()=>undefined);throw err;}finally{c.release();}
}
