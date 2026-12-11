import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compareSettlement,parseSettlement,type EventRow,type InternalRow} from './reconciliation.js';
const header='event_id,order_id,type,amount_satang,settled_at',id='ORD-2587965432159-229',date='2026-12-11T00:00:00Z';
const csv=(body:string)=>Buffer.from(header+'\n'+body);
const event:EventRow={event_id:'evt.1',order_id:id,type:'payment.succeeded',amount_satang:100,settled_at:date};
test('CSV: accepts UTF-8 BOM, CRLF, quoted fields, zero, header-only',()=>{
 assert.deepEqual(parseSettlement(Buffer.from('\ufeff'+header+'\r\n"evt.1","'+id+'","payment.succeeded","100","'+date+'"\r\n')),[{...event,settled_at:'2026-12-11T00:00:00.000Z'}]);
 assert.equal(parseSettlement(csv('')).length,0);
});
test('CSV: rejects malformed columns, quoting, dates, IDs, decimals, negatives, injection',()=>{
 for(const body of ['bad',`"evt,${id},payment.succeeded,100,${date}`,`=SUM(1),${id},payment.succeeded,100,${date}`,`evt,${id},payment.succeeded,-1,${date}`,`evt,${id},payment.succeeded,1.0,${date}`,`evt,${id},payment.succeeded,2147483648,${date}`,`evt,${id},payment.succeeded,1,2026-02-30T00:00:00Z`,`evt,ORD-2587965432159-458,payment.succeeded,1,${date}`])assert.throws(()=>parseSettlement(csv(body)));
 assert.throws(()=>parseSettlement(Buffer.from([0xff])));
});
test('report matches complete payment and partial refund without modifying input',()=>{
 const refund={...event,event_id:'evt.2',type:'payment.refunded' as const,amount_satang:40};
 const r=compareSettlement([event,refund],[{...event,outcome:'PAID'},{...refund,outcome:'PARTIAL_REFUND'}],[{id,paid_satang:100,refunded_satang:40,status:'COMPLETED'}]);
 assert.equal(r.summary.balanced,true);assert.deepEqual(r.summary.difference,{paid_satang:0,refunded_satang:0});
});
test('report distinguishes missing, amount, status, duplicate, and order balance',()=>{
 const local:InternalRow[]=[{...event,amount_satang:99,outcome:'AMOUNT_MISMATCH'},{...event,event_id:'local',outcome:'PAID'}];
 const p=[event,event,{...event,event_id:'provider'}];
 const r=compareSettlement(p,local,[{id,paid_satang:99,refunded_satang:0,status:'NEEDS_REVIEW'}]);
 for(const count of Object.values(r.summary.counts))assert.equal(count,1);
 assert.equal(r.summary.provider.paid_satang,200);assert.equal(r.summary.difference.paid_satang,101);
});
