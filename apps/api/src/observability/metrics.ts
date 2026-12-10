import type {FastifyInstance} from 'fastify';
import type {Pool} from 'pg';
import {ORDER_STATUSES} from '../domain/order-status.js';
import {HttpError} from '../http/problem.js';

export const BUCKETS=[0.005,0.01,0.025,0.05,0.1,0.2,0.5,1,2,5,10] as const;
const METHODS=new Set(['GET','HEAD','POST','PUT','PATCH','DELETE','OPTIONS','TRACE','CONNECT']);
const JOB_STATES=['READY','DISPATCHING','SUCCEEDED','DEAD'] as const;
const quote=(s:string)=>'"'+s.replace(/\\/g,'\\\\').replace(/\n/g,'\\n').replace(/"/g,'\\"')+'"';
const labels=(values:Record<string,string>)=>'{'+Object.entries(values).map(([key,value])=>key+'='+quote(value)).join(',')+'}';
const header=(name:string,type:'histogram'|'gauge',help:string)=>['# HELP '+name+' '+help,'# TYPE '+name+' '+type];
type Series={route:string;method:string;status:string;buckets:number[];count:number;sum:number};

export class RequestHistogram{
 private readonly series=new Map<string,Series>();
 constructor(private readonly replica:string){}
 observe(route:string,method:string,status:number,seconds:number){
  if(!Number.isFinite(seconds)||seconds<0)return;
  method=METHODS.has(method)?method:'OTHER';
  const statusLabel=Number.isInteger(status)&&status>=100&&status<=599?String(status):'other';
  const key=JSON.stringify([route,method,statusLabel]);
  let s=this.series.get(key);
  if(!s){s={route,method,status:statusLabel,buckets:BUCKETS.map(()=>0),count:0,sum:0};this.series.set(key,s);}
  s.count++;s.sum+=seconds;
  for(let i=0;i<BUCKETS.length;i++)if(seconds<=BUCKETS[i]!)s.buckets[i]!++;
 }
 render(){
  const name='inblack_http_request_duration_seconds';
  const out=header(name,'histogram','Completed non-streaming API request duration in seconds, per replica.');
  for(const s of this.series.values()){
   const l={replica:this.replica,route:s.route,method:s.method,status:s.status};
   for(let i=0;i<BUCKETS.length;i++)out.push(name+'_bucket'+labels({...l,le:String(BUCKETS[i])})+' '+s.buckets[i]);
   out.push(name+'_bucket'+labels({...l,le:'+Inf'})+' '+s.count,name+'_sum'+labels(l)+' '+s.sum,name+'_count'+labels(l)+' '+s.count);
  }
  return out.join('\n')+'\n';
 }
}

export type Snapshot={
 orders:Record<string,number>; jobs:Record<string,number>;
 fulfillment_queue:number; refund_queue:number; fulfillment_retries:number; refund_retries:number; dead_letters:number;
};
// Each statement is one MVCC snapshot. Queue depth counts orders awaiting fulfillment (including
// PAID before jobs exist) versus pending refund commands. Retry counts are retained dispatch
// intents beyond the first attempt, not proof of provider receipt or a lifetime counter.
export const SNAPSHOT_SQL=`SELECT
 (SELECT coalesce(jsonb_object_agg(status,n),'{}'::jsonb) FROM (SELECT status,count(*) n FROM orders GROUP BY status) s) orders,
 (SELECT coalesce(jsonb_object_agg(state,n),'{}'::jsonb) FROM (SELECT state,count(*) n FROM fulfillment_jobs GROUP BY state) s) jobs,
 (SELECT count(*)::float8 FROM orders WHERE status IN ('PAID','IN_QUEUE','IN_PROGRESS')) fulfillment_queue,
 (SELECT count(*)::float8 FROM payment_refund_jobs WHERE state='PENDING') refund_queue,
 (SELECT coalesce(sum(greatest(attempts-1,0)),0)::float8 FROM fulfillment_jobs) fulfillment_retries,
 (SELECT coalesce(sum(greatest(attempts-1,0)),0)::float8 FROM payment_refund_jobs) refund_retries,
 (SELECT count(*)::float8 FROM fulfillment_dead_letters) dead_letters`;

export function renderSnapshot(s:Snapshot){
 const out:string[]=[];
 function gauge(name:string,help:string,rows:Array<[Record<string,string>,number]>){
  out.push(...header(name,'gauge',help));
  for(const [l,n] of rows){
   if(!Number.isSafeInteger(n)||n<0)throw Error('invalid metrics snapshot');
   out.push(name+(Object.keys(l).length?labels(l):'')+' '+n);
  }
 }
 gauge('inblack_orders','Current orders by status, shared PostgreSQL snapshot.',ORDER_STATUSES.map(status=>[{status},s.orders[status]??0]));
 gauge('inblack_queue_depth','Outstanding fulfillment orders or pending refund commands, shared PostgreSQL snapshot.',[[{queue:'fulfillment'},s.fulfillment_queue],[{queue:'refund'},s.refund_queue]]);
 gauge('inblack_fulfillment_jobs','Retained fulfillment line jobs by state, shared PostgreSQL snapshot.',JOB_STATES.map(state=>[{state},s.jobs[state]??0]));
 gauge('inblack_retry_attempts','Retained dispatch intents beyond the first attempt by queue, shared PostgreSQL snapshot.',[[{queue:'fulfillment'},s.fulfillment_retries],[{queue:'refund'},s.refund_retries]]);
 gauge('inblack_dead_letters','Retained fulfillment dead-letter records, shared PostgreSQL snapshot.',[[{},s.dead_letters]]);
 return out.join('\n')+'\n';
}

export function registerMetrics(app:FastifyInstance,db:Pick<Pool,'query'>,instance:string){
 const histogram=new RequestHistogram(instance);
 // Fastify route templates only; not-found paths are collapsed. Do not measure long-lived SSE or
 // scrape requests themselves, avoid feedback and misleading connection duration.
 app.addHook('onResponse',async(req,reply)=>{
  const route=req.routeOptions.url;
  if(route==='/metrics'||route==='/api/v1/orders/:id/events')return;
  histogram.observe(route??'unmatched',req.method,reply.statusCode,reply.elapsedTime/1000);
 });
 app.get('/metrics',async(_req,reply)=>{
  try{
   const query={text:SNAPSHOT_SQL,query_timeout:3000};
   const result=await db.query<Snapshot>(query);
   const snapshot=result.rows[0];if(!snapshot)throw Error('missing metrics snapshot');
   return reply.type('text/plain; version=0.0.4; charset=utf-8').send(histogram.render()+renderSnapshot(snapshot));
  }catch{
   // Never emit fabricated zero values when the DB is unavailable.
   throw new HttpError(503,'METRICS_UNAVAILABLE','metrics temporarily unavailable');
  }
 });
}
