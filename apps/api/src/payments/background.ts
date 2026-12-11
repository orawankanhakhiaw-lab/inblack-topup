import type { Pool } from 'pg';
import { expireOne } from './process-payment.js';

export function startPaymentBackground(db:Pool,providerUrl:string,secret:string,log:{error:(obj:object,msg:string)=>void},guard:(fn:()=>Promise<void>)=>Promise<void>=fn=>fn()){
  let running=false;
  let pending:Promise<void>|undefined;
  async function tick(){
    for(let i=0;i<20;i++) if(!await expireOne(db)) break;
    // Lease one durable job atomically. HTTP is outside the database transaction.
    const job=(await db.query<{order_id:string;reference:string;amount_satang:number}>(`UPDATE payment_refund_jobs
      SET attempts=attempts+1,next_attempt_at=now()+interval '15 seconds'
      WHERE reference=(SELECT reference FROM payment_refund_jobs WHERE state='PENDING' AND next_attempt_at<=now()
        ORDER BY next_attempt_at LIMIT 1 FOR UPDATE SKIP LOCKED)
      RETURNING order_id,reference,amount_satang`)).rows[0];
    if(job){
      const r=await fetch(providerUrl+'/refunds',{method:'POST',headers:{'content-type':'application/json','x-mock-secret':secret},
        body:JSON.stringify(job),signal:AbortSignal.timeout(5000)});
      if(!r.ok) throw new Error('provider refund HTTP '+r.status);
      // Marked CONFIRMED only by signed payment.refunded webhook; retry same reference if lost.
    }
  }
  const timer=setInterval(()=>{
    if(running)return;
    running=true;
    pending=guard(tick).catch(err=>log.error({err},'payment background error')).finally(()=>{running=false;});
  },1000);
  return async()=>{clearInterval(timer);await pending;};
}
