import type {PoolClient} from 'pg';
import {HttpError} from '../http/problem.js';
import {buildTransition} from '../domain/order-status.js';
import type {Order} from '../payments/process-payment.js';

// Only retry retained, paid, partially fulfilled orders with definite failure.
// Never reset uncertain dispatch, refund pending, or a previously successful line.
export async function retryFulfillment(c:PoolClient,adminId:string,id:string,reason:string){
 const reject=()=>new HttpError(409,'RETRY_NOT_ALLOWED','retry requires definite failure, retained payment and no pending refund');
 // Same advisory lock as worker, scoped to this transaction. Non-blocking prevents deadlock.
 if(!(await c.query<{ok:boolean}>('SELECT pg_try_advisory_xact_lock(hashtextextended($1,0)) ok',['fulfill:'+id])).rows[0]?.ok)throw reject();
 const o=(await c.query<Order>('SELECT * FROM orders WHERE id=$1 FOR UPDATE',[id])).rows[0];
 if(!o)throw new HttpError(404,'ORDER_NOT_FOUND','order not found');
 if(o.status!=='NEEDS_REVIEW'||o.paid_satang!==o.total_satang||o.paid_satang<=0||o.refunded_satang!==0)throw reject();
 if((await c.query('SELECT 1 FROM payment_refund_jobs WHERE order_id=$1 LIMIT 1',[id])).rowCount)throw reject();
 const jobs=(await c.query<{state:string;order_item_id:string;last_error:string|null;uncertain:boolean|null}>(`SELECT j.state,j.order_item_id,j.last_error,d.uncertain FROM fulfillment_jobs j LEFT JOIN fulfillment_dead_letters d USING(order_item_id) WHERE j.order_id=$1`,[id])).rows;
 if(!jobs.some(j=>j.state==='SUCCEEDED')||!jobs.some(j=>j.state==='DEAD'&&j.uncertain===false&&j.last_error==='game provider retries exhausted')||jobs.some(j=>j.state!=='SUCCEEDED'&&(j.state!=='DEAD'||(j.last_error!=='order halted'&&(j.uncertain!==false||j.last_error!=='game provider retries exhausted')))))throw reject();
 const t=buildTransition(o.status,'IN_QUEUE',{type:'admin',id:adminId},reason);
 await c.query(`INSERT INTO admin_audit_logs(actor_id,action,order_id,reason,metadata) VALUES($1,'FULFILLMENT_RETRY',$2,$3,jsonb_build_object('reset_lines',$4::int))`,[adminId,id,reason,jobs.filter(j=>j.state==='DEAD').length]);
 await c.query('DELETE FROM fulfillment_dead_letters WHERE order_id=$1 AND NOT uncertain',[id]);
 await c.query(`UPDATE fulfillment_jobs SET state='READY',attempts=0,started_at=now(),next_attempt_at=now(),updated_at=now(),last_error=NULL WHERE order_id=$1 AND state='DEAD'`,[id]);
 await c.query("UPDATE orders SET status='IN_QUEUE',updated_at=now() WHERE id=$1",[id]);
 await c.query(`INSERT INTO order_events(order_id,seq,from_status,to_status,actor_type,actor_id,reason)
 SELECT $1,coalesce(max(seq),0)+1,$2,$3,$4,$5,$6 FROM order_events WHERE order_id=$1`,[id,t.from,t.to,t.actor.type,t.actor.id,t.reason]);
 return {order_id:id,status:'IN_QUEUE'};
}
