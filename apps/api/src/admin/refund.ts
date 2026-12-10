import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {HttpError} from '../http/problem.js';
import type {Order} from '../payments/process-payment.js';

export function availableRefund(paid:number,refunded:number,pending:number):number{
 return Math.max(0,paid-refunded-pending);
}
export async function requestRefund(c:PoolClient,adminId:string,id:string,amount:number,reason:string){
 // All refund requests and confirmations serialize on this same order row.
 const o=(await c.query<Order>('SELECT * FROM orders WHERE id=$1 FOR UPDATE',[id])).rows[0];
 if(!o)throw new HttpError(404,'ORDER_NOT_FOUND','order not found');
 if(!['COMPLETED','FAILED','EXPIRED','NEEDS_REVIEW'].includes(o.status)||o.paid_satang<=0||o.paid_satang!==o.total_satang)
  throw new HttpError(409,'REFUND_NOT_ALLOWED','order is not eligible for manual refund');
 // Unknown or partial game fulfillment needs human reconciliation before a refund.
 if(o.status==='NEEDS_REVIEW' && (await c.query('SELECT 1 FROM fulfillment_jobs WHERE order_id=$1 LIMIT 1',[id])).rowCount)
  throw new HttpError(409,'REFUND_NOT_ALLOWED','resolve uncertain fulfillment before refund');
 const pending=Number((await c.query<{n:string}>("SELECT coalesce(sum(amount_satang),0) AS n FROM payment_refund_jobs WHERE order_id=$1 AND state='PENDING'",[id])).rows[0]?.n??0);
 const remaining=availableRefund(o.paid_satang,o.refunded_satang,pending);
 if(amount>remaining)throw new HttpError(409,'REFUND_EXCEEDS_PAID','refund exceeds available paid balance');
 const reference='admin:'+randomUUID();
 await c.query('INSERT INTO payment_refund_jobs(order_id,reference,amount_satang,requested_by,reason) VALUES($1,$2,$3,$4,$5)',[id,reference,amount,adminId,reason]);
 await c.query(`INSERT INTO admin_audit_logs(actor_id,action,order_id,reason,metadata)
 VALUES($1,'ORDER_REFUND_REQUESTED',$2,$3,jsonb_build_object('reference',$4::text,'amount_satang',$5::int,'paid_satang',$6::int,'refunded_satang',$7::int,'pending_before_satang',$8::int))`,[adminId,id,reason,reference,amount,o.paid_satang,o.refunded_satang,pending]);
 return {order_id:id,reference,amount_satang:amount,state:'PENDING',available_refund_satang:remaining-amount};
}
