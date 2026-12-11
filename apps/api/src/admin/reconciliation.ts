import {createHash} from 'node:crypto';
import type {Pool} from 'pg';
import {HttpError} from '../http/problem.js';
import {isValidOrderId} from '../domain/order-number.js';
const maxRows=10000,internalLimit=20000;
const header=['event_id','order_id','type','amount_satang','settled_at'];
type Type='payment.succeeded'|'payment.failed'|'payment.refunded';
export type EventRow={event_id:string;order_id:string;type:Type;amount_satang:number;settled_at:string};
export type InternalRow=EventRow & {outcome:string};
type Balance={id:string;paid_satang:number;refunded_satang:number;status:string};
type Issue={category:string;event_id:string|null;order_id:string;provider_amount_satang:number|null;internal_amount_satang:number|null;detail:string};
const invalid=(line:number)=>new HttpError(400,'INVALID_CSV','invalid settlement CSV at record '+line);
const tooLarge=()=>new HttpError(413,'REPORT_TOO_LARGE','settlement exceeds supported report limit');
// Strict CSV with quoted values, escaped double quotes and CRLF. No spreadsheet evaluation.
export function parseSettlement(bytes:Buffer):EventRow[]{
 if(bytes.length>1024*1024)throw tooLarge();
 let input:string;try{input=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw invalid(1);}
 const rows:string[][]=[];let row:string[]=[],field='',quoted=false,closed=false;
 const push=()=>{row.push(field);field='';closed=false;};
 const finish=()=>{push();if(row.length!==1||row[0]!=='')rows.push(row);row=[];if(rows.length>maxRows+1)throw tooLarge();};
 for(let i=0;i<input.length;i++){
  const ch=input[i]!;
  if(quoted){if(ch==='"'){if(input[i+1]==='"'){field+='"';i++;}else{quoted=false;closed=true;}}else field+=ch;}
  else if(ch===',')push();
  else if(ch==='\n'||ch==='\r'){if(ch==='\r'){if(input[i+1]!=='\n')throw invalid(rows.length+1);i++;}finish();}
  else if(ch==='"'&&!field&&!closed)quoted=true;
  else if(closed||ch==='"')throw invalid(rows.length+1);
  else field+=ch;
  if(field.length>4096||row.length>5)throw invalid(rows.length+1);
 }
 if(quoted)throw invalid(rows.length+1);
 if(field||row.length||closed)finish();
 if(!rows.length||rows[0]!.length!==5||rows[0]!.some((v,i)=>v!==header[i]))throw invalid(1);
 return rows.slice(1).map((r,i)=>{
  const [event_id,order_id,type,amount,settled_at]=r;
  if(r.length!==5||!event_id||!/^[A-Za-z0-9_.:-]{1,255}$/.test(event_id)||!order_id||!isValidOrderId(order_id)||!type||!['payment.succeeded','payment.failed','payment.refunded'].includes(type)||!amount||!/^(0|[1-9][0-9]{0,9})$/.test(amount)||Number(amount)>2147483647||!settled_at||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(settled_at)||!Number.isFinite(Date.parse(settled_at))||settled_at.slice(0,4)==='0000'||new Date(settled_at.slice(0,10)+'T00:00:00Z').toISOString().slice(0,10)!==settled_at.slice(0,10))throw invalid(i+2);
  return {event_id,order_id,type:type as Type,amount_satang:Number(amount),settled_at:new Date(settled_at).toISOString()};
 });
}
const accepted:Record<Type,string[]>={
 'payment.succeeded':['PAID','REFUND_PENDING'],
 'payment.failed':['PAYMENT_FAILED'],
 'payment.refunded':['REFUNDED','PARTIAL_REFUND'],
};
const amounts=(rows:EventRow[])=>rows.reduce((a,r)=>{if(r.type==='payment.succeeded')a.paid_satang+=r.amount_satang;if(r.type==='payment.refunded')a.refunded_satang+=r.amount_satang;return a;},{paid_satang:0,refunded_satang:0});
export function compareSettlement(provider:EventRow[],internal:InternalRow[],balances:Balance[]){
 const issues:Issue[]=[],unique=new Map<string,EventRow>(),local=new Map(internal.map(e=>[e.event_id,e])),matched=new Set<string>();
 const add=(category:string,p:EventRow|null,s:EventRow|null,detail:string)=>issues.push({category,event_id:p?.event_id??s?.event_id??null,order_id:p?.order_id??s!.order_id,provider_amount_satang:p?.amount_satang??null,internal_amount_satang:s?.amount_satang??null,detail});
 for(const p of provider){
  if(unique.has(p.event_id)){add('DUPLICATE_PROVIDER_EVENT',p,local.get(p.event_id)??null,'duplicate event_id in CSV; first row used for totals');continue;}
  unique.set(p.event_id,p);const s=local.get(p.event_id);
  if(!s){add('MISSING_IN_SYSTEM',p,null,'provider event absent from system');continue;}
  matched.add(p.event_id);
  if(p.order_id!==s.order_id||p.type!==s.type)add('STATUS_MISMATCH',p,s,'event order or type differs');
  else if(!accepted[p.type].includes(s.outcome))add('STATUS_MISMATCH',p,s,'system outcome: '+s.outcome);
  if(p.amount_satang!==s.amount_satang)add('AMOUNT_MISMATCH',p,s,'event amount differs');
 }
 for(const s of internal)if(!unique.has(s.event_id))add('MISSING_IN_PROVIDER',null,s,'system event absent from provider snapshot');
 const rows=[...unique.values()],perOrder=new Map<string,{paid_satang:number;refunded_satang:number}>();
 for(const r of rows){const b=perOrder.get(r.order_id)??{paid_satang:0,refunded_satang:0};if(r.type==='payment.succeeded')b.paid_satang+=r.amount_satang;if(r.type==='payment.refunded')b.refunded_satang+=r.amount_satang;perOrder.set(r.order_id,b);}
 const balanceMap=new Map(balances.map(b=>[b.id,b]));
 for(const id of new Set([...perOrder.keys(),...balanceMap.keys()])){
  const p=perOrder.get(id)??{paid_satang:0,refunded_satang:0},s=balanceMap.get(id)??{paid_satang:0,refunded_satang:0};
  for(const key of ['paid_satang','refunded_satang'] as const)if(p[key]!==s[key])issues.push({category:'BALANCE_MISMATCH',event_id:null,order_id:id,provider_amount_satang:p[key],internal_amount_satang:s[key],detail:key==='paid_satang'?'order paid total differs':'order refunded total differs'});
 }
 const providerTotals=amounts(rows),systemTotals=balances.reduce((a,b)=>({paid_satang:a.paid_satang+b.paid_satang,refunded_satang:a.refunded_satang+b.refunded_satang}),{paid_satang:0,refunded_satang:0});
 const counts=Object.fromEntries(['MISSING_IN_SYSTEM','MISSING_IN_PROVIDER','AMOUNT_MISMATCH','STATUS_MISMATCH','DUPLICATE_PROVIDER_EVENT','BALANCE_MISMATCH'].map(c=>[c,issues.filter(i=>i.category===c).length]));
 return {summary:{provider_rows:provider.length,unique_provider_events:rows.length,system_events:internal.length,matched_event_ids:matched.size,issues:issues.length,counts,provider:providerTotals,system:systemTotals,difference:{paid_satang:providerTotals.paid_satang-systemTotals.paid_satang,refunded_satang:providerTotals.refunded_satang-systemTotals.refunded_satang},balanced:issues.length===0},issues};
}
export async function reconcile(db:Pool,actorId:string,bytes:Buffer){
 const provider=parseSettlement(bytes),c=await db.connect();
 try{
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  const internal=(await c.query<InternalRow>(`SELECT event_id,order_id,type,amount_satang,occurred_at::text settled_at,outcome FROM payment_events ORDER BY event_id LIMIT $1`,[internalLimit+1])).rows;
  const balances=(await c.query<Balance>('SELECT id,paid_satang,refunded_satang,status FROM orders WHERE paid_satang<>0 OR refunded_satang<>0 ORDER BY id LIMIT $1',[internalLimit+1])).rows;
  if(internal.length>internalLimit||balances.length>internalLimit)throw tooLarge();
  const report=compareSettlement(provider,internal,balances);
  const run=(await c.query<{id:string;created_at:Date}>('INSERT INTO reconciliation_runs(actor_id,csv_sha256,summary) VALUES($1,$2,$3) RETURNING id,created_at',[actorId,createHash('sha256').update(bytes).digest('hex'),JSON.stringify(report.summary)])).rows[0]!;
  await c.query('COMMIT');return {run_id:run.id,created_at:run.created_at,...report};
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
export async function reconciliationHistory(db:Pool){
 return {items:(await db.query('SELECT id run_id,actor_id,created_at,csv_sha256,summary FROM reconciliation_runs ORDER BY created_at DESC,id DESC LIMIT 50')).rows};
}
