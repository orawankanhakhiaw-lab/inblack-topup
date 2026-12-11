import {orderTraceId} from '../http/trace.js';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { HttpError } from '../http/problem.js';
import { verifyPaymentSignature } from '../payments/signature.js';
import { processPayment, type PaymentEvent } from '../payments/process-payment.js';

function parseEvent(raw:Buffer):PaymentEvent{
  let v:unknown;
  try{v=JSON.parse(raw.toString('utf8'));}catch{throw new HttpError(400,'VALIDATION_ERROR','invalid JSON');}
  if(!v || typeof v!=='object' || Array.isArray(v)) throw new HttpError(400,'VALIDATION_ERROR','invalid payment event');
  const e=v as Record<string,unknown>;
  const hasReference=Object.hasOwn(e,'reference');
  if(Object.keys(e).length!==(hasReference?7:6) ||
    (hasReference && (e.type!=='payment.refunded' || typeof e.reference!=='string' || !/^admin:[a-f0-9-]{36}$/.test(e.reference))) || typeof e.event_id!=='string' || !/^[A-Za-z0-9_.:-]{1,255}$/.test(e.event_id) ||
    typeof e.order_id!=='string' || !/^ORD-\d{13}-\d{3}$/.test(e.order_id) ||
    typeof e.type!=='string' || !['payment.succeeded','payment.failed','payment.refunded'].includes(e.type) ||
    typeof e.amount_satang!=='number' || !Number.isInteger(e.amount_satang) || e.amount_satang<0 || e.amount_satang>2147483647 ||
    e.currency!=='THB' || typeof e.occurred_at!=='string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(e.occurred_at) ||
    !Number.isFinite(Date.parse(e.occurred_at))) throw new HttpError(400,'VALIDATION_ERROR','invalid payment event');
  return e as unknown as PaymentEvent;
}

export function registerPaymentWebhook(app:FastifyInstance,db:Pool,secret:string):void{
  // Encapsulated parser: preserve raw bytes only for webhook, normal JSON schema elsewhere unchanged.
  void app.register(async scope=>{
    scope.removeContentTypeParser('application/json');
    scope.addContentTypeParser('application/json',{parseAs:'buffer'},(_req,body,done)=>done(null,body));
    scope.post<{Body:Buffer}>('/api/v1/webhooks/payment',{bodyLimit:65536},async(req,reply)=>{
      if(!Buffer.isBuffer(req.body)) throw new HttpError(400,'VALIDATION_ERROR','JSON body required');
      verifyPaymentSignature(req.body,req.headers['x-ibh-signature'],secret);
      const event=parseEvent(req.body);
      const result=await processPayment(db,event);
      req.log.info({request_id:req.id,trace_id:orderTraceId(event.order_id)},'payment webhook processed');
      return reply.code(200).send(result);
    });
  });
}
