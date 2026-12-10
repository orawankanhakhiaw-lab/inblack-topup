import type {FastifyInstance} from 'fastify';
import type {Pool} from 'pg';
import type {ServerResponse} from 'node:http';
import {API_SECURITY_HEADERS} from '../http/security.js';
import {HttpError} from '../http/problem.js';
import {authorizeOrder,normalizeOrderId,notFound,type TrackingRedis} from '../tracking/access.js';
import {encodeEvent,latestSequence,parseLastEventId,replayEvents} from '../realtime/events.js';
import {WakeSignal,type OrderEventHub} from '../realtime/notifications.js';

const POLL_MS=500,HEARTBEAT_MS=15000,MAX_STREAMS=64;
async function write(raw:ServerResponse,text:string):Promise<boolean>{
 if(raw.destroyed||raw.writableEnded)return false;
 if(raw.write(text))return true;
 return new Promise<boolean>(resolve=>{
  const timer=setTimeout(()=>{raw.destroy();done(false);},5000);
  const drain=()=>done(true),close=()=>done(false);
  function done(ok:boolean){clearTimeout(timer);raw.off('drain',drain);raw.off('close',close);resolve(ok);}
  raw.once('drain',drain);raw.once('close',close);
 });
}
export function registerOrderEventRoutes(app:FastifyInstance,db:Pool,redis:TrackingRedis,hub:OrderEventHub,instance:string){
 const streams=new Set<ServerResponse>();
 app.addHook('preClose',async()=>{for(const raw of streams)raw.destroy();hub.close();});
 app.get<{Params:{id:string}}>('/api/v1/orders/:id/events',async(req,reply)=>{
  reply.header('Cache-Control','no-store');
  const id=normalizeOrderId(req.params.id),auth=req.headers.authorization;
  await authorizeOrder(db,redis,id,auth,req.headers.cookie);
  let cursor=parseLastEventId(req.headers['last-event-id']);
  const latest=await latestSequence(db,id);
  if(latest===null)throw notFound();
  if(cursor>latest)throw new HttpError(400,'INVALID_EVENT_CURSOR','Last-Event-ID exceeds latest event');
  if(streams.size>=MAX_STREAMS){reply.header('Retry-After','1');throw new HttpError(503,'STREAM_LIMIT','too many open streams');}
  const raw=reply.raw,wake=new WakeSignal();
  const unsubscribe=hub.listen(id,wake);streams.add(raw);
  const closed=()=>wake.notify();raw.once('close',closed);
  reply.hijack();
  try{
   raw.writeHead(200,{...API_SECURITY_HEADERS,'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-store, no-transform',
    'X-Accel-Buffering':'no','Connection':'keep-alive','X-Request-Id':req.id,'X-Instance':instance});
   raw.flushHeaders();
   if(!await write(raw,'retry: 1000\n: connected\n\n'))return;
   let heartbeat=Date.now();
   while(!raw.destroyed&&!raw.writableEnded){
    // Recheck on every pass: expired/revoked guest or admin grants stop streaming.
    await authorizeOrder(db,redis,id,auth,req.headers.cookie);
    const rows=await replayEvents(db,id,cursor);
    if(rows.length){
     await authorizeOrder(db,redis,id,auth,req.headers.cookie);
     for(const e of rows){
      if(!await write(raw,encodeEvent(e)))return;
      cursor=e.seq;
     }
     if(rows.length===100)continue;
    }
    if(Date.now()-heartbeat>=HEARTBEAT_MS){if(!await write(raw,': heartbeat\n\n'))return;heartbeat=Date.now();}
    // Pub/Sub merely wakes the loop. A missed notification or Redis disconnect
    // cannot skip a committed sequence because we always query PostgreSQL.
    await wake.wait(POLL_MS);
   }
  }catch{
   // After headers, never try to send HTTP JSON or leak authorization details.
   // Client reconnects with its last delivered cursor after recovery.
  }finally{
   unsubscribe();streams.delete(raw);raw.off('close',closed);
   if(!raw.destroyed&&!raw.writableEnded)raw.end();
  }
 });
}
