import pg from 'pg';
import {Redis} from 'ioredis';
import {isValidOrderId} from '../domain/order-number.js';

export const ORDER_EVENTS_CHANNEL='inblack:order-events';
type Log={warn:(obj:object,msg:string)=>void};

// Worker bridges committed PostgreSQL notifications to Redis. Notifications are hints
// only: Redis failures must never affect payment/fulfillment transactions.
export function startOrderNotifications(databaseUrl:string,redisUrl:string,log:Log){
 const publisher=new Redis(redisUrl,{enableOfflineQueue:false,maxRetriesPerRequest:1,commandTimeout:1500});
 publisher.on('error',()=>{}); // Redis may be unavailable; SSE polls the durable rows.
 let stopping=false,current:pg.Client|undefined;
 let retryTimer:ReturnType<typeof setTimeout>|undefined,retryWake:(()=>void)|undefined;
 async function run(){
  while(!stopping){
   const c=new pg.Client({connectionString:databaseUrl,connectionTimeoutMillis:2000});
   current=c;
   try{
    const gone=new Promise<void>(resolve=>{c.on('error',()=>resolve());c.once('end',resolve);});
    c.on('notification',n=>{
     if(n.channel==='order_events_committed'&&n.payload&&isValidOrderId(n.payload))
      void publisher.publish(ORDER_EVENTS_CHANNEL,n.payload).catch(()=>{}); // best effort, no replay gap
    });
    await c.connect();await c.query('LISTEN order_events_committed');
    await gone;
   }catch{if(!stopping)log.warn({},'order event listener unavailable; retrying');}
   finally{await c.end().catch(()=>{});current=undefined;}
   if(!stopping)await new Promise<void>(resolve=>{
    retryWake=resolve;retryTimer=setTimeout(resolve,1000);
   });
  }
 }
 const task=run();
 return async()=>{
  stopping=true;
  if(retryTimer)clearTimeout(retryTimer);retryWake?.();
  await current?.end().catch(()=>{});await task;publisher.disconnect();
 };
}

export class WakeSignal{
 private pending=false;
 private resolve:(()=>void)|undefined;
 notify(){this.pending=true;this.resolve?.();}
 async wait(ms:number){
  if(this.pending){this.pending=false;return;}
  await new Promise<void>(resolve=>{
   const timer=setTimeout(done,ms);
   const self=this;
   function done(){clearTimeout(timer);self.resolve=undefined;resolve();}
   this.resolve=done;
  });
  this.pending=false;
 }
}

// Each API owns one subscriber, not one Redis connection per browser.
export class OrderEventHub{
 private readonly subscriber:Redis;
 private readonly listeners=new Map<string,Set<WakeSignal>>();
 constructor(redis:Redis,log:Log){
  this.subscriber=redis.duplicate({enableOfflineQueue:false,maxRetriesPerRequest:1,commandTimeout:1500});
  this.subscriber.on('error',()=>{});
  this.subscriber.on('ready',()=>{void this.subscriber.subscribe(ORDER_EVENTS_CHANNEL).catch(()=>log.warn({},'order events subscription unavailable'));});
  this.subscriber.on('message',(channel,id)=>{
   if(channel!==ORDER_EVENTS_CHANNEL||!isValidOrderId(id))return;
   for(const signal of this.listeners.get(id)??[])signal.notify();
  });
 }
 listen(id:string,signal:WakeSignal):()=>void{
  let set=this.listeners.get(id);
  if(!set){set=new Set();this.listeners.set(id,set);}
  set.add(signal);
  return ()=>{set.delete(signal);if(!set.size)this.listeners.delete(id);};
 }
 close(){this.subscriber.disconnect();for(const set of this.listeners.values())for(const signal of set)signal.notify();this.listeners.clear();}
}
